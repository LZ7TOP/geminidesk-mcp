import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface OAuthClientRecord {
  clientId: string;
  clientSecretHash?: string;
  clientName: string;
  redirectUris: string[];
  grantTypes: string[];
  responseTypes: string[];
  tokenEndpointAuthMethod: string;
  createdAt: number;
}

interface PendingAuthTx {
  txId: string;
  clientId: string;
  clientName: string;
  redirectUri: string;
  state?: string;
  scope: string;
  resource?: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  origin: string;
  createdAt: number;
}

interface AuthCodeRecord {
  code: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  resource?: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  createdAt: number;
}

interface SignedTokenPayload {
  typ: 'access' | 'refresh';
  cid: string;
  scp: string;
  iat: number;
  exp: number;
  jti: string;
}

const DEFAULT_OAUTH_CLIENTS_FILE = path.join(
  os.homedir(),
  '.local-system-mcp',
  'oauth-clients.json',
);
const TX_TTL_MS = 5 * 60_000;
const CODE_TTL_MS = 2 * 60_000;
const ACCESS_TOKEN_TTL_SEC = 24 * 60 * 60;
const REFRESH_TOKEN_TTL_SEC = 30 * 24 * 60 * 60;

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function deriveOAuthSigningKey(masterToken: string): Buffer {
  return createHmac('sha256', masterToken).update('geminidesk-oauth-v1').digest();
}

function signToken(payload: SignedTokenPayload, masterToken: string): string {
  const prefix = payload.typ === 'access' ? 'mcpoa_' : 'mcpor_';
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', deriveOAuthSigningKey(masterToken))
    .update(`${prefix}${encoded}`)
    .digest('base64url');
  return `${prefix}${encoded}.${sig}`;
}

function verifySignedToken(
  token: string,
  expectedType: 'access' | 'refresh',
  masterToken: string,
): SignedTokenPayload | null {
  const prefix = expectedType === 'access' ? 'mcpoa_' : 'mcpor_';
  if (!token.startsWith(prefix)) return null;
  const rest = token.slice(prefix.length);
  const dotIdx = rest.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = rest.slice(0, dotIdx);
  const providedSig = rest.slice(dotIdx + 1);
  if (!encoded || !providedSig) return null;

  const expectedSig = createHmac('sha256', deriveOAuthSigningKey(masterToken))
    .update(`${prefix}${encoded}`)
    .digest('base64url');
  if (!safeEqualString(providedSig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SignedTokenPayload;
    if (parsed.typ !== expectedType) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function isValidRedirectUri(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.hash) return false;
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '[::1]')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export class OAuthManager {
  private readonly clients = new Map<string, OAuthClientRecord>();
  private readonly pendingTx = new Map<string, PendingAuthTx>();
  private readonly authCodes = new Map<string, AuthCodeRecord>();
  private readonly clientsFilePath: string;

  constructor(clientsFilePath = DEFAULT_OAUTH_CLIENTS_FILE) {
    this.clientsFilePath = clientsFilePath;
    this.loadClients();
  }

  private loadClients(): void {
    try {
      const raw = fs.readFileSync(this.clientsFilePath, 'utf8');
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (item && typeof item.clientId === 'string' && Array.isArray(item.redirectUris)) {
            this.clients.set(item.clientId, item as OAuthClientRecord);
          }
        }
      }
    } catch {
      // ignore missing or corrupt store on startup
    }
  }

  private saveClients(): void {
    try {
      fs.mkdirSync(path.dirname(this.clientsFilePath), { recursive: true });
      fs.writeFileSync(this.clientsFilePath, JSON.stringify([...this.clients.values()], null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      // non-fatal
    }
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [id, tx] of this.pendingTx.entries()) {
      if (now - tx.createdAt > TX_TTL_MS) this.pendingTx.delete(id);
    }
    for (const [code, entry] of this.authCodes.entries()) {
      if (now - entry.createdAt > CODE_TTL_MS) this.authCodes.delete(code);
    }
  }

  getProtectedResourceMetadata(origin: string, resourcePath = '/mcp') {
    const cleanPath = resourcePath === '/sse' ? '/sse' : '/mcp';
    return {
      resource: `${origin}${cleanPath}`,
      authorization_servers: [origin],
      bearer_methods_supported: ['header'],
      scopes_supported: ['mcp:tools'],
    };
  }

  getAuthorizationServerMetadata(origin: string) {
    return {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      code_challenge_methods_supported: ['S256'],
      authorization_response_iss_parameter_supported: true,
      scopes_supported: ['mcp:tools'],
    };
  }

  registerClient(body: Record<string, unknown>): {
    ok: boolean;
    status: number;
    payload: Record<string, unknown>;
  } {
    const rawUris = body.redirect_uris;
    if (!Array.isArray(rawUris) || rawUris.length === 0) {
      return {
        ok: false,
        status: 400,
        payload: {
          error: 'invalid_redirect_uri',
          error_description: 'redirect_uris must be a non-empty array',
        },
      };
    }

    const redirectUris: string[] = [];
    for (const item of rawUris) {
      if (typeof item !== 'string' || !isValidRedirectUri(item)) {
        return {
          ok: false,
          status: 400,
          payload: {
            error: 'invalid_redirect_uri',
            error_description: `Invalid redirect_uri: ${String(item)}`,
          },
        };
      }
      redirectUris.push(item);
    }

    const authMethod =
      typeof body.token_endpoint_auth_method === 'string' &&
      ['none', 'client_secret_post', 'client_secret_basic'].includes(
        body.token_endpoint_auth_method,
      )
        ? body.token_endpoint_auth_method
        : 'client_secret_post';

    const clientId = `mcpc_${randomBytes(16).toString('hex')}`;
    const clientSecret =
      authMethod === 'none' ? undefined : `mcps_${randomBytes(24).toString('hex')}`;
    const clientName =
      typeof body.client_name === 'string' && body.client_name.trim()
        ? body.client_name.trim().slice(0, 120)
        : 'MCP Client';
    const grantTypes = Array.isArray(body.grant_types)
      ? body.grant_types.filter((g): g is string => typeof g === 'string')
      : ['authorization_code', 'refresh_token'];
    const responseTypes = Array.isArray(body.response_types)
      ? body.response_types.filter((r): r is string => typeof r === 'string')
      : ['code'];

    const record: OAuthClientRecord = {
      clientId,
      ...(clientSecret ? { clientSecretHash: hashSecret(clientSecret) } : {}),
      clientName,
      redirectUris,
      grantTypes,
      responseTypes,
      tokenEndpointAuthMethod: authMethod,
      createdAt: Math.floor(Date.now() / 1000),
    };
    this.clients.set(clientId, record);
    this.saveClients();

    return {
      ok: true,
      status: 201,
      payload: {
        client_id: clientId,
        ...(clientSecret ? { client_secret: clientSecret, client_secret_expires_at: 0 } : {}),
        client_id_issued_at: record.createdAt,
        client_name: clientName,
        redirect_uris: redirectUris,
        grant_types: grantTypes,
        response_types: responseTypes,
        token_endpoint_auth_method: authMethod,
      },
    };
  }

  getClient(clientId: string): OAuthClientRecord | undefined {
    return this.clients.get(clientId);
  }

  createPendingAuthTx(params: {
    clientId: string;
    redirectUri: string;
    responseType: string;
    state?: string;
    scope?: string;
    resource?: string;
    codeChallenge?: string;
    codeChallengeMethod?: string;
    origin: string;
  }): { ok: true; tx: PendingAuthTx } | { ok: false; error: string; description: string } {
    this.pruneExpired();
    if (params.responseType !== 'code') {
      return {
        ok: false,
        error: 'unsupported_response_type',
        description: 'Only response_type=code is supported.',
      };
    }

    const client = this.clients.get(params.clientId);
    if (!client) {
      return {
        ok: false,
        error: 'invalid_client',
        description: 'Unknown client_id. Register via /oauth/register first.',
      };
    }

    if (!client.redirectUris.includes(params.redirectUri)) {
      return {
        ok: false,
        error: 'invalid_redirect_uri',
        description: 'redirect_uri does not match registered redirect_uris.',
      };
    }

    if (
      params.codeChallenge &&
      params.codeChallengeMethod &&
      params.codeChallengeMethod !== 'S256'
    ) {
      return {
        ok: false,
        error: 'invalid_request',
        description: 'Only code_challenge_method=S256 is supported.',
      };
    }

    if (client.tokenEndpointAuthMethod === 'none' && !params.codeChallenge) {
      return {
        ok: false,
        error: 'invalid_request',
        description: 'PKCE code_challenge (S256) is required for public clients.',
      };
    }

    const tx: PendingAuthTx = {
      txId: randomBytes(24).toString('hex'),
      clientId: client.clientId,
      clientName: client.clientName,
      redirectUri: params.redirectUri,
      ...(params.state ? { state: params.state } : {}),
      scope: params.scope?.trim() || 'mcp:tools',
      ...(params.resource ? { resource: params.resource } : {}),
      ...(params.codeChallenge ? { codeChallenge: params.codeChallenge } : {}),
      ...(params.codeChallengeMethod ? { codeChallengeMethod: params.codeChallengeMethod } : {}),
      origin: params.origin,
      createdAt: Date.now(),
    };
    this.pendingTx.set(tx.txId, tx);
    return { ok: true, tx };
  }

  getPendingTx(txId: string): PendingAuthTx | undefined {
    this.pruneExpired();
    return this.pendingTx.get(txId);
  }

  consumePendingTxAndIssueCode(txId: string): { code: string; tx: PendingAuthTx } | null {
    this.pruneExpired();
    const tx = this.pendingTx.get(txId);
    if (!tx) return null;
    this.pendingTx.delete(txId);

    const code = `mcpcode_${randomBytes(24).toString('hex')}`;
    this.authCodes.set(code, {
      code,
      clientId: tx.clientId,
      redirectUri: tx.redirectUri,
      scope: tx.scope,
      ...(tx.resource ? { resource: tx.resource } : {}),
      ...(tx.codeChallenge ? { codeChallenge: tx.codeChallenge } : {}),
      ...(tx.codeChallengeMethod ? { codeChallengeMethod: tx.codeChallengeMethod } : {}),
      createdAt: Date.now(),
    });
    return { code, tx };
  }

  consumePendingTx(txId: string): PendingAuthTx | null {
    this.pruneExpired();
    const tx = this.pendingTx.get(txId);
    if (!tx) return null;
    this.pendingTx.delete(txId);
    return tx;
  }

  exchangeToken(params: {
    grantType: string;
    code?: string;
    redirectUri?: string;
    codeVerifier?: string;
    refreshToken?: string;
    clientId?: string;
    clientSecret?: string;
    masterToken?: string;
  }): { ok: boolean; status: number; payload: Record<string, unknown> } {
    this.pruneExpired();
    if (!params.masterToken) {
      return {
        ok: false,
        status: 500,
        payload: {
          error: 'server_error',
          error_description: 'Server authToken is not configured.',
        },
      };
    }

    if (params.grantType === 'authorization_code') {
      if (!params.code) {
        return {
          ok: false,
          status: 400,
          payload: { error: 'invalid_request', error_description: 'Missing code.' },
        };
      }
      const codeRecord = this.authCodes.get(params.code);
      if (!codeRecord) {
        return {
          ok: false,
          status: 400,
          payload: {
            error: 'invalid_grant',
            error_description: 'Authorization code is invalid or expired.',
          },
        };
      }
      this.authCodes.delete(params.code);

      const clientId = params.clientId || codeRecord.clientId;
      if (clientId !== codeRecord.clientId) {
        return {
          ok: false,
          status: 400,
          payload: { error: 'invalid_grant', error_description: 'client_id mismatch.' },
        };
      }

      const client = this.clients.get(clientId);
      if (!client) {
        return {
          ok: false,
          status: 401,
          payload: { error: 'invalid_client', error_description: 'Unknown client.' },
        };
      }

      if (client.clientSecretHash) {
        if (
          !params.clientSecret ||
          !safeEqualString(hashSecret(params.clientSecret), client.clientSecretHash)
        ) {
          return {
            ok: false,
            status: 401,
            payload: { error: 'invalid_client', error_description: 'Invalid client_secret.' },
          };
        }
      }

      if (params.redirectUri && params.redirectUri !== codeRecord.redirectUri) {
        return {
          ok: false,
          status: 400,
          payload: { error: 'invalid_grant', error_description: 'redirect_uri mismatch.' },
        };
      }

      if (codeRecord.codeChallenge) {
        if (!params.codeVerifier) {
          return {
            ok: false,
            status: 400,
            payload: { error: 'invalid_grant', error_description: 'Missing code_verifier.' },
          };
        }
        const computed = createHash('sha256')
          .update(params.codeVerifier, 'utf8')
          .digest('base64url');
        if (!safeEqualString(computed, codeRecord.codeChallenge)) {
          return {
            ok: false,
            status: 400,
            payload: {
              error: 'invalid_grant',
              error_description: 'PKCE code_verifier verification failed.',
            },
          };
        }
      }

      return {
        ok: true,
        status: 200,
        payload: this.issueTokenPair(clientId, codeRecord.scope, params.masterToken),
      };
    }

    if (params.grantType === 'refresh_token') {
      if (!params.refreshToken) {
        return {
          ok: false,
          status: 400,
          payload: { error: 'invalid_request', error_description: 'Missing refresh_token.' },
        };
      }
      const verified = verifySignedToken(params.refreshToken, 'refresh', params.masterToken);
      if (!verified) {
        return {
          ok: false,
          status: 400,
          payload: {
            error: 'invalid_grant',
            error_description: 'Refresh token is invalid or expired.',
          },
        };
      }
      const clientId = params.clientId || verified.cid;
      if (clientId !== verified.cid) {
        return {
          ok: false,
          status: 400,
          payload: { error: 'invalid_grant', error_description: 'client_id mismatch.' },
        };
      }
      const client = this.clients.get(clientId);
      if (client?.clientSecretHash) {
        if (
          !params.clientSecret ||
          !safeEqualString(hashSecret(params.clientSecret), client.clientSecretHash)
        ) {
          return {
            ok: false,
            status: 401,
            payload: { error: 'invalid_client', error_description: 'Invalid client_secret.' },
          };
        }
      }
      return {
        ok: true,
        status: 200,
        payload: this.issueTokenPair(clientId, verified.scp, params.masterToken),
      };
    }

    return {
      ok: false,
      status: 400,
      payload: {
        error: 'unsupported_grant_type',
        error_description: `Unsupported grant_type: ${params.grantType}`,
      },
    };
  }

  private issueTokenPair(clientId: string, scope: string, masterToken: string) {
    const nowSec = Math.floor(Date.now() / 1000);
    const accessToken = signToken(
      {
        typ: 'access',
        cid: clientId,
        scp: scope,
        iat: nowSec,
        exp: nowSec + ACCESS_TOKEN_TTL_SEC,
        jti: randomBytes(12).toString('hex'),
      },
      masterToken,
    );
    const refreshToken = signToken(
      {
        typ: 'refresh',
        cid: clientId,
        scp: scope,
        iat: nowSec,
        exp: nowSec + REFRESH_TOKEN_TTL_SEC,
        jti: randomBytes(12).toString('hex'),
      },
      masterToken,
    );
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SEC,
      refresh_token: refreshToken,
      scope,
    };
  }

  verifyAccessToken(token: string, masterToken?: string): boolean {
    if (!masterToken) return false;
    return verifySignedToken(token, 'access', masterToken) !== null;
  }

  renderAuthorizePage(tx: PendingAuthTx, errorMessage?: string): string {
    const redirectHost = (() => {
      try {
        return new URL(tx.redirectUri).origin;
      } catch {
        return tx.redirectUri;
      }
    })();
    return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="icon" type="image/png" href="/icon-192.png" />
  <title>授权访问 · GeminiDesk MCP</title>
  <style>
    :root { color-scheme: dark light; }
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
      padding: 20px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0b1020; color: #e2e8f0;
    }
    .card {
      width: 100%; max-width: 420px; background: #131a2e; border: 1px solid rgba(148,163,184,0.18);
      border-radius: 16px; padding: 28px; box-shadow: 0 24px 48px rgba(0,0,0,0.45);
    }
    .brand { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }
    .brand img { width: 40px; height: 40px; border-radius: 10px; }
    .brand h1 { margin: 0; font-size: 18px; font-weight: 600; color: #f8fafc; }
    .brand p { margin: 2px 0 0; font-size: 12px; color: #94a3b8; }
    .box {
      background: rgba(15,23,42,0.7); border: 1px solid rgba(148,163,184,0.15);
      border-radius: 10px; padding: 12px 14px; font-size: 13px; margin-bottom: 18px; line-height: 1.6;
    }
    .box strong { color: #a5b4fc; }
    .err {
      background: rgba(239,68,68,0.14); border: 1px solid rgba(239,68,68,0.4); color: #fca5a5;
      border-radius: 10px; padding: 10px 12px; font-size: 13px; margin-bottom: 14px;
    }
    label { display: block; font-size: 13px; font-weight: 500; margin-bottom: 6px; color: #cbd5e1; }
    input[type="password"] {
      width: 100%; padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(148,163,184,0.28);
      background: #0b1020; color: #f8fafc; font-size: 14px; outline: none; margin-bottom: 16px;
    }
    input[type="password"]:focus { border-color: #6366f1; }
    .actions { display: flex; gap: 10px; }
    button {
      flex: 1; padding: 10px 14px; border-radius: 10px; font-size: 14px; font-weight: 600;
      cursor: pointer; border: 0;
    }
    .btn-primary { background: #4f46e5; color: #fff; }
    .btn-primary:hover { background: #4338ca; }
    .btn-cancel { background: rgba(148,163,184,0.14); color: #cbd5e1; }
    .hint { margin: 14px 0 0; font-size: 12px; color: #64748b; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">
      <img src="/icon-192.png" alt="GeminiDesk MCP" />
      <div>
        <h1>GeminiDesk MCP</h1>
        <p>OAuth 2.1 安全授权确认</p>
      </div>
    </div>
    <div class="box">
      <div><strong>请求方：</strong>${escapeHtml(tx.clientName)}</div>
      <div><strong>回调域：</strong>${escapeHtml(redirectHost)}</div>
      <div><strong>权限范围：</strong>${escapeHtml(tx.scope)}</div>
    </div>
    ${errorMessage ? `<div class="err">${escapeHtml(errorMessage)}</div>` : ''}
    <form method="POST" action="/oauth/authorize">
      <input type="hidden" name="tx" value="${escapeHtml(tx.txId)}" />
      <label for="auth_token">输入本地 MCP Bearer Token 以批准授权</label>
      <input id="auth_token" name="auth_token" type="password" placeholder="mcp_..." autocomplete="current-password" autofocus />
      <div class="actions">
        <button type="submit" name="action" value="deny" class="btn-cancel">拒绝</button>
        <button type="submit" name="action" value="approve" class="btn-primary">确认授权</button>
      </div>
    </form>
    <p class="hint">Token 可在本地控制台 <code>http://127.0.0.1:3000</code> 查看；如重新生成主 Token，所有 OAuth 授权将自动失效。</p>
  </div>
</body>
</html>`;
  }
}
