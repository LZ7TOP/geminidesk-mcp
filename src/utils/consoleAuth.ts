import {
  createHash,
  createHmac,
  createPublicKey,
  randomBytes,
  scryptSync,
  timingSafeEqual,
  verify as cryptoVerify,
} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface PasskeyRecord {
  id: string; // base64url credentialId
  name: string;
  publicKeySpkiBase64: string;
  alg: number; // -7 (ES256) or -257 (RS256)
  counter: number;
  transports?: string[];
  createdAt: number;
  lastUsedAt?: number;
}

export interface ConsoleAuthStoreData {
  enabled: boolean;
  requireOnLocalhost: boolean;
  requireMfa: boolean;
  sessionTtlHours: number;
  sessionSecret: string;
  passwordHash?: string; // "saltHex:derivedHex"
  totp?: {
    enabled: boolean;
    secretBase32: string;
    enabledAt: number;
  };
  passkeys: PasskeyRecord[];
}

export interface ConsoleAuthPublicStatus {
  enabled: boolean;
  locked: boolean;
  requiresVerification: boolean;
  requireOnLocalhost: boolean;
  requireMfa: boolean;
  sessionTtlHours: number;
  methods: {
    passkey: boolean;
    password: boolean;
    totp: boolean;
  };
  passkeyCount: number;
  sessionExpiresAt: number | null;
}

interface PendingChallenge {
  challenge: string;
  rpId: string;
  origin: string;
  type: 'register' | 'login';
  name?: string;
  createdAt: number;
}

interface ConsoleSessionPayload {
  typ: 'console';
  iat: number;
  exp: number;
  mfa: boolean;
  via: 'passkey' | 'password' | 'password+totp';
  jti: string;
}

export const CONSOLE_SESSION_COOKIE = 'geminidesk_console_session';
const DEFAULT_CONSOLE_AUTH_FILE = path.join(os.homedir(), '.local-system-mcp', 'console-auth.json');
const CHALLENGE_TTL_MS = 5 * 60_000;
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function hashPasswordScrypt(password: string, saltHex?: string): string {
  const salt = saltHex ?? randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const candidate = hashPasswordScrypt(password, parts[0]);
  return safeEqualString(candidate, stored);
}

function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('Invalid Base32 character');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpCode(secretBase32: string, counter: number): string {
  const key = decodeBase32(secretBase32);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter), 0);
  const hmac = createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

function verifyTotpCode(secretBase32: string, code: string): boolean {
  const clean = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const step = Math.floor(Date.now() / 1000 / 30);
  for (const delta of [-1, 0, 1]) {
    if (safeEqualString(clean, generateTotpCode(secretBase32, step + delta))) {
      return true;
    }
  }
  return false;
}

/** Minimal CBOR decoder supporting WebAuthn attestationObject & COSE_Key structures. */
function decodeCbor(buf: Buffer, startOffset = 0): { value: unknown; offset: number } {
  let offset = startOffset;
  if (offset >= buf.length) throw new Error('Unexpected end of CBOR input');
  const initial = buf[offset++];
  const major = initial >> 5;
  const addl = initial & 0x1f;

  const readLen = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) {
      const v = buf[offset];
      offset += 1;
      return v;
    }
    if (info === 25) {
      const v = buf.readUInt16BE(offset);
      offset += 2;
      return v;
    }
    if (info === 26) {
      const v = buf.readUInt32BE(offset);
      offset += 4;
      return v;
    }
    if (info === 27) {
      const v = Number(buf.readBigUInt64BE(offset));
      offset += 8;
      return v;
    }
    throw new Error(`Unsupported CBOR length info: ${info}`);
  };

  if (major === 0) {
    return { value: readLen(addl), offset };
  }
  if (major === 1) {
    return { value: -1 - readLen(addl), offset };
  }
  if (major === 2) {
    const len = readLen(addl);
    const slice = buf.subarray(offset, offset + len);
    offset += len;
    return { value: slice, offset };
  }
  if (major === 3) {
    const len = readLen(addl);
    const text = buf.subarray(offset, offset + len).toString('utf8');
    offset += len;
    return { value: text, offset };
  }
  if (major === 4) {
    const len = readLen(addl);
    const arr: unknown[] = [];
    for (let i = 0; i < len; i += 1) {
      const item = decodeCbor(buf, offset);
      arr.push(item.value);
      offset = item.offset;
    }
    return { value: arr, offset };
  }
  if (major === 5) {
    const len = readLen(addl);
    const map = new Map<unknown, unknown>();
    for (let i = 0; i < len; i += 1) {
      const k = decodeCbor(buf, offset);
      offset = k.offset;
      const v = decodeCbor(buf, offset);
      offset = v.offset;
      map.set(k.value, v.value);
    }
    return { value: map, offset };
  }
  if (major === 7) {
    if (addl === 20) return { value: false, offset };
    if (addl === 21) return { value: true, offset };
    if (addl === 22 || addl === 23) return { value: null, offset };
    throw new Error(`Unsupported CBOR simple value: ${addl}`);
  }
  throw new Error(`Unsupported CBOR major type: ${major}`);
}

function coseKeyToSpki(coseMap: Map<unknown, unknown>): { spkiBase64: string; alg: number } {
  const kty = coseMap.get(1);
  const alg = Number(coseMap.get(3));

  if (kty === 2 && alg === -7) {
    const crv = coseMap.get(-1);
    const x = coseMap.get(-2);
    const y = coseMap.get(-3);
    if (crv !== 1 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y)) {
      throw new Error('Unsupported EC2 COSE key parameters (expected P-256)');
    }
    const pubKey = createPublicKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: x.toString('base64url'),
        y: y.toString('base64url'),
      },
      format: 'jwk',
    });
    const der = pubKey.export({ type: 'spki', format: 'der' });
    return { spkiBase64: der.toString('base64'), alg: -7 };
  }

  if (kty === 3 && alg === -257) {
    const n = coseMap.get(-1);
    const e = coseMap.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) {
      throw new Error('Invalid RSA COSE key parameters');
    }
    const pubKey = createPublicKey({
      key: {
        kty: 'RSA',
        n: n.toString('base64url'),
        e: e.toString('base64url'),
      },
      format: 'jwk',
    });
    const der = pubKey.export({ type: 'spki', format: 'der' });
    return { spkiBase64: der.toString('base64'), alg: -257 };
  }

  throw new Error(`Unsupported COSE key type/alg: kty=${String(kty)}, alg=${String(alg)}`);
}

function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function extractRpId(hostHeader: string | undefined): string {
  const raw = (hostHeader || 'localhost').split(',')[0].trim();
  if (raw.startsWith('[')) {
    const endIdx = raw.indexOf(']');
    if (endIdx > 0) return raw.slice(1, endIdx);
  }
  const colonIdx = raw.indexOf(':');
  const hostname = colonIdx >= 0 ? raw.slice(0, colonIdx) : raw;
  return hostname === '127.0.0.1' ? 'localhost' : hostname.toLowerCase();
}

export class ConsoleAuthManager {
  private readonly filePath: string;
  private data: ConsoleAuthStoreData;
  private readonly challenges = new Map<string, PendingChallenge>();
  private readonly pendingTotpSecrets = new Map<
    string,
    { secretBase32: string; createdAt: number }
  >();

  constructor(filePath = DEFAULT_CONSOLE_AUTH_FILE) {
    this.filePath = filePath;
    this.data = this.load();
  }

  private defaultData(): ConsoleAuthStoreData {
    return {
      enabled: false,
      requireOnLocalhost: true,
      requireMfa: false,
      sessionTtlHours: 12,
      sessionSecret: randomBytes(32).toString('hex'),
      passkeys: [],
    };
  }

  private load(): ConsoleAuthStoreData {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ConsoleAuthStoreData>;
      return {
        enabled: Boolean(parsed.enabled),
        requireOnLocalhost: parsed.requireOnLocalhost !== false,
        requireMfa: Boolean(parsed.requireMfa),
        sessionTtlHours:
          typeof parsed.sessionTtlHours === 'number' &&
          parsed.sessionTtlHours >= 1 &&
          parsed.sessionTtlHours <= 168
            ? parsed.sessionTtlHours
            : 12,
        sessionSecret:
          typeof parsed.sessionSecret === 'string' && parsed.sessionSecret.length >= 32
            ? parsed.sessionSecret
            : randomBytes(32).toString('hex'),
        ...(typeof parsed.passwordHash === 'string' ? { passwordHash: parsed.passwordHash } : {}),
        ...(parsed.totp && typeof parsed.totp.secretBase32 === 'string'
          ? {
              totp: {
                enabled: Boolean(parsed.totp.enabled),
                secretBase32: parsed.totp.secretBase32,
                enabledAt: Number(parsed.totp.enabledAt) || Date.now(),
              },
            }
          : {}),
        passkeys: Array.isArray(parsed.passkeys) ? parsed.passkeys : [],
      };
    } catch {
      return this.defaultData();
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [id, ch] of this.challenges.entries()) {
      if (now - ch.createdAt > CHALLENGE_TTL_MS) this.challenges.delete(id);
    }
    for (const [id, item] of this.pendingTotpSecrets.entries()) {
      if (now - item.createdAt > CHALLENGE_TTL_MS) this.pendingTotpSecrets.delete(id);
    }
  }

  hasAnyMethod(): boolean {
    return (
      Boolean(this.data.passwordHash) ||
      Boolean(this.data.totp?.enabled) ||
      this.data.passkeys.length > 0
    );
  }

  requiresVerification(isLoopback: boolean): boolean {
    if (!this.data.enabled || !this.hasAnyMethod()) return false;
    if (isLoopback && !this.data.requireOnLocalhost) return false;
    return true;
  }

  private signSession(payload: ConsoleSessionPayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = createHmac('sha256', this.data.sessionSecret).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
  }

  verifySessionRequest(req: IncomingMessage): ConsoleSessionPayload | null {
    const cookies = parseCookies(req);
    const raw = cookies[CONSOLE_SESSION_COOKIE];
    if (!raw) return null;
    const dotIdx = raw.indexOf('.');
    if (dotIdx <= 0) return null;
    const encoded = raw.slice(0, dotIdx);
    const providedSig = raw.slice(dotIdx + 1);
    const expectedSig = createHmac('sha256', this.data.sessionSecret)
      .update(encoded)
      .digest('base64url');
    if (!safeEqualString(providedSig, expectedSig)) return null;
    try {
      const payload = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8'),
      ) as ConsoleSessionPayload;
      if (payload.typ !== 'console') return null;
      if (typeof payload.exp !== 'number' || payload.exp <= Math.floor(Date.now() / 1000)) {
        return null;
      }
      return payload;
    } catch {
      return null;
    }
  }

  isRequestUnlocked(req: IncomingMessage, isLoopback: boolean): boolean {
    if (!this.requiresVerification(isLoopback)) return true;
    return this.verifySessionRequest(req) !== null;
  }

  issueSessionCookie(
    res: ServerResponse,
    via: ConsoleSessionPayload['via'],
    isHttps: boolean,
  ): number {
    const nowSec = Math.floor(Date.now() / 1000);
    const ttlSec = Math.round(this.data.sessionTtlHours * 3600);
    const exp = nowSec + ttlSec;
    const token = this.signSession({
      typ: 'console',
      iat: nowSec,
      exp,
      mfa: via === 'passkey' || via === 'password+totp',
      via,
      jti: randomBytes(10).toString('hex'),
    });
    const parts = [
      `${CONSOLE_SESSION_COOKIE}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${ttlSec}`,
    ];
    if (isHttps) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
    return exp * 1000;
  }

  clearSessionCookie(res: ServerResponse, isHttps: boolean): void {
    const parts = [`${CONSOLE_SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
    if (isHttps) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  getPublicStatus(req: IncomingMessage, isLoopback: boolean): ConsoleAuthPublicStatus {
    const session = this.verifySessionRequest(req);
    const reqVer = this.requiresVerification(isLoopback);
    return {
      enabled: this.data.enabled && this.hasAnyMethod(),
      locked: reqVer && session === null,
      requiresVerification: reqVer,
      requireOnLocalhost: this.data.requireOnLocalhost,
      requireMfa: this.data.requireMfa,
      sessionTtlHours: this.data.sessionTtlHours,
      methods: {
        passkey: this.data.passkeys.length > 0,
        password: Boolean(this.data.passwordHash),
        totp: Boolean(this.data.totp?.enabled),
      },
      passkeyCount: this.data.passkeys.length,
      sessionExpiresAt: session ? session.exp * 1000 : null,
    };
  }

  getManageView() {
    return {
      enabled: this.data.enabled && this.hasAnyMethod(),
      requireOnLocalhost: this.data.requireOnLocalhost,
      requireMfa: this.data.requireMfa,
      sessionTtlHours: this.data.sessionTtlHours,
      hasPassword: Boolean(this.data.passwordHash),
      totpEnabled: Boolean(this.data.totp?.enabled),
      passkeys: this.data.passkeys.map((p) => ({
        id: p.id,
        name: p.name,
        alg: p.alg,
        createdAt: p.createdAt,
        lastUsedAt: p.lastUsedAt ?? null,
      })),
    };
  }

  setPassword(password: string | null): void {
    if (!password) {
      delete this.data.passwordHash;
      if (!this.hasAnyMethod()) this.data.enabled = false;
    } else {
      if (password.length < 6) {
        throw new Error('控制台密码至少需要 6 位字符');
      }
      this.data.passwordHash = hashPasswordScrypt(password);
      this.data.enabled = true;
    }
    this.save();
  }

  setupTotp(accountLabel = 'GeminiDesk MCP'): {
    setupId: string;
    secretBase32: string;
    otpauthUri: string;
  } {
    this.pruneExpired();
    const secretBase32 = encodeBase32(randomBytes(20));
    const setupId = randomBytes(16).toString('hex');
    this.pendingTotpSecrets.set(setupId, { secretBase32, createdAt: Date.now() });
    const issuer = 'GeminiDesk MCP';
    const otpauthUri = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(accountLabel)}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
    return { setupId, secretBase32, otpauthUri };
  }

  enableTotp(setupId: string, code: string): void {
    this.pruneExpired();
    const pending = this.pendingTotpSecrets.get(setupId);
    if (!pending) {
      throw new Error('TOTP 配置已过期，请重新生成密钥');
    }
    if (!verifyTotpCode(pending.secretBase32, code)) {
      throw new Error('6 位动态验证码不正确，请确认设备时间准确后重试');
    }
    this.pendingTotpSecrets.delete(setupId);
    this.data.totp = {
      enabled: true,
      secretBase32: pending.secretBase32,
      enabledAt: Date.now(),
    };
    this.data.enabled = true;
    this.save();
  }

  disableTotp(): void {
    delete this.data.totp;
    this.data.requireMfa = false;
    if (!this.hasAnyMethod()) this.data.enabled = false;
    this.save();
  }

  updatePolicy(patch: {
    enabled?: boolean;
    requireOnLocalhost?: boolean;
    requireMfa?: boolean;
    sessionTtlHours?: number;
  }): void {
    if (patch.enabled === true && !this.hasAnyMethod()) {
      throw new Error('请先至少配置一种验证方式（通行密钥 / 独立密码 / TOTP）');
    }
    if (typeof patch.enabled === 'boolean') this.data.enabled = patch.enabled;
    if (typeof patch.requireOnLocalhost === 'boolean') {
      this.data.requireOnLocalhost = patch.requireOnLocalhost;
    }
    if (typeof patch.requireMfa === 'boolean') {
      if (patch.requireMfa && (!this.data.passwordHash || !this.data.totp?.enabled)) {
        throw new Error('开启双因素强制校验前，需同时配置「独立密码」和「TOTP 动态口令」');
      }
      this.data.requireMfa = patch.requireMfa;
    }
    if (typeof patch.sessionTtlHours === 'number') {
      this.data.sessionTtlHours = Math.max(1, Math.min(168, Math.round(patch.sessionTtlHours)));
    }
    this.save();
  }

  revokeAllSessions(): void {
    this.data.sessionSecret = randomBytes(32).toString('hex');
    this.save();
  }

  resetAll(): void {
    this.data = this.defaultData();
    this.challenges.clear();
    this.pendingTotpSecrets.clear();
    this.save();
  }

  verifyPasswordAndTotp(
    password?: string,
    totpCode?: string,
  ): {
    ok: boolean;
    via?: 'password' | 'password+totp';
    error?: string;
  } {
    const hasPwd = Boolean(this.data.passwordHash);
    const hasTotp = Boolean(this.data.totp?.enabled);

    if (!hasPwd && !hasTotp) {
      return { ok: false, error: '当前未配置密码或 TOTP，请使用通行密钥登录' };
    }

    if (hasPwd) {
      if (!password || !verifyPasswordScrypt(password, this.data.passwordHash!)) {
        return { ok: false, error: '控制台密码不正确' };
      }
    }

    if (hasTotp && (this.data.requireMfa || !hasPwd || (totpCode && totpCode.trim().length > 0))) {
      if (!totpCode || !verifyTotpCode(this.data.totp!.secretBase32, totpCode)) {
        return { ok: false, error: '6 位 TOTP 动态验证码不正确' };
      }
      return { ok: true, via: 'password+totp' };
    }

    return { ok: true, via: 'password' };
  }

  createPasskeyRegisterOptions(rpId: string, origin: string, name = '本机设备通行密钥') {
    this.pruneExpired();
    const challenge = randomBytes(32).toString('base64url');
    this.challenges.set(challenge, {
      challenge,
      rpId,
      origin,
      type: 'register',
      name: name.trim().slice(0, 80) || 'Passkey',
      createdAt: Date.now(),
    });

    return {
      challenge,
      rp: { name: 'GeminiDesk MCP', id: rpId },
      user: {
        id: createHash('sha256').update('geminidesk-admin').digest('base64url'),
        name: 'admin@geminidesk.local',
        displayName: 'GeminiDesk 管理员',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      timeout: 120_000,
      attestation: 'none',
      excludeCredentials: this.data.passkeys.map((p) => ({
        type: 'public-key',
        id: p.id,
        ...(p.transports ? { transports: p.transports } : {}),
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'preferred',
      },
    };
  }

  verifyPasskeyRegister(
    body: {
      id?: string;
      rawId?: string;
      name?: string;
      response?: {
        clientDataJSON?: string;
        attestationObject?: string;
        transports?: string[];
      };
    },
    expectedOrigin: string,
    expectedRpId: string,
  ): PasskeyRecord {
    this.pruneExpired();
    const clientDataB64 = body.response?.clientDataJSON;
    const attestationB64 = body.response?.attestationObject;
    if (!clientDataB64 || !attestationB64) {
      throw new Error('缺少 WebAuthn 注册响应数据');
    }

    const clientData = JSON.parse(Buffer.from(clientDataB64, 'base64url').toString('utf8')) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };
    if (clientData.type !== 'webauthn.create') {
      throw new Error('无效的 WebAuthn 响应类型');
    }
    const ch = clientData.challenge ? this.challenges.get(clientData.challenge) : undefined;
    if (!ch || ch.type !== 'register') {
      throw new Error('通行密钥注册挑战已过期，请重试');
    }
    this.challenges.delete(clientData.challenge!);

    if (clientData.origin !== expectedOrigin && clientData.origin !== ch.origin) {
      throw new Error(`Origin 不匹配: ${clientData.origin}`);
    }

    const attBuf = Buffer.from(attestationB64, 'base64url');
    const decodedAtt = decodeCbor(attBuf).value;
    if (!(decodedAtt instanceof Map)) {
      throw new Error('Invalid attestationObject CBOR');
    }
    const authData = decodedAtt.get('authData');
    if (!Buffer.isBuffer(authData) || authData.length < 55) {
      throw new Error('Invalid authData in attestationObject');
    }

    const rpIdHash = authData.subarray(0, 32);
    const expectedRpHash = createHash('sha256').update(expectedRpId).digest();
    if (!timingSafeEqual(rpIdHash, expectedRpHash)) {
      throw new Error(`RP ID 不匹配 (${expectedRpId})`);
    }

    const flags = authData[32];
    if ((flags & 0x01) === 0 || (flags & 0x40) === 0) {
      throw new Error('Authenticator 未返回凭证公钥数据');
    }

    const counter = authData.readUInt32BE(33);
    const credIdLen = authData.readUInt16BE(53);
    const credIdBuf = authData.subarray(55, 55 + credIdLen);
    const coseBuf = authData.subarray(55 + credIdLen);
    const coseMap = decodeCbor(coseBuf).value;
    if (!(coseMap instanceof Map)) {
      throw new Error('Invalid COSE public key');
    }
    const { spkiBase64, alg } = coseKeyToSpki(coseMap);
    const id = credIdBuf.toString('base64url');

    const record: PasskeyRecord = {
      id,
      name: (body.name || ch.name || '通行密钥设备').trim().slice(0, 80),
      publicKeySpkiBase64: spkiBase64,
      alg,
      counter,
      ...(Array.isArray(body.response?.transports) ? { transports: body.response.transports } : {}),
      createdAt: Date.now(),
    };

    const existingIdx = this.data.passkeys.findIndex((p) => p.id === id);
    if (existingIdx >= 0) this.data.passkeys[existingIdx] = record;
    else this.data.passkeys.push(record);
    this.data.enabled = true;
    this.save();
    return record;
  }

  deletePasskey(id: string): boolean {
    const before = this.data.passkeys.length;
    this.data.passkeys = this.data.passkeys.filter((p) => p.id !== id);
    if (this.data.passkeys.length === before) return false;
    if (!this.hasAnyMethod()) this.data.enabled = false;
    this.save();
    return true;
  }

  createPasskeyLoginOptions(rpId: string, origin: string) {
    this.pruneExpired();
    if (this.data.passkeys.length === 0) {
      throw new Error('尚未注册任何通行密钥');
    }
    const challenge = randomBytes(32).toString('base64url');
    this.challenges.set(challenge, {
      challenge,
      rpId,
      origin,
      type: 'login',
      createdAt: Date.now(),
    });
    return {
      challenge,
      rpId,
      timeout: 120_000,
      userVerification: 'preferred',
      allowCredentials: this.data.passkeys.map((p) => ({
        type: 'public-key',
        id: p.id,
        ...(p.transports ? { transports: p.transports } : {}),
      })),
    };
  }

  verifyPasskeyLogin(
    body: {
      id?: string;
      rawId?: string;
      response?: {
        clientDataJSON?: string;
        authenticatorData?: string;
        signature?: string;
      };
    },
    expectedOrigin: string,
    expectedRpId: string,
  ): PasskeyRecord {
    this.pruneExpired();
    const credId = body.rawId || body.id;
    const clientDataB64 = body.response?.clientDataJSON;
    const authDataB64 = body.response?.authenticatorData;
    const sigB64 = body.response?.signature;
    if (!credId || !clientDataB64 || !authDataB64 || !sigB64) {
      throw new Error('缺少通行密钥签名数据');
    }

    const passkey = this.data.passkeys.find((p) => p.id === credId);
    if (!passkey) {
      throw new Error('未识别的通行密钥设备');
    }

    const clientDataBuf = Buffer.from(clientDataB64, 'base64url');
    const clientData = JSON.parse(clientDataBuf.toString('utf8')) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };
    if (clientData.type !== 'webauthn.get') {
      throw new Error('无效的 WebAuthn 登录响应类型');
    }
    const ch = clientData.challenge ? this.challenges.get(clientData.challenge) : undefined;
    if (!ch || ch.type !== 'login') {
      throw new Error('通行密钥登录挑战已过期，请重试');
    }
    this.challenges.delete(clientData.challenge!);

    if (clientData.origin !== expectedOrigin && clientData.origin !== ch.origin) {
      throw new Error(`Origin 不匹配: ${clientData.origin}`);
    }

    const authDataBuf = Buffer.from(authDataB64, 'base64url');
    if (authDataBuf.length < 37) {
      throw new Error('Invalid authenticatorData');
    }
    const rpIdHash = authDataBuf.subarray(0, 32);
    const expectedRpHash = createHash('sha256').update(expectedRpId).digest();
    if (!timingSafeEqual(rpIdHash, expectedRpHash)) {
      throw new Error('RP ID 不匹配');
    }
    const flags = authDataBuf[32];
    if ((flags & 0x01) === 0) {
      throw new Error('未检测到用户确认 (UP)');
    }

    const clientDataHash = createHash('sha256').update(clientDataBuf).digest();
    const signedData = Buffer.concat([authDataBuf, clientDataHash]);
    const pubKey = createPublicKey({
      key: Buffer.from(passkey.publicKeySpkiBase64, 'base64'),
      format: 'der',
      type: 'spki',
    });
    const sigBuf = Buffer.from(sigB64, 'base64url');
    const verified = cryptoVerify('sha256', signedData, pubKey, sigBuf);
    if (!verified) {
      throw new Error('通行密钥签名校验失败');
    }

    const newCounter = authDataBuf.readUInt32BE(33);
    if (passkey.counter > 0 && newCounter > 0 && newCounter <= passkey.counter) {
      throw new Error('检测到异常的签名计数器（可能存在克隆凭证风险）');
    }
    passkey.counter = Math.max(passkey.counter, newCounter);
    passkey.lastUsedAt = Date.now();
    this.save();
    return passkey;
  }
}
