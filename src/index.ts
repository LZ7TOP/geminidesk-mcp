#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import {
  ConfigStore,
  loadConfig,
  type ConfigPatch,
  type McpConfig,
  type UpstreamMcpServerConfig,
} from './config.js';
import { createMcpServerBundle } from './server.js';
import { readLocalSkill, scanLocalSkills } from './tools/extensions.js';
import {
  cancelAntigravityTaskById,
  getAntigravityConversationMessages,
  getOfficialAntigravitySnapshot,
  listAntigravityConversations,
  renameAntigravityConversation,
  startAntigravityTaskStream,
} from './tools/antigravity.js';
import { AuditLogger, type AuditCategory } from './utils/audit.js';
import {
  artifactStore,
  setArtifactLocalBaseResolver,
  setArtifactPublicBaseResolver,
} from './utils/artifactStore.js';
import { authRateLimiter, getClientIp, isIpAllowed } from './utils/authGuard.js';
import {
  getDaemonStatus,
  installDaemon,
  readDaemonLogs,
  restartDaemon,
  uninstallDaemon,
} from './utils/daemon.js';
import { runProcess, startShellCommandStream, type StreamCommandHandle } from './utils/exec.js';
import { lookupIpInfo } from './utils/ipLookup.js';
import { runtimeLogger } from './utils/logger.js';
import {
  assertCommandAllowed,
  assertFeatureEnabled,
  resolveAuthorizedPath,
} from './utils/security.js';
import { TunnelManager } from './utils/tunnel.js';
import {
  classifyRequestChannel,
  detectRequestAuthMode,
  extractMcpActionFromBody,
  maskQueryString,
  TrafficMonitor,
} from './utils/trafficMonitor.js';
import { ConsoleAuthManager, extractRpId } from './utils/consoleAuth.js';
import {
  deleteLocalClientMcpServer,
  resolveLocalMcpEntryRaw,
  scanLocalMcpServers,
  upsertLocalClientMcpServer,
  type LocalClientId,
} from './utils/localMcpScanner.js';
import { OAuthManager } from './utils/oauth.js';
import { upstreamMcpManager } from './utils/upstreamMcp.js';
import { applyProjectUpdate, checkProjectUpdate } from './utils/updater.js';

const oauthManager = new OAuthManager();
const consoleAuth = new ConsoleAuthManager();

const MAX_JSON_BODY_BYTES = 24 * 1024 * 1024;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR_CANDIDATES = [
  path.join(__dirname, 'public'),
  path.resolve(__dirname, '../dist/public'),
];

const STATIC_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
};

const PUBLIC_ICON_PATHS = new Set([
  '/favicon.ico',
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
]);

async function resolvePublicFile(relativePath: string): Promise<string | null> {
  const safeRel = relativePath.replace(/^\/+/, '');
  for (const baseDir of PUBLIC_DIR_CANDIDATES) {
    const candidate = path.resolve(baseDir, safeRel);
    if (candidate !== baseDir && !candidate.startsWith(`${baseDir}${path.sep}`)) continue;
    try {
      const st = await fs.stat(candidate);
      if (st.isFile()) return candidate;
    } catch {
      continue;
    }
  }
  return null;
}

function buildCloudGeminiInfo(cfg: McpConfig, tunnelManager: TunnelManager) {
  const tunnelStatus = tunnelManager.getStatus();
  const publicBase = (
    tunnelStatus.publicUrl ||
    cfg.tunnel.customPublicUrl ||
    `http://${cfg.http.host}:${cfg.http.port}`
  ).replace(/\/+$/, '');

  const streamableUrl = `${publicBase}${cfg.http.path}`;
  const sseUrl = `${publicBase}/sse`;
  const querySuffix =
    cfg.http.authToken && cfg.http.allowQueryToken
      ? `?token=${encodeURIComponent(cfg.http.authToken)}`
      : '';

  return {
    hasPublicHttps: publicBase.startsWith('https://'),
    publicBase,
    streamableUrl,
    streamableUrlWithToken: `${streamableUrl}${querySuffix}`,
    sseUrl,
    sseUrlWithToken: `${sseUrl}${querySuffix}`,
    hasAuthToken: Boolean(cfg.http.authToken),
    allowQueryToken: cfg.http.allowQueryToken,
  };
}

async function runMcpSelfTest(cfg: McpConfig) {
  const startedAt = Date.now();
  const localHost = cfg.http.host === '0.0.0.0' ? '127.0.0.1' : cfg.http.host;
  const localMcpUrl = `http://${localHost}:${cfg.http.port}${cfg.http.path}`;
  const headers: Record<string, string> = {};
  if (cfg.http.authToken) {
    headers.Authorization = `Bearer ${cfg.http.authToken}`;
  }

  const transport = new StreamableHTTPClientTransport(new URL(localMcpUrl), {
    requestInit: { headers },
  });
  const client = new Client({ name: 'local-selftest', version: '1.6.0' });
  await client.connect(transport);
  const listRes = await client.listTools();
  await transport.terminateSession().catch(() => {});
  await client.close();

  const sseCtrl = new AbortController();
  const sseResp = await fetch(`http://${localHost}:${cfg.http.port}/sse`, {
    headers,
    signal: sseCtrl.signal,
  });
  const sseOk = sseResp.status === 200;
  sseCtrl.abort();

  return {
    ok: true,
    durationMs: Date.now() - startedAt,
    streamableHttp: {
      ok: true,
      url: localMcpUrl,
      toolCount: listRes.tools.length,
    },
    sseEndpoint: {
      ok: sseOk,
      status: sseResp.status,
      url: `http://${localHost}:${cfg.http.port}/sse`,
    },
  };
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  if (res.headersSent) return;
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function sendJsonRpcError(
  res: ServerResponse,
  statusCode: number,
  code: number,
  message: string,
): void {
  sendJson(res, statusCode, {
    jsonrpc: '2.0',
    error: { code, message },
    id: null,
  });
}

function readRawBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_JSON_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    });

    req.on('error', (err) => reject(err));
  });
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const raw = (await readRawBody(req)).trim();
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON body');
  }
}

async function readFormOrJsonBody(req: IncomingMessage): Promise<Record<string, string>> {
  const raw = (await readRawBody(req)).trim();
  if (!raw) return {};
  const contentType = String(req.headers['content-type'] ?? '').toLowerCase();
  if (contentType.includes('application/json') || raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string') out[k] = v;
        else if (v !== undefined && v !== null) out[k] = String(v);
      }
      return out;
    } catch {
      throw new Error('Invalid JSON body');
    }
  }
  const params = new URLSearchParams(raw);
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) {
    out[k] = v;
  }
  return out;
}

function safeCompareTokens(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function verifyAuthToken(req: IncomingMessage, url: URL, cfg: McpConfig): boolean {
  const expectedToken = cfg.http.authToken;
  if (!expectedToken) return true;

  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (
      safeCompareTokens(bearer, expectedToken) ||
      oauthManager.verifyAccessToken(bearer, expectedToken)
    ) {
      return true;
    }
  }

  const apiKeyHeader = req.headers['x-api-key'];
  const apiKey = Array.isArray(apiKeyHeader) ? apiKeyHeader[0] : apiKeyHeader;
  if (apiKey && safeCompareTokens(apiKey.trim(), expectedToken)) {
    return true;
  }

  if (cfg.http.allowQueryToken) {
    const queryToken = url.searchParams.get('token');
    if (queryToken && safeCompareTokens(queryToken.trim(), expectedToken)) {
      return true;
    }
  }

  return false;
}

function resolveRequestOrigin(req: IncomingMessage, cfg: McpConfig): string {
  const rawProto = req.headers['x-forwarded-proto'];
  const forwardedProto = (Array.isArray(rawProto) ? rawProto[0] : rawProto)
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  const cfVisitor = typeof req.headers['cf-visitor'] === 'string' ? req.headers['cf-visitor'] : '';
  const isHttps =
    forwardedProto === 'https' ||
    cfVisitor.includes('"scheme":"https"') ||
    (!isDirectLocalLoopback(req) && /^https:\/\//i.test(cfg.tunnel.customPublicUrl || ''));
  const rawHost = req.headers['x-forwarded-host'] || req.headers.host;
  const host =
    (Array.isArray(rawHost) ? rawHost[0] : rawHost)?.split(',')[0]?.trim() ||
    `${cfg.http.host}:${cfg.http.port}`;
  return `${isHttps ? 'https' : 'http'}://${host}`;
}

function isDirectLocalLoopback(req: IncomingMessage): boolean {
  if (
    req.headers['x-forwarded-for'] ||
    req.headers['cf-connecting-ip'] ||
    req.headers['x-real-ip'] ||
    req.headers.forwarded
  ) {
    return false;
  }
  const addr = req.socket?.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function applySecurityHeaders(res: ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
}

function verifyAuthOrReject(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  cfg: McpConfig,
  isJsonRpc = false,
): boolean {
  const clientIp = getClientIp(req);
  const lockState = authRateLimiter.checkLocked(clientIp);
  if (lockState.locked) {
    res.writeHead(429, {
      'Content-Type': 'application/json; charset=utf-8',
      'Retry-After': String(lockState.retryAfterSec),
    });
    res.end(
      JSON.stringify(
        isJsonRpc
          ? {
              jsonrpc: '2.0',
              error: {
                code: -32001,
                message: `Too many failed auth attempts. Retry after ${lockState.retryAfterSec}s.`,
              },
              id: null,
            }
          : {
              ok: false,
              error: `认证失败次数过多，请 ${lockState.retryAfterSec} 秒后再试`,
            },
      ),
    );
    return false;
  }

  const loopback = isDirectLocalLoopback(req);
  if (!cfg.http.authToken) {
    if (loopback) return true;
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify(
        isJsonRpc
          ? {
              jsonrpc: '2.0',
              error: {
                code: -32001,
                message: 'Remote access blocked: Bearer authToken is not configured.',
              },
              id: null,
            }
          : {
              ok: false,
              error:
                'Remote access blocked: Bearer authToken must be configured on localhost first.',
            },
      ),
    );
    return false;
  }

  if (verifyAuthToken(req, url, cfg)) {
    authRateLimiter.recordSuccess(clientIp);
    return true;
  }

  const origin = resolveRequestOrigin(req, cfg);
  const wwwAuthenticate = `Bearer realm="geminidesk-mcp", resource_metadata="${origin}/.well-known/oauth-protected-resource"`;

  // Unauthenticated HEAD discovery probes (e.g. Gemini OAuth metadata discovery) should receive
  // 401 + WWW-Authenticate without burning rate-limit attempts when no credentials were presented.
  const hasAnyCredential =
    Boolean(req.headers.authorization) ||
    Boolean(req.headers['x-api-key']) ||
    Boolean(url.searchParams.get('token'));
  if (req.method === 'HEAD' && !hasAnyCredential) {
    res.writeHead(401, {
      'Content-Type': 'application/json; charset=utf-8',
      'WWW-Authenticate': wwwAuthenticate,
    });
    res.end();
    return false;
  }

  const fail = authRateLimiter.recordFailure(clientIp);
  runtimeLogger.warn(
    'auth',
    `拒绝未授权访问 ${req.method} ${url.pathname} (IP=${clientIp}, 剩余尝试=${fail.remainingAttempts})`,
  );
  if (fail.locked) {
    res.writeHead(429, {
      'Content-Type': 'application/json; charset=utf-8',
      'Retry-After': String(fail.retryAfterSec),
    });
    res.end(
      JSON.stringify(
        isJsonRpc
          ? {
              jsonrpc: '2.0',
              error: {
                code: -32001,
                message: `Too many failed auth attempts. Locked for ${fail.retryAfterSec}s.`,
              },
              id: null,
            }
          : { ok: false, error: `连续认证失败，IP 已临时锁定 ${fail.retryAfterSec} 秒` },
      ),
    );
    return false;
  }

  res.writeHead(401, {
    'Content-Type': 'application/json; charset=utf-8',
    'WWW-Authenticate': wwwAuthenticate,
  });
  res.end(
    JSON.stringify(
      isJsonRpc
        ? { jsonrpc: '2.0', error: { code: -32001, message: 'Unauthorized' }, id: null }
        : { ok: false, error: 'Unauthorized: Bearer token required' },
    ),
  );
  return false;
}

function applyCorsHeaders(
  req: IncomingMessage,
  res: ServerResponse,
  allowedOrigins: string[],
): void {
  const origin = req.headers.origin;
  if (!origin || allowedOrigins.length === 0) return;
  if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigins.includes('*') ? '*' : origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-API-Key, Mcp-Session-Id',
    );
    res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
  }
}

async function serveStaticFile(
  res: ServerResponse,
  relativePath: string,
  contentType: string,
): Promise<boolean> {
  const filePath = await resolvePublicFile(relativePath);
  if (!filePath) return false;
  const content = await fs.readFile(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
  });
  res.end(content);
  return true;
}

function writeSseEvent(res: ServerResponse, event: string, data: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function parseToolResultPayload(result: {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
}) {
  const text = result.content.find((c) => c.type === 'text')?.text ?? '';
  if (result.isError) {
    return { ok: false, error: text, raw: result };
  }
  try {
    return { ok: true, data: JSON.parse(text), raw: result };
  } catch {
    return { ok: true, data: text, raw: result };
  }
}

async function handleDaemonCli(argv: string[]): Promise<boolean> {
  if (argv[0] !== 'daemon') return false;
  const sub = argv[1] ?? 'status';
  const cfg = loadConfig(argv.slice(2));
  const store = new ConfigStore(cfg);

  if (sub === 'status') {
    const status = await getDaemonStatus();
    console.log(JSON.stringify(status, null, 2));
    return true;
  }
  if (sub === 'install') {
    const status = await installDaemon({
      port: cfg.http.port,
      host: cfg.http.host,
      saveConfigFn: (targetPath) => store.saveToFile(targetPath),
    });
    console.log(JSON.stringify(status, null, 2));
    return true;
  }
  if (sub === 'uninstall') {
    const status = await uninstallDaemon();
    console.log(JSON.stringify(status, null, 2));
    return true;
  }
  if (sub === 'restart') {
    const status = await restartDaemon();
    console.log(JSON.stringify(status, null, 2));
    return true;
  }
  if (sub === 'logs') {
    const logs = await readDaemonLogs(120);
    console.log('=== STDOUT ===\n' + logs.stdout + '\n=== STDERR ===\n' + logs.stderr);
    return true;
  }

  throw new Error(
    `Unknown daemon subcommand "${sub}". Use: install | uninstall | status | restart | logs.`,
  );
}

function handleConsoleAuthCli(argv: string[]): boolean {
  if (argv[0] !== 'console-auth') return false;
  const sub = argv[1] ?? 'status';
  if (sub === 'status') {
    console.log(JSON.stringify(consoleAuth.getManageView(), null, 2));
    return true;
  }
  if (sub === 'reset') {
    consoleAuth.resetAll();
    console.log(
      JSON.stringify(
        { ok: true, message: 'Console auth (passkeys, password, TOTP) reset.' },
        null,
        2,
      ),
    );
    return true;
  }
  throw new Error(`Unknown console-auth subcommand "${sub}". Use: status | reset.`);
}

async function startStdioServer(configStore: ConfigStore, audit: AuditLogger): Promise<void> {
  const initCfg = configStore.get();
  if (initCfg.extensions.enabled && initCfg.extensions.upstreamServers.length > 0) {
    await upstreamMcpManager.syncAll(initCfg.extensions.upstreamServers).catch(() => {});
  }
  const { server } = createMcpServerBundle(configStore, audit);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  const cfg = configStore.get();
  runtimeLogger.info(
    'stdio',
    `已启动 (accessMode=${cfg.accessMode}, allowedRoots=${cfg.allowedRoots.join(',')})`,
  );

  const shutdown = async () => {
    configStore.stopWatching();
    await upstreamMcpManager.closeAll().catch(() => {});
    await server.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

async function startHttpServer(configStore: ConfigStore, audit: AuditLogger): Promise<void> {
  let uiBundle = createMcpServerBundle(configStore, audit);
  const refreshUiBundle = () => {
    uiBundle = createMcpServerBundle(configStore, audit);
  };
  const tunnelManager = new TunnelManager();
  tunnelManager.setLogger((level, message) => {
    if (level === 'warn') runtimeLogger.warn('tunnel', message);
    else runtimeLogger.info('tunnel', message);
  });
  setArtifactLocalBaseResolver(() => {
    const c = configStore.get();
    const localHost = c.http.host === '0.0.0.0' ? '127.0.0.1' : c.http.host;
    return `http://${localHost}:${c.http.port}`;
  });
  setArtifactPublicBaseResolver(() => {
    const c = configStore.get();
    return tunnelManager.getStatus().publicUrl || c.tunnel.customPublicUrl || null;
  });
  const trafficMonitor = new TrafficMonitor();
  const activeTerminalRuns = new Map<string, StreamCommandHandle>();
  const sessions = new Map<
    string,
    {
      transport: StreamableHTTPServerTransport;
      closeServer: () => Promise<void>;
    }
  >();
  const sseSessions = new Map<
    string,
    {
      transport: SSEServerTransport;
      closeServer: () => Promise<void>;
    }
  >();
  const revokedSessionIds = new Set<string>();
  const MAX_REVOKED_SESSION_IDS = 2000;
  const markSessionRevoked = (sid: string): void => {
    revokedSessionIds.add(sid);
    if (revokedSessionIds.size > MAX_REVOKED_SESSION_IDS) {
      const first = revokedSessionIds.values().next().value;
      if (first) revokedSessionIds.delete(first);
    }
  };

  const trackRecoveredHttpSession = (params: {
    sessionId: string;
    req: http.IncomingMessage;
    url: URL;
    clientIp: string;
    isLoopback: boolean;
    mcpMeta?: { mcpMethod?: string | null; clientName?: string; clientVersion?: string };
  }): void => {
    if (trafficMonitor.hasMcpSession(params.sessionId)) {
      trafficMonitor.touchMcpSession(params.sessionId, params.req, params.url, params.mcpMeta);
      return;
    }
    trafficMonitor.registerMcpSession({
      id: params.sessionId,
      kind: 'mcp-http',
      req: params.req,
      url: params.url,
      clientIp: params.clientIp,
      isLoopback: params.isLoopback,
      clientName: params.mcpMeta?.clientName || 'MCP HTTP 客户端 (已热恢复)',
      clientVersion: params.mcpMeta?.clientVersion,
      lastMcpAction: params.mcpMeta?.mcpMethod || 'session:recovered',
    });
    runtimeLogger.info(
      'http',
      `已自动热恢复 MCP HTTP 会话 ${params.sessionId.slice(0, 12)}… (${params.clientIp})`,
    );
  };

  const closeAllMcpSessions = async (): Promise<number> => {
    let closed = 0;
    for (const [sid, s] of sessions.entries()) {
      markSessionRevoked(sid);
      sessions.delete(sid);
      trafficMonitor.removeMcpSession(sid);
      closed += 1;
      await s.transport.close().catch(() => {});
      await s.closeServer().catch(() => {});
    }
    for (const [sid, s] of sseSessions.entries()) {
      sseSessions.delete(sid);
      trafficMonitor.removeMcpSession(sid);
      closed += 1;
      await s.transport.close().catch(() => {});
      await s.closeServer().catch(() => {});
    }
    return closed;
  };

  const httpServer = http.createServer(async (req, res) => {
    const cfg = configStore.get();
    const reqStartedMs = Date.now();
    let reqMcpMethod: string | null = null;
    let reqSessionId: string | null = null;
    try {
      applySecurityHeaders(res);
      applyCorsHeaders(req, res, cfg.http.corsOrigins);
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      const isLoopback = isDirectLocalLoopback(req);
      const clientIp = getClientIp(req);

      const isStaticNoise =
        url.pathname.startsWith('/assets/') ||
        /\.(?:svg|png|ico|webp|jpg|jpeg|css|js|woff2?)$/i.test(url.pathname) ||
        (req.method === 'GET' && url.pathname === '/api/sessions');

      if (!isStaticNoise) {
        const hdrSid = req.headers['mcp-session-id'];
        reqSessionId =
          (Array.isArray(hdrSid) ? hdrSid[0] : hdrSid) || url.searchParams.get('sessionId') || null;

        if (url.pathname.startsWith('/api/') || url.pathname === '/' || url.pathname === '/ui') {
          const consoleSess = consoleAuth.verifySessionRequest(req);
          const consoleId = trafficMonitor.touchConsoleUser({
            req,
            url,
            clientIp,
            isLoopback,
            authLabel: consoleSess ? '已登录用户' : isLoopback ? '本机控制台' : undefined,
            expiresAtMs: consoleSess?.exp ? consoleSess.exp * 1000 : undefined,
          });
          if (!reqSessionId) reqSessionId = consoleId;
        }

        res.on('finish', () => {
          const ua = Array.isArray(req.headers['user-agent'])
            ? req.headers['user-agent'].join(', ')
            : (req.headers['user-agent'] ?? '');
          const origin = Array.isArray(req.headers.origin)
            ? req.headers.origin.join(', ')
            : (req.headers.origin ?? '');
          const referer = Array.isArray(req.headers.referer)
            ? req.headers.referer.join(', ')
            : (req.headers.referer ?? '');
          const host = Array.isArray(req.headers.host)
            ? req.headers.host.join(', ')
            : (req.headers.host ?? '');
          trafficMonitor.recordRequest({
            timestamp: new Date(reqStartedMs).toISOString(),
            method: req.method || 'GET',
            path: url.pathname,
            query: maskQueryString(url),
            channel: classifyRequestChannel(url.pathname, cfg.http.path),
            clientIp,
            isLoopback,
            userAgent: ua,
            origin,
            referer,
            host,
            sessionId: reqSessionId,
            authMode: detectRequestAuthMode(req, url, isLoopback),
            mcpMethod: reqMcpMethod,
            statusCode: res.statusCode || 200,
            durationMs: Date.now() - reqStartedMs,
          });
        });
      }

      if (!isIpAllowed(clientIp, cfg.http.allowedIps, isLoopback)) {
        runtimeLogger.warn(
          'auth',
          `IP ${clientIp} 不在 allowedIps 白名单内，已拦截 ${url.pathname}`,
        );
        sendJson(res, 403, {
          ok: false,
          error: `Forbidden: client IP "${clientIp}" is not allowlisted.`,
        });
        return;
      }

      // Public health check (minimal on unauthenticated remote requests to avoid metadata leak)
      if (req.method === 'GET' && url.pathname === '/health') {
        if (!isLoopback && (!cfg.http.authToken || !verifyAuthToken(req, url, cfg))) {
          sendJson(res, 200, { status: 'ok' });
          return;
        }
        const tunnelStatus = tunnelManager.getStatus();
        sendJson(res, 200, {
          status: 'ok',
          version: '1.6.0',
          transports: ['streamable-http', 'sse'],
          endpoints: {
            streamableHttp: cfg.http.path,
            sse: '/sse',
            messages: '/messages',
          },
          uiEnabled: cfg.ui.enabled,
          uiLocalOnly: cfg.ui.localOnly,
          stateless: cfg.http.stateless,
          accessMode: cfg.accessMode,
          activeSessions: sessions.size + sseSessions.size,
          publicUrl: tunnelStatus.publicUrl || cfg.tunnel.customPublicUrl || null,
        });
        return;
      }

      // OAuth 2.1 Discovery & Authorization Server endpoints (RFC 9728 / RFC 8414 / RFC 7591 / RFC 9207)
      if (
        req.method === 'GET' &&
        (url.pathname === '/.well-known/oauth-protected-resource' ||
          url.pathname.startsWith('/.well-known/oauth-protected-resource/'))
      ) {
        const origin = resolveRequestOrigin(req, cfg);
        const subPath =
          url.pathname.slice('/.well-known/oauth-protected-resource'.length) || '/mcp';
        sendJson(res, 200, oauthManager.getProtectedResourceMetadata(origin, subPath));
        return;
      }

      if (
        req.method === 'GET' &&
        (url.pathname === '/.well-known/oauth-authorization-server' ||
          url.pathname.startsWith('/.well-known/oauth-authorization-server/') ||
          url.pathname === '/.well-known/openid-configuration')
      ) {
        const origin = resolveRequestOrigin(req, cfg);
        sendJson(res, 200, oauthManager.getAuthorizationServerMetadata(origin));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/oauth/register') {
        const body = (await readJsonBody(req)) as Record<string, unknown> | undefined;
        const result = oauthManager.registerClient(body && typeof body === 'object' ? body : {});
        sendJson(res, result.status, result.payload);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/oauth/authorize') {
        if (!cfg.http.authToken) {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(
            'Server authToken must be configured on localhost (http://127.0.0.1:3000) before remote OAuth is allowed.',
          );
          return;
        }
        const origin = resolveRequestOrigin(req, cfg);
        const created = oauthManager.createPendingAuthTx({
          clientId: url.searchParams.get('client_id') ?? '',
          redirectUri: url.searchParams.get('redirect_uri') ?? '',
          responseType: url.searchParams.get('response_type') ?? '',
          state: url.searchParams.get('state') ?? undefined,
          scope: url.searchParams.get('scope') ?? undefined,
          resource: url.searchParams.get('resource') ?? undefined,
          codeChallenge: url.searchParams.get('code_challenge') ?? undefined,
          codeChallengeMethod: url.searchParams.get('code_challenge_method') ?? undefined,
          origin,
        });
        if (!created.ok) {
          sendJson(res, 400, { error: created.error, error_description: created.description });
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(oauthManager.renderAuthorizePage(created.tx));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/oauth/authorize') {
        const lockState = authRateLimiter.checkLocked(clientIp);
        if (lockState.locked) {
          res.writeHead(429, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Retry-After': String(lockState.retryAfterSec),
          });
          res.end(`认证失败次数过多，请 ${lockState.retryAfterSec} 秒后再试`);
          return;
        }
        const form = await readFormOrJsonBody(req);
        const txId = form.tx ?? '';
        const action = form.action ?? 'approve';
        const tx = oauthManager.getPendingTx(txId);
        if (!tx) {
          sendJson(res, 400, {
            error: 'invalid_request',
            error_description: 'Authorization session expired or invalid.',
          });
          return;
        }

        if (action === 'deny') {
          oauthManager.consumePendingTx(txId);
          const target = new URL(tx.redirectUri);
          target.searchParams.set('error', 'access_denied');
          if (tx.state) target.searchParams.set('state', tx.state);
          target.searchParams.set('iss', tx.origin);
          res.writeHead(302, { Location: target.toString(), 'Cache-Control': 'no-store' });
          res.end();
          return;
        }

        const submittedToken = (form.auth_token ?? '').trim();
        if (
          !cfg.http.authToken ||
          !submittedToken ||
          !safeCompareTokens(submittedToken, cfg.http.authToken)
        ) {
          const fail = authRateLimiter.recordFailure(clientIp);
          runtimeLogger.warn(
            'auth',
            `OAuth 授权页 Token 验证失败 (IP=${clientIp}, 剩余尝试=${fail.remainingAttempts})`,
          );
          res.writeHead(fail.locked ? 429 : 200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(
            oauthManager.renderAuthorizePage(
              tx,
              fail.locked
                ? `连续失败次数过多，请 ${fail.retryAfterSec} 秒后再试`
                : `Bearer Token 不正确（还剩 ${fail.remainingAttempts} 次尝试）`,
            ),
          );
          return;
        }

        authRateLimiter.recordSuccess(clientIp);
        const issued = oauthManager.consumePendingTxAndIssueCode(txId);
        if (!issued) {
          sendJson(res, 400, {
            error: 'invalid_request',
            error_description: 'Authorization session expired.',
          });
          return;
        }
        const target = new URL(issued.tx.redirectUri);
        target.searchParams.set('code', issued.code);
        if (issued.tx.state) target.searchParams.set('state', issued.tx.state);
        target.searchParams.set('iss', issued.tx.origin);
        res.writeHead(302, { Location: target.toString(), 'Cache-Control': 'no-store' });
        res.end();
        return;
      }

      if (req.method === 'POST' && url.pathname === '/oauth/token') {
        const body = await readFormOrJsonBody(req);
        let clientId = body.client_id;
        let clientSecret = body.client_secret;
        const authHeader = req.headers.authorization;
        if (authHeader?.startsWith('Basic ')) {
          try {
            const decoded = Buffer.from(
              authHeader.slice('Basic '.length).trim(),
              'base64',
            ).toString('utf8');
            const colonIdx = decoded.indexOf(':');
            if (colonIdx >= 0) {
              clientId = decodeURIComponent(decoded.slice(0, colonIdx));
              clientSecret = decodeURIComponent(decoded.slice(colonIdx + 1));
            }
          } catch {
            // ignore malformed Basic header
          }
        }
        const result = oauthManager.exchangeToken({
          grantType: body.grant_type ?? '',
          code: body.code,
          redirectUri: body.redirect_uri,
          codeVerifier: body.code_verifier,
          refreshToken: body.refresh_token,
          clientId,
          clientSecret,
          masterToken: cfg.http.authToken,
        });
        if (!res.headersSent) {
          res.writeHead(result.status, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            Pragma: 'no-cache',
          });
          res.end(JSON.stringify(result.payload));
        }
        return;
      }

      if (req.method === 'GET' && url.pathname.startsWith('/.well-known/')) {
        sendJson(res, 404, { error: 'Not Found' });
        return;
      }

      // Capability-token signed temporary artifact delivery (limited downloads & TTL)
      if (req.method === 'GET' && url.pathname.startsWith('/artifacts/')) {
        const parts = url.pathname.slice('/artifacts/'.length).split('/').filter(Boolean);
        const token = parts[0] ? decodeURIComponent(parts[0]) : '';
        const entry = token ? artifactStore.consume(token) : null;
        if (!entry) {
          sendJson(res, 404, {
            ok: false,
            error: 'Artifact not found, expired, or download limit reached.',
          });
          return;
        }
        try {
          const buf = await fs.readFile(entry.filePath);
          const forceDownload = url.searchParams.get('download') === '1';
          const dispositionType =
            forceDownload || entry.disposition === 'attachment' ? 'attachment' : 'inline';
          const encodedName = encodeURIComponent(entry.fileName);
          res.writeHead(200, {
            'Content-Type': entry.mimeType,
            'Content-Length': String(buf.length),
            'Content-Disposition': `${dispositionType}; filename*=UTF-8''${encodedName}`,
            'Cache-Control': 'private, no-store',
          });
          res.end(buf);
        } catch (err) {
          sendJson(res, 404, {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        return;
      }

      // Public brand icons (allowed even when ui.localOnly=true so remote MCP clients/browsers can display the logo)
      if (req.method === 'GET' && PUBLIC_ICON_PATHS.has(url.pathname)) {
        const rel = url.pathname.slice(1);
        const ext = path.extname(rel).toLowerCase();
        const mime = STATIC_MIME_TYPES[ext] ?? 'application/octet-stream';
        const served = await serveStaticFile(res, rel, mime);
        if (!served) res.writeHead(404).end();
        return;
      }

      // Built-in Web Console static assets
      if (cfg.ui.enabled && req.method === 'GET') {
        if (url.pathname === '/' || url.pathname === '/ui' || url.pathname === '/ui/') {
          if (cfg.ui.localOnly && !isLoopback) {
            sendJson(res, 403, {
              ok: false,
              error:
                'Web Console is restricted to localhost (ui.localOnly=true). Open http://127.0.0.1:3000 directly on the host machine.',
            });
            return;
          }
          const served = await serveStaticFile(res, 'index.html', 'text/html; charset=utf-8');
          if (!served) {
            sendJson(res, 500, {
              error: 'Web Console index.html not found. Run npm run build first.',
            });
          }
          return;
        }
        if (
          url.pathname.startsWith('/assets/') ||
          /\.(?:svg|png|ico|webp|jpg|jpeg|woff2?)$/i.test(url.pathname)
        ) {
          if (cfg.ui.localOnly && !isLoopback) {
            sendJson(res, 403, { ok: false, error: 'Web Console assets restricted to localhost.' });
            return;
          }
          const rel = url.pathname.slice(1);
          const ext = path.extname(rel).toLowerCase();
          const mime = STATIC_MIME_TYPES[ext] ?? 'application/octet-stream';
          const served = await serveStaticFile(res, rel, mime);
          if (!served) res.writeHead(404).end();
          return;
        }
      }

      // Web Console REST API routes (/api/*)
      if (url.pathname.startsWith('/api/')) {
        if (!cfg.ui.enabled) {
          sendJson(res, 404, { ok: false, error: 'Web UI API is disabled.' });
          return;
        }
        if (cfg.ui.localOnly && !isLoopback) {
          sendJson(res, 403, {
            ok: false,
            error: 'Admin API is restricted to localhost (ui.localOnly=true).',
          });
          return;
        }

        // Pre-lock Console Gate endpoints (status, login, passkey challenge, logout)
        const requestOrigin = resolveRequestOrigin(req, cfg);
        const requestIsHttps = requestOrigin.startsWith('https://');
        const requestRpId = extractRpId(
          (Array.isArray(req.headers['x-forwarded-host'])
            ? req.headers['x-forwarded-host'][0]
            : req.headers['x-forwarded-host']) || req.headers.host,
        );

        if (req.method === 'GET' && url.pathname === '/api/console-auth/status') {
          sendJson(res, 200, {
            ok: true,
            ...consoleAuth.getPublicStatus(req, isLoopback),
            rpId: requestRpId,
          });
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/console-auth/logout') {
          consoleAuth.clearSessionCookie(res, requestIsHttps);
          sendJson(res, 200, { ok: true });
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/console-auth/login/password') {
          const lockState = authRateLimiter.checkLocked(clientIp);
          if (lockState.locked) {
            sendJson(res, 429, {
              ok: false,
              error: `认证失败次数过多，请 ${lockState.retryAfterSec} 秒后再试`,
            });
            return;
          }
          const body = ((await readJsonBody(req)) ?? {}) as {
            password?: string;
            totpCode?: string;
          };
          const verified = consoleAuth.verifyPasswordAndTotp(body.password, body.totpCode);
          if (!verified.ok || !verified.via) {
            const fail = authRateLimiter.recordFailure(clientIp);
            runtimeLogger.warn(
              'auth',
              `控制台密码/TOTP验证失败 (IP=${clientIp}, 剩余尝试=${fail.remainingAttempts})`,
            );
            sendJson(res, fail.locked ? 429 : 401, {
              ok: false,
              error: fail.locked
                ? `连续失败次数过多，请 ${fail.retryAfterSec} 秒后再试`
                : `${verified.error}（还剩 ${fail.remainingAttempts} 次尝试）`,
            });
            return;
          }
          authRateLimiter.recordSuccess(clientIp);
          const expiresAt = consoleAuth.issueSessionCookie(res, verified.via, requestIsHttps);
          sendJson(res, 200, {
            ok: true,
            via: verified.via,
            sessionExpiresAt: expiresAt,
            status: consoleAuth.getPublicStatus(req, isLoopback),
          });
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/console-auth/login/passkey/options') {
          try {
            const options = consoleAuth.createPasskeyLoginOptions(requestRpId, requestOrigin);
            sendJson(res, 200, { ok: true, options });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/console-auth/login/passkey/verify') {
          const lockState = authRateLimiter.checkLocked(clientIp);
          if (lockState.locked) {
            sendJson(res, 429, {
              ok: false,
              error: `认证失败次数过多，请 ${lockState.retryAfterSec} 秒后再试`,
            });
            return;
          }
          try {
            const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
            const used = consoleAuth.verifyPasskeyLogin(body, requestOrigin, requestRpId);
            authRateLimiter.recordSuccess(clientIp);
            const expiresAt = consoleAuth.issueSessionCookie(res, 'passkey', requestIsHttps);
            runtimeLogger.info('auth', `控制台通行密钥登录成功: ${used.name} (IP=${clientIp})`);
            sendJson(res, 200, {
              ok: true,
              via: 'passkey',
              passkeyName: used.name,
              sessionExpiresAt: expiresAt,
            });
          } catch (err) {
            const fail = authRateLimiter.recordFailure(clientIp);
            runtimeLogger.warn(
              'auth',
              `控制台通行密钥验证失败 (IP=${clientIp}, 剩余尝试=${fail.remainingAttempts})`,
            );
            sendJson(res, fail.locked ? 429 : 401, {
              ok: false,
              error: fail.locked
                ? `连续失败次数过多，请 ${fail.retryAfterSec} 秒后再试`
                : err instanceof Error
                  ? err.message
                  : String(err),
            });
          }
          return;
        }

        // Enforce Console Security Gate on ALL remaining /api/* endpoints before any config/tool access
        if (!consoleAuth.isRequestUnlocked(req, isLoopback)) {
          sendJson(res, 401, {
            ok: false,
            consoleLocked: true,
            error: '控制台已启用安全锁，请先通过通行密钥或控制台密码验证',
          });
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/auth/status') {
          sendJson(res, 200, {
            ok: true,
            hasAuthToken: Boolean(cfg.http.authToken),
            canGenerateLocally: isLoopback,
          });
          return;
        }
        const canGenerateTokenLocally =
          req.method === 'POST' && url.pathname === '/api/auth/generate-token' && isLoopback;
        if (!canGenerateTokenLocally && !verifyAuthOrReject(req, res, url, cfg, false)) {
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/tools') {
          sendJson(res, 200, {
            ok: true,
            tools: uiBundle.registry.listDescriptors(),
          });
          return;
        }

        if (req.method === 'POST' && url.pathname.startsWith('/api/tools/')) {
          const toolName = decodeURIComponent(url.pathname.slice('/api/tools/'.length));
          if (!uiBundle.registry.has(toolName)) {
            sendJson(res, 404, { ok: false, error: `Unknown tool: ${toolName}` });
            return;
          }
          const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
          const startedAt = Date.now();
          const result = await uiBundle.registry.invokeFromUi(toolName, body);
          const parsed = parseToolResultPayload(result);
          sendJson(res, parsed.ok ? 200 : 400, {
            ...parsed,
            durationMs: Date.now() - startedAt,
          });
          return;
        }

        // File Download / Upload / Archive endpoints for Web Console
        if (req.method === 'GET' && url.pathname === '/api/files/download') {
          const rawPath = url.searchParams.get('path') ?? '';
          try {
            assertFeatureEnabled(cfg.filesystem.read, 'filesystem.read');
            const targetPath = await resolveAuthorizedPath(rawPath, cfg);
            const stat = await fs.stat(targetPath);
            if (!stat.isFile()) {
              sendJson(res, 400, { ok: false, error: 'Only regular files can be downloaded.' });
              return;
            }
            const buf = await fs.readFile(targetPath);
            const fileName = encodeURIComponent(path.basename(targetPath));
            res.writeHead(200, {
              'Content-Type': 'application/octet-stream',
              'Content-Length': String(buf.length),
              'Content-Disposition': `attachment; filename*=UTF-8''${fileName}`,
            });
            res.end(buf);
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        // Stream a zip of the given paths without touching disk (paths are resolved against policy first)
        if (req.method === 'GET' && url.pathname === '/api/files/zip') {
          const rawPaths = url.searchParams.getAll('paths');
          if (rawPaths.length === 0) {
            sendJson(res, 400, {
              ok: false,
              error: 'At least one "paths" query parameter is required.',
            });
            return;
          }
          const startedAt = Date.now();
          try {
            assertFeatureEnabled(cfg.filesystem.read, 'filesystem.read');
            const resolvedInputs = await Promise.all(
              rawPaths.map((p) => resolveAuthorizedPath(p, cfg)),
            );
            const commonParent = path.dirname(resolvedInputs[0]);
            const relativeNames = resolvedInputs.map(
              (p) => path.relative(commonParent, p) || path.basename(p),
            );
            const archiveName = `${path.basename(commonParent) || 'archive'}-${new Date()
              .toISOString()
              .slice(0, 19)
              .replace(/[:T]/g, '-')}.zip`;

            res.writeHead(200, {
              'Content-Type': 'application/zip',
              'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(archiveName)}`,
              'Cache-Control': 'no-store',
            });

            if (process.platform === 'win32') {
              const tmpZip = path.join(os.tmpdir(), `mcp-zip-${randomUUID()}.zip`);
              const psPaths = resolvedInputs.map((p) => `'${p.replace(/'/g, "''")}'`).join(',');
              const psDest = tmpZip.replace(/'/g, "''");
              try {
                const zipProc = await runProcess(
                  'powershell.exe',
                  [
                    '-NoProfile',
                    '-NonInteractive',
                    '-Command',
                    `Compress-Archive -LiteralPath @(${psPaths}) -DestinationPath '${psDest}' -Force`,
                  ],
                  { timeoutMs: 120_000, maxOutputBytes: 256 * 1024 },
                );
                if (zipProc.exitCode !== 0) {
                  throw new Error(
                    zipProc.stderr.trim() || `Compress-Archive failed (${zipProc.exitCode})`,
                  );
                }
                const buf = await fs.readFile(tmpZip);
                res.end(buf);
              } finally {
                await fs.rm(tmpZip, { force: true }).catch(() => {});
              }
            } else {
              await new Promise<void>((resolve, reject) => {
                const child = spawn('zip', ['-r', '-q', '-', ...relativeNames], {
                  cwd: commonParent,
                  stdio: ['ignore', 'pipe', 'pipe'],
                });
                let stderr = '';
                child.stderr?.on('data', (chunk: Buffer) => {
                  stderr += chunk.toString('utf8');
                });
                child.stdout?.pipe(res);
                child.on('error', reject);
                child.on('close', (code) => {
                  if (code === 0) resolve();
                  else reject(new Error(stderr.trim() || `zip exited with code ${code}`));
                });
                res.on('close', () => {
                  if (child.exitCode === null) child.kill('SIGTERM');
                });
              });
            }
            audit.record({
              source: 'ui',
              category: 'read',
              action: 'files.zip',
              args: { count: resolvedInputs.length, commonParent },
              success: true,
              durationMs: Date.now() - startedAt,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            audit.record({
              source: 'ui',
              category: 'read',
              action: 'files.zip',
              args: { count: rawPaths.length },
              success: false,
              durationMs: Date.now() - startedAt,
              error: msg,
            });
            if (res.headersSent) {
              res.end();
            } else {
              sendJson(res, 400, { ok: false, error: msg });
            }
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/files/upload') {
          const startedAt = Date.now();
          try {
            assertFeatureEnabled(cfg.filesystem.write, 'filesystem.write');
            const body = ((await readJsonBody(req)) ?? {}) as {
              directory?: string;
              filename?: string;
              contentBase64?: string;
              overwrite?: boolean;
            };
            if (!body.directory || !body.filename || typeof body.contentBase64 !== 'string') {
              sendJson(res, 400, {
                ok: false,
                error: 'directory, filename, and contentBase64 are required.',
              });
              return;
            }
            const safeName = path.basename(body.filename);
            const targetPath = await resolveAuthorizedPath(
              path.join(body.directory, safeName),
              cfg,
            );
            const data = Buffer.from(body.contentBase64, 'base64');
            if (data.length > cfg.filesystem.maxWriteBytes) {
              throw new Error(
                `Upload exceeds maxWriteBytes (${cfg.filesystem.maxWriteBytes} bytes).`,
              );
            }
            if (!body.overwrite) {
              const exists = await fs
                .access(targetPath)
                .then(() => true)
                .catch(() => false);
              if (exists) throw new Error(`File already exists: ${targetPath}`);
            }
            await fs.mkdir(path.dirname(targetPath), { recursive: true });
            await fs.writeFile(targetPath, data);
            audit.record({
              source: 'ui',
              category: 'write',
              action: 'files.upload',
              args: { path: targetPath, size: data.length },
              success: true,
              durationMs: Date.now() - startedAt,
            });
            sendJson(res, 200, { ok: true, path: targetPath, size: data.length });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            sendJson(res, 400, { ok: false, error: msg });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/files/archive') {
          const startedAt = Date.now();
          try {
            const body = ((await readJsonBody(req)) ?? {}) as {
              action?: 'zip' | 'unzip';
              paths?: string[];
              sourcePath?: string;
              outputPath?: string;
            };
            if (body.action === 'zip') {
              assertFeatureEnabled(cfg.filesystem.read, 'filesystem.read');
              assertFeatureEnabled(cfg.filesystem.write, 'filesystem.write');
              if (!body.paths || body.paths.length === 0 || !body.outputPath) {
                throw new Error('paths and outputPath are required for zip.');
              }
              const resolvedInputs = await Promise.all(
                body.paths.map((p) => resolveAuthorizedPath(p, cfg)),
              );
              const resolvedOut = await resolveAuthorizedPath(body.outputPath, cfg);
              await fs.mkdir(path.dirname(resolvedOut), { recursive: true });
              const commonParent = path.dirname(resolvedInputs[0]);
              const relativeNames = resolvedInputs.map(
                (p) => path.relative(commonParent, p) || path.basename(p),
              );
              const resProc =
                process.platform === 'win32'
                  ? await runProcess(
                      'powershell.exe',
                      [
                        '-NoProfile',
                        '-NonInteractive',
                        '-Command',
                        `Compress-Archive -LiteralPath @(${resolvedInputs.map((p) => `'${p.replace(/'/g, "''")}'`).join(',')}) -DestinationPath '${resolvedOut.replace(/'/g, "''")}' -Force`,
                      ],
                      { timeoutMs: 60_000, maxOutputBytes: 256 * 1024 },
                    )
                  : await runProcess('zip', ['-r', resolvedOut, ...relativeNames], {
                      cwd: commonParent,
                      timeoutMs: 60_000,
                      maxOutputBytes: 256 * 1024,
                    });
              if (resProc.exitCode !== 0) {
                throw new Error(resProc.stderr.trim() || `zip failed (${resProc.exitCode})`);
              }
              audit.record({
                source: 'ui',
                category: 'write',
                action: 'files.zip',
                args: { outputPath: resolvedOut, count: resolvedInputs.length },
                success: true,
                durationMs: Date.now() - startedAt,
              });
              sendJson(res, 200, { ok: true, outputPath: resolvedOut });
              return;
            }

            if (body.action === 'unzip') {
              assertFeatureEnabled(cfg.filesystem.write, 'filesystem.write');
              if (!body.sourcePath || !body.outputPath) {
                throw new Error('sourcePath and outputPath are required for unzip.');
              }
              const src = await resolveAuthorizedPath(body.sourcePath, cfg);
              const dst = await resolveAuthorizedPath(body.outputPath, cfg);
              await fs.mkdir(dst, { recursive: true });
              const resProc =
                src.endsWith('.tar.gz') || src.endsWith('.tgz')
                  ? await runProcess('tar', ['-xzf', src, '-C', dst], {
                      timeoutMs: 60_000,
                      maxOutputBytes: 256 * 1024,
                    })
                  : process.platform === 'win32'
                    ? await runProcess(
                        'powershell.exe',
                        [
                          '-NoProfile',
                          '-NonInteractive',
                          '-Command',
                          `Expand-Archive -LiteralPath '${src.replace(/'/g, "''")}' -DestinationPath '${dst.replace(/'/g, "''")}' -Force`,
                        ],
                        { timeoutMs: 60_000, maxOutputBytes: 256 * 1024 },
                      )
                    : await runProcess('unzip', ['-o', src, '-d', dst], {
                        timeoutMs: 60_000,
                        maxOutputBytes: 256 * 1024,
                      });
              if (resProc.exitCode !== 0) {
                throw new Error(resProc.stderr.trim() || `extract failed (${resProc.exitCode})`);
              }
              audit.record({
                source: 'ui',
                category: 'write',
                action: 'files.unzip',
                args: { sourcePath: src, outputPath: dst },
                success: true,
                durationMs: Date.now() - startedAt,
              });
              sendJson(res, 200, { ok: true, outputPath: dst });
              return;
            }

            throw new Error('action must be "zip" or "unzip".');
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        // Daemon management endpoints
        if (req.method === 'GET' && url.pathname === '/api/daemon/status') {
          sendJson(res, 200, { ok: true, daemon: await getDaemonStatus() });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/daemon/install') {
          try {
            const daemon = await installDaemon({
              port: cfg.http.port,
              host: cfg.http.host,
              saveConfigFn: (target) => configStore.saveToFile(target),
            });
            audit.record({
              source: 'ui',
              category: 'control',
              action: 'daemon.install',
              args: { label: daemon.label },
              success: true,
              durationMs: 1,
            });
            sendJson(res, 200, { ok: true, daemon });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/daemon/uninstall') {
          try {
            const daemon = await uninstallDaemon();
            audit.record({
              source: 'ui',
              category: 'control',
              action: 'daemon.uninstall',
              args: {},
              success: true,
              durationMs: 1,
            });
            sendJson(res, 200, { ok: true, daemon });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/daemon/restart') {
          try {
            const daemon = await restartDaemon();
            sendJson(res, 200, { ok: true, daemon });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/daemon/logs') {
          const logs = await readDaemonLogs(150);
          sendJson(res, 200, { ok: true, ...logs });
          return;
        }

        // Tunnel management endpoints
        if (req.method === 'GET' && url.pathname === '/api/tunnel/status') {
          sendJson(res, 200, { ok: true, tunnel: tunnelManager.getStatus() });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/tunnel/install-cloudflared') {
          try {
            const result = await tunnelManager.installCloudflared();
            sendJson(res, 200, {
              ok: true,
              output: result.output,
              tunnel: tunnelManager.getStatus(),
            });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/tunnel/start') {
          try {
            const body = ((await readJsonBody(req)) ?? {}) as {
              mode?: 'quick' | 'token' | 'ngrok' | 'tailscale';
              token?: string;
              ngrokAuthToken?: string;
              ngrokDomain?: string;
            };
            const defaultMode =
              cfg.tunnel.provider === 'ngrok'
                ? 'ngrok'
                : cfg.tunnel.provider === 'tailscale'
                  ? 'tailscale'
                  : cfg.tunnel.cloudflareToken
                    ? 'token'
                    : 'quick';
            const mode = body.mode ?? defaultMode;
            const tunnel = await tunnelManager.startTunnel({
              localPort: cfg.http.port,
              localHost: cfg.http.host,
              mode,
              cloudflareToken: body.token ?? cfg.tunnel.cloudflareToken,
              ngrokAuthToken: body.ngrokAuthToken ?? cfg.tunnel.ngrokAuthToken,
              ngrokDomain: body.ngrokDomain ?? cfg.tunnel.ngrokDomain,
              keepAliveOnRestart: cfg.tunnel.keepAliveOnRestart,
              publicHealthUrl: cfg.tunnel.customPublicUrl,
            });
            audit.record({
              source: 'ui',
              category: 'control',
              action: 'tunnel.start',
              args: { mode, publicUrl: tunnel.publicUrl },
              success: true,
              durationMs: 1,
            });
            sendJson(res, 200, { ok: true, tunnel });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/tunnel/stop') {
          const tunnel = await tunnelManager.stop();
          audit.record({
            source: 'ui',
            category: 'control',
            action: 'tunnel.stop',
            args: {},
            success: true,
            durationMs: 1,
          });
          sendJson(res, 200, { ok: true, tunnel });
          return;
        }

        // Generate Auth Token, Security Status, Emergency Revoke & Self-Test MCP Protocols
        if (req.method === 'GET' && url.pathname === '/api/security/status') {
          const rate = authRateLimiter.getStatus();
          sendJson(res, 200, {
            ok: true,
            activeMcpSessions: sessions.size,
            activeSseSessions: sseSessions.size,
            activeArtifacts: artifactStore.listActive().length,
            lockedIps: rate.lockedIps,
            localOnly: cfg.ui.localOnly,
            hasAuthToken: Boolean(cfg.http.authToken),
            allowQueryToken: cfg.http.allowQueryToken,
            accessMode: cfg.accessMode,
            security: cfg.security,
            allowedIps: cfg.http.allowedIps,
          });
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/auth/emergency-revoke') {
          const body = ((await readJsonBody(req)) ?? {}) as {
            rotateToken?: boolean;
            stopTunnel?: boolean;
          };
          const closedSessions = await closeAllMcpSessions();
          const revokedArtifacts = artifactStore.revokeAll();
          authRateLimiter.clearAll();
          let newToken: string | null = null;
          if (body.rotateToken !== false) {
            newToken = `mcp_${randomBytes(20).toString('hex')}`;
            configStore.update({ http: { authToken: newToken } });
            configStore.saveToFile();
          }
          consoleAuth.revokeAllSessions();
          consoleAuth.clearSessionCookie(res, requestIsHttps);
          let tunnelStopped = false;
          if (body.stopTunnel) {
            await tunnelManager.stop().catch(() => {});
            tunnelStopped = true;
          }
          audit.record({
            source: 'ui',
            category: 'control',
            action: 'security.emergency_revoke',
            args: {
              closedSessions,
              revokedArtifacts,
              rotatedToken: Boolean(newToken),
              tunnelStopped,
            },
            success: true,
            durationMs: 1,
          });
          runtimeLogger.warn(
            'auth',
            `执行紧急安全熔断：断开 ${closedSessions} 个远程会话，作废 ${revokedArtifacts} 个临时外链${newToken ? '，已轮换密钥' : ''}${tunnelStopped ? '，已停止隧道' : ''}`,
          );
          sendJson(res, 200, {
            ok: true,
            closedSessions,
            revokedArtifacts,
            newToken,
            tunnelStopped,
            config: configStore.getSanitized(),
          });
          return;
        }

        // Authenticated Console Auth management endpoints
        if (req.method === 'GET' && url.pathname === '/api/console-auth/manage') {
          sendJson(res, 200, { ok: true, manage: consoleAuth.getManageView(), rpId: requestRpId });
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/console-auth/password') {
          try {
            const body = ((await readJsonBody(req)) ?? {}) as { password?: string | null };
            consoleAuth.setPassword(body.password ? String(body.password) : null);
            if (body.password) {
              consoleAuth.issueSessionCookie(res, 'password', requestIsHttps);
            }
            audit.record({
              source: 'ui',
              category: 'control',
              action: body.password ? 'console_auth.set_password' : 'console_auth.clear_password',
              args: {},
              success: true,
              durationMs: 1,
            });
            sendJson(res, 200, { ok: true, manage: consoleAuth.getManageView() });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/console-auth/totp/setup') {
          const body = ((await readJsonBody(req)) ?? {}) as { label?: string };
          const setup = consoleAuth.setupTotp(body.label || requestRpId);
          sendJson(res, 200, { ok: true, ...setup });
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/console-auth/totp/verify') {
          try {
            const body = ((await readJsonBody(req)) ?? {}) as { setupId?: string; code?: string };
            consoleAuth.enableTotp(body.setupId ?? '', body.code ?? '');
            consoleAuth.issueSessionCookie(res, 'password+totp', requestIsHttps);
            audit.record({
              source: 'ui',
              category: 'control',
              action: 'console_auth.enable_totp',
              args: {},
              success: true,
              durationMs: 1,
            });
            sendJson(res, 200, { ok: true, manage: consoleAuth.getManageView() });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'DELETE' && url.pathname === '/api/console-auth/totp') {
          consoleAuth.disableTotp();
          sendJson(res, 200, { ok: true, manage: consoleAuth.getManageView() });
          return;
        }

        if (
          req.method === 'POST' &&
          url.pathname === '/api/console-auth/passkey/register/options'
        ) {
          const body = ((await readJsonBody(req)) ?? {}) as { name?: string };
          const options = consoleAuth.createPasskeyRegisterOptions(
            requestRpId,
            requestOrigin,
            body.name,
          );
          sendJson(res, 200, { ok: true, options });
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/console-auth/passkey/register/verify') {
          try {
            const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
            const record = consoleAuth.verifyPasskeyRegister(body, requestOrigin, requestRpId);
            consoleAuth.issueSessionCookie(res, 'passkey', requestIsHttps);
            audit.record({
              source: 'ui',
              category: 'control',
              action: 'console_auth.register_passkey',
              args: { name: record.name, alg: record.alg },
              success: true,
              durationMs: 1,
            });
            sendJson(res, 200, { ok: true, passkey: record, manage: consoleAuth.getManageView() });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'DELETE' && url.pathname.startsWith('/api/console-auth/passkey/')) {
          const id = decodeURIComponent(url.pathname.slice('/api/console-auth/passkey/'.length));
          const removed = consoleAuth.deletePasskey(id);
          if (!removed) {
            sendJson(res, 404, { ok: false, error: '未找到指定通行密钥' });
            return;
          }
          sendJson(res, 200, { ok: true, manage: consoleAuth.getManageView() });
          return;
        }

        if (req.method === 'PUT' && url.pathname === '/api/console-auth/policy') {
          try {
            const body = ((await readJsonBody(req)) ?? {}) as {
              enabled?: boolean;
              requireOnLocalhost?: boolean;
              requireMfa?: boolean;
              sessionTtlHours?: number;
            };
            consoleAuth.updatePolicy(body);
            if (body.enabled) {
              consoleAuth.issueSessionCookie(res, 'password', requestIsHttps);
            }
            sendJson(res, 200, { ok: true, manage: consoleAuth.getManageView() });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/console-auth/revoke-sessions') {
          consoleAuth.revokeAllSessions();
          consoleAuth.clearSessionCookie(res, requestIsHttps);
          sendJson(res, 200, { ok: true });
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/auth/generate-token') {
          const body = ((await readJsonBody(req)) ?? {}) as { save?: boolean };
          const token = `mcp_${randomBytes(20).toString('hex')}`;
          configStore.update({ http: { authToken: token } });
          if (body.save) {
            configStore.saveToFile();
          }
          await closeAllMcpSessions();
          artifactStore.revokeAll();
          authRateLimiter.clearAll();
          sendJson(res, 200, { ok: true, token, config: configStore.getSanitized() });
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/mcp/selftest') {
          try {
            const result = await runMcpSelfTest(cfg);
            sendJson(res, 200, result);
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        // Project Update Check & One-Click Update
        if (req.method === 'GET' && url.pathname === '/api/update/check') {
          try {
            const update = await checkProjectUpdate(cfg.git.binaryPath);
            sendJson(res, 200, { ok: true, update });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/update/apply') {
          const startedAt = Date.now();
          const body = ((await readJsonBody(req)) ?? {}) as {
            installDeps?: boolean;
            restartDaemon?: boolean;
          };
          try {
            const result = await applyProjectUpdate({
              gitBin: cfg.git.binaryPath,
              installDeps: body.installDeps !== false,
            });
            let willRestartDaemon = false;
            if (result.ok && body.restartDaemon) {
              const daemon = await getDaemonStatus();
              if (daemon.supported && daemon.installed) {
                willRestartDaemon = true;
              }
            }
            audit.record({
              source: 'ui',
              category: 'control',
              action: 'project.update',
              args: {
                previousCommit: result.previousCommit,
                currentCommit: result.currentCommit,
                willRestartDaemon,
              },
              success: result.ok,
              durationMs: Date.now() - startedAt,
              error: result.error,
            });
            sendJson(res, result.ok ? 200 : 400, {
              ...result,
              willRestartDaemon,
            });
            if (willRestartDaemon) {
              setTimeout(() => {
                void restartDaemon().catch(() => {});
              }, 600);
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            sendJson(res, 400, { ok: false, error: msg });
          }
          return;
        }

        // One-Click Start & One-Click Stop orchestrators
        if (req.method === 'POST' && url.pathname === '/api/quick/start') {
          const startedAt = Date.now();
          const body = ((await readJsonBody(req)) ?? {}) as {
            ensureToken?: boolean;
            startTunnel?: boolean;
            runSelfTest?: boolean;
          };
          const steps: Array<{ key: string; label: string; ok: boolean; detail: string }> = [];
          let generatedToken: string | null = null;
          try {
            let activeCfg = configStore.get();

            // Step 1: Ensure authToken is set
            if (body.ensureToken !== false && !activeCfg.http.authToken) {
              generatedToken = `mcp_${randomBytes(20).toString('hex')}`;
              activeCfg = configStore.update({ http: { authToken: generatedToken } });
              configStore.saveToFile();
              steps.push({
                key: 'token',
                label: '生成安全 Token',
                ok: true,
                detail: '已自动生成并保存鉴权密钥',
              });
            } else {
              steps.push({
                key: 'token',
                label: '鉴权密钥校验',
                ok: true,
                detail: activeCfg.http.authToken ? '已配置安全 Token' : '当前为免鉴权模式',
              });
            }

            // Step 2: Check daemon state
            const daemon = await getDaemonStatus();
            steps.push({
              key: 'daemon',
              label: 'HTTP / MCP 服务状态',
              ok: true,
              detail: daemon.running
                ? `${daemon.backend === 'pm2' ? 'PM2' : 'macOS launchd'} 守护运行中 (PID ${daemon.pid ?? '-'})`
                : !daemon.supported
                  ? `${process.platform === 'win32' ? 'Windows' : '当前平台'}本机 HTTP 服务在线 (${activeCfg.http.host}:${activeCfg.http.port})`
                  : `HTTP 服务在线 (${activeCfg.http.host}:${activeCfg.http.port})`,
            });

            // Step 3: Start Public HTTPS Tunnel (cloudflared / ngrok / tailscale)
            let tunnel = tunnelManager.getStatus();
            if (body.startTunnel !== false && activeCfg.tunnel.provider !== 'custom') {
              const targetMode =
                activeCfg.tunnel.provider === 'ngrok'
                  ? 'ngrok'
                  : activeCfg.tunnel.provider === 'tailscale'
                    ? 'tailscale'
                    : activeCfg.tunnel.cloudflareToken
                      ? 'token'
                      : 'quick';
              if (
                (targetMode === 'quick' || targetMode === 'token') &&
                !tunnel.cloudflaredInstalled
              ) {
                await tunnelManager.installCloudflared();
              }
              tunnel = await tunnelManager.startTunnel({
                localPort: activeCfg.http.port,
                localHost: activeCfg.http.host,
                mode: targetMode,
                cloudflareToken: activeCfg.tunnel.cloudflareToken,
                ngrokAuthToken: activeCfg.tunnel.ngrokAuthToken,
                ngrokDomain: activeCfg.tunnel.ngrokDomain,
                keepAliveOnRestart: activeCfg.tunnel.keepAliveOnRestart,
                publicHealthUrl: activeCfg.tunnel.customPublicUrl,
              });
              const tunnelOk = Boolean(
                tunnel.running && (tunnel.connected || activeCfg.tunnel.customPublicUrl),
              );
              steps.push({
                key: 'tunnel',
                label:
                  targetMode === 'ngrok'
                    ? 'ngrok 静态域名公网隧道'
                    : targetMode === 'tailscale'
                      ? 'Tailscale Funnel 固定公网隧道'
                      : 'Cloudflare 公网 HTTPS 隧道',
                ok: tunnelOk,
                detail:
                  !tunnel.running && tunnel.lastError
                    ? tunnel.lastError
                    : tunnel.publicUrl ||
                      activeCfg.tunnel.customPublicUrl ||
                      '隧道已启动，正在等待边缘节点注册',
              });
              if (!tunnel.running && tunnel.lastError) {
                throw new Error(tunnel.lastError);
              }
            }

            // Step 4: Protocol Self-test
            let selftest: Awaited<ReturnType<typeof runMcpSelfTest>> | null = null;
            if (body.runSelfTest !== false) {
              selftest = await runMcpSelfTest(configStore.get());
              steps.push({
                key: 'selftest',
                label: 'MCP 双协议自检',
                ok: selftest.streamableHttp.ok && selftest.sseEndpoint.ok,
                detail: `Streamable HTTP 与 SSE 均就绪 (${selftest.streamableHttp.toolCount} 个工具)`,
              });
            }

            const cloudGemini = buildCloudGeminiInfo(configStore.get(), tunnelManager);
            audit.record({
              source: 'ui',
              category: 'control',
              action: 'quick.start',
              args: {
                hasPublicHttps: cloudGemini.hasPublicHttps,
                generatedToken: Boolean(generatedToken),
              },
              success: true,
              durationMs: Date.now() - startedAt,
            });
            runtimeLogger.info(
              'quick',
              `一键启动完成 (${Date.now() - startedAt}ms): ${cloudGemini.streamableUrl}`,
            );
            sendJson(res, 200, {
              ok: true,
              generatedToken,
              daemon,
              tunnel,
              selftest,
              cloudGemini,
              steps,
              config: configStore.getSanitized(),
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            audit.record({
              source: 'ui',
              category: 'control',
              action: 'quick.start',
              args: {},
              success: false,
              durationMs: Date.now() - startedAt,
              error: msg,
            });
            runtimeLogger.error('quick', `一键启动失败: ${msg}`);
            sendJson(res, 400, {
              ok: false,
              error: msg,
              steps,
              generatedToken,
              config: configStore.getSanitized(),
            });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/quick/stop') {
          const startedAt = Date.now();
          const body = ((await readJsonBody(req)) ?? {}) as {
            stopTunnel?: boolean;
            killTerminals?: boolean;
            closeSessions?: boolean;
          };
          let killedTerminals = 0;
          if (body.killTerminals !== false) {
            for (const [runId, handle] of activeTerminalRuns.entries()) {
              if (handle.cancel('quick-stop')) {
                killedTerminals += 1;
              }
              activeTerminalRuns.delete(runId);
            }
          }

          let closedSessions = 0;
          if (body.closeSessions !== false) {
            for (const [sid, session] of sessions.entries()) {
              markSessionRevoked(sid);
              sessions.delete(sid);
              trafficMonitor.removeMcpSession(sid);
              await session.transport.close().catch(() => {});
              await session.closeServer().catch(() => {});
              closedSessions += 1;
            }
            for (const [sid, session] of sseSessions.entries()) {
              sseSessions.delete(sid);
              trafficMonitor.removeMcpSession(sid);
              await session.transport.close().catch(() => {});
              await session.closeServer().catch(() => {});
              closedSessions += 1;
            }
          }

          const tunnel =
            body.stopTunnel !== false ? await tunnelManager.stop() : tunnelManager.getStatus();
          const cloudGemini = buildCloudGeminiInfo(configStore.get(), tunnelManager);

          audit.record({
            source: 'ui',
            category: 'control',
            action: 'quick.stop',
            args: { killedTerminals, closedSessions, tunnelStopped: !tunnel.running },
            success: true,
            durationMs: Date.now() - startedAt,
          });
          runtimeLogger.info(
            'quick',
            `一键关闭完成: 隧道已停用, 中止终端 ${killedTerminals} 个, 断开外部会话 ${closedSessions} 个`,
          );

          sendJson(res, 200, {
            ok: true,
            killedTerminals,
            closedSessions,
            tunnel,
            cloudGemini,
          });
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/config') {
          sendJson(res, 200, {
            ok: true,
            config: configStore.getSanitized(),
          });
          return;
        }

        if (req.method === 'PUT' && url.pathname === '/api/config') {
          const patch = ((await readJsonBody(req)) ?? {}) as ConfigPatch;
          const startedAt = Date.now();
          try {
            configStore.update(patch);
            audit.record({
              source: 'ui',
              category: 'write',
              action: 'config.update',
              args: {
                ...patch,
                http: patch.http
                  ? { ...patch.http, authToken: patch.http.authToken ? '***' : '' }
                  : undefined,
              },
              success: true,
              durationMs: Date.now() - startedAt,
            });
            sendJson(res, 200, {
              ok: true,
              config: configStore.getSanitized(),
            });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            audit.record({
              source: 'ui',
              category: 'write',
              action: 'config.update',
              args: patch,
              success: false,
              durationMs: Date.now() - startedAt,
              error: message,
            });
            sendJson(res, 400, { ok: false, error: message });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/config/save') {
          const body = ((await readJsonBody(req)) ?? {}) as { path?: string };
          try {
            const savedPath = configStore.saveToFile(body.path);
            audit.record({
              source: 'ui',
              category: 'write',
              action: 'config.save',
              args: { savedPath },
              success: true,
              durationMs: 1,
            });
            sendJson(res, 200, { ok: true, savedPath });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            sendJson(res, 400, { ok: false, error: message });
          }
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/audit') {
          const limit = Number(url.searchParams.get('limit') ?? '100');
          const sourceParam = url.searchParams.get('source');
          const categoryParam = url.searchParams.get('category');
          const moduleParam = url.searchParams.get('module') ?? undefined;
          const statusParam = url.searchParams.get('status') ?? 'all';
          const filter = url.searchParams.get('filter') ?? undefined;
          const validCats = new Set(['read', 'write', 'delete', 'exec', 'control']);
          const category =
            categoryParam && validCats.has(categoryParam)
              ? (categoryParam as AuditCategory)
              : undefined;

          const entries = audit.list({
            limit: Number.isFinite(limit) ? limit : 100,
            source: sourceParam === 'mcp' || sourceParam === 'ui' ? sourceParam : undefined,
            category,
            module: moduleParam && moduleParam.trim() ? moduleParam.trim() : undefined,
            status: statusParam === 'success' || statusParam === 'error' ? statusParam : 'all',
            filter,
          });
          sendJson(res, 200, { ok: true, stats: audit.stats(), entries });
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/audit/cleanup') {
          const body = ((await readJsonBody(req)) ?? {}) as {
            olderThanDays?: number;
            category?: AuditCategory;
            status?: 'success' | 'error';
            keepLatest?: number;
          };
          const result = audit.cleanup(body);
          sendJson(res, 200, { ok: true, ...result, stats: audit.stats() });
          return;
        }

        if (req.method === 'DELETE' && url.pathname === '/api/audit') {
          const cleared = audit.clear();
          sendJson(res, 200, { ok: true, cleared, stats: audit.stats() });
          return;
        }

        // Active online sessions & real-time HTTP/MCP request monitor
        if (req.method === 'GET' && url.pathname === '/api/sessions') {
          const channel = url.searchParams.get('channel') ?? undefined;
          const q = url.searchParams.get('q') ?? undefined;
          const limit = Number(url.searchParams.get('limit') ?? '150');
          const snapshot = trafficMonitor.getSnapshot({
            channel: channel && channel.trim() ? channel.trim() : undefined,
            q: q && q.trim() ? q.trim() : undefined,
            limit: Number.isFinite(limit) ? limit : 150,
          });
          sendJson(res, 200, { ok: true, ...snapshot });
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/ip/lookup') {
          const targetIp = (url.searchParams.get('ip') || clientIp || '').trim();
          const info = lookupIpInfo(targetIp);
          sendJson(res, 200, { ok: true, info });
          return;
        }

        if (req.method === 'DELETE' && url.pathname === '/api/sessions/requests') {
          const cleared = trafficMonitor.clearRequests();
          sendJson(res, 200, { ok: true, cleared });
          return;
        }

        if (req.method === 'DELETE' && url.pathname.startsWith('/api/sessions/')) {
          const parts = url.pathname.slice('/api/sessions/'.length).split('/');
          const kind = parts[0];
          const targetId = decodeURIComponent(parts.slice(1).join('/'));
          if (kind === 'mcp-http') {
            markSessionRevoked(targetId);
            const existing = sessions.get(targetId);
            sessions.delete(targetId);
            trafficMonitor.removeMcpSession(targetId);
            if (existing) {
              await existing.transport.close().catch(() => {});
              await existing.closeServer().catch(() => {});
            }
            sendJson(res, 200, { ok: true, terminated: Boolean(existing) });
            return;
          }
          if (kind === 'mcp-sse') {
            const existing = sseSessions.get(targetId);
            sseSessions.delete(targetId);
            trafficMonitor.removeMcpSession(targetId);
            if (existing) {
              await existing.transport.close().catch(() => {});
              await existing.closeServer().catch(() => {});
            }
            sendJson(res, 200, { ok: true, terminated: Boolean(existing) });
            return;
          }
          if (kind === 'console') {
            const removed = trafficMonitor.removeConsoleUser(targetId);
            sendJson(res, 200, { ok: true, terminated: removed });
            return;
          }
          sendJson(res, 400, { ok: false, error: `Unknown session kind: ${kind}` });
          return;
        }

        // Live runtime logs SSE stream & reset
        if (req.method === 'GET' && url.pathname === '/api/logs/stream') {
          const limit = Number(url.searchParams.get('limit') ?? '200');
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          });
          res.flushHeaders?.();
          writeSseEvent(res, 'snapshot', {
            entries: runtimeLogger.list(Number.isFinite(limit) ? limit : 200),
          });
          const unsubscribe = runtimeLogger.subscribe((entry) => {
            writeSseEvent(res, 'log', entry);
          });
          const heartbeat = setInterval(() => {
            if (!res.writableEnded && !res.destroyed) {
              res.write(': keepalive\n\n');
            }
          }, 15000);
          req.on('close', () => {
            clearInterval(heartbeat);
            unsubscribe();
          });
          return;
        }

        if (req.method === 'DELETE' && url.pathname === '/api/logs/stream') {
          const cleared = runtimeLogger.clear();
          runtimeLogger.info('logs', `已清空运行日志缓冲区（共 ${cleared} 条）`);
          sendJson(res, 200, { ok: true, cleared });
          return;
        }

        // Real-time streaming terminal execution & kill
        if (req.method === 'POST' && url.pathname === '/api/terminal/stream') {
          const startedAt = Date.now();
          let body: {
            command?: string;
            cwd?: string;
            shell?: string;
            timeoutMs?: number;
            runId?: string;
          } = {};
          try {
            body = ((await readJsonBody(req)) ?? {}) as typeof body;
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
            return;
          }

          const command = typeof body.command === 'string' ? body.command.trim() : '';
          if (!command) {
            sendJson(res, 400, { ok: false, error: 'command 不能为空' });
            return;
          }

          let targetCwd = cfg.terminal.defaultCwd;
          try {
            assertCommandAllowed(command, cfg);
            targetCwd = await resolveAuthorizedPath(body.cwd || cfg.terminal.defaultCwd, cfg);
          } catch (err) {
            sendJson(res, 403, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
            return;
          }

          const effectiveTimeout = Math.min(
            Math.max(
              Number(body.timeoutMs ?? cfg.terminal.timeoutMs) || cfg.terminal.timeoutMs,
              100,
            ),
            300_000,
          );

          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          });
          res.flushHeaders?.();

          const handle = startShellCommandStream(command, {
            cwd: targetCwd,
            shellPath: body.shell?.trim() || undefined,
            timeoutMs: effectiveTimeout,
            maxOutputBytes: cfg.terminal.maxOutputBytes,
            runId:
              typeof body.runId === 'string' && body.runId.trim() ? body.runId.trim() : undefined,
            onChunk: (stream, text) => {
              writeSseEvent(res, 'chunk', { runId: handle.runId, stream, text });
            },
          });

          activeTerminalRuns.set(handle.runId, handle);
          runtimeLogger.info(
            'terminal',
            `[${handle.runId.slice(0, 8)}] 执行: ${command} (cwd=${targetCwd})`,
          );
          writeSseEvent(res, 'start', {
            runId: handle.runId,
            command,
            cwd: targetCwd,
            startedAt: new Date(startedAt).toISOString(),
          });

          let clientClosed = false;
          const heartbeat = setInterval(() => {
            if (!res.writableEnded && !res.destroyed) {
              res.write(': keepalive\n\n');
            }
          }, 15000);

          req.on('close', () => {
            clientClosed = true;
            clearInterval(heartbeat);
            if (activeTerminalRuns.has(handle.runId)) {
              handle.cancel('client-disconnect');
            }
          });

          try {
            const result = await handle.promise;
            audit.record({
              source: 'ui',
              category: 'exec',
              action: 'terminal_exec',
              args: { command, cwd: targetCwd },
              success: result.exitCode === 0 && !result.timedOut,
              durationMs: result.durationMs,
              error: result.exitCode !== 0 ? `exit=${result.exitCode}` : undefined,
            });
            runtimeLogger.info(
              'terminal',
              `[${handle.runId.slice(0, 8)}] 结束 code=${result.exitCode ?? 'null'} duration=${result.durationMs}ms${result.timedOut ? ' timedOut=true' : ''}`,
            );
            if (!clientClosed) {
              writeSseEvent(res, 'end', {
                runId: handle.runId,
                command,
                cwd: targetCwd,
                ...result,
              });
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            audit.record({
              source: 'ui',
              category: 'exec',
              action: 'terminal_exec',
              args: { command, cwd: targetCwd },
              success: false,
              durationMs: Date.now() - startedAt,
              error: msg,
            });
            runtimeLogger.error('terminal', `[${handle.runId.slice(0, 8)}] 失败: ${msg}`);
            if (!clientClosed) {
              writeSseEvent(res, 'error', { runId: handle.runId, error: msg });
            }
          } finally {
            clearInterval(heartbeat);
            activeTerminalRuns.delete(handle.runId);
            if (!res.writableEnded) {
              res.end();
            }
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/terminal/kill') {
          const body = ((await readJsonBody(req)) ?? {}) as { runId?: string };
          const runId = typeof body.runId === 'string' ? body.runId.trim() : '';
          const handle = runId ? activeTerminalRuns.get(runId) : undefined;
          const killed = handle ? handle.cancel('user-kill') : false;
          if (killed) {
            runtimeLogger.warn('terminal', `[${runId.slice(0, 8)}] 收到用户中止信号`);
          }
          sendJson(res, 200, { ok: true, killed, runId });
          return;
        }

        // Antigravity official models & quota snapshot + fast conversations + real-time SSE streaming
        if (req.method === 'GET' && url.pathname === '/api/antigravity/official') {
          try {
            const refresh = url.searchParams.get('refresh') === '1';
            const cachedOnly = url.searchParams.get('cached') === '1';
            const snapshot = await getOfficialAntigravitySnapshot(configStore, refresh, cachedOnly);
            sendJson(res, 200, { ok: true, ...snapshot });
          } catch (err) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/antigravity/conversations') {
          try {
            const limit = Math.min(Math.max(1, Number(url.searchParams.get('limit')) || 50), 100);
            const conversations = await listAntigravityConversations(limit, 512_000);
            sendJson(res, 200, { ok: true, conversations });
          } catch (err) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (
          (req.method === 'PATCH' || req.method === 'POST') &&
          url.pathname.startsWith('/api/antigravity/conversations/')
        ) {
          try {
            const rawTail = url.pathname.slice('/api/antigravity/conversations/'.length);
            const convId = decodeURIComponent(rawTail.replace(/\/rename$/, ''));
            const body = ((await readJsonBody(req)) ?? {}) as { title?: string };
            const title = typeof body.title === 'string' ? body.title : '';
            const result = renameAntigravityConversation(convId, title);
            sendJson(res, 200, { ok: true, ...result });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'GET' && url.pathname.startsWith('/api/antigravity/conversations/')) {
          try {
            const convId = decodeURIComponent(
              url.pathname.slice('/api/antigravity/conversations/'.length),
            );
            if (!convId) {
              sendJson(res, 400, { ok: false, error: 'conversationId 不能为空' });
              return;
            }
            const data = await getAntigravityConversationMessages(convId);
            if (!data) {
              sendJson(res, 404, { ok: false, error: '未找到该历史会话数据' });
              return;
            }
            sendJson(res, 200, { ok: true, ...data });
          } catch (err) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/antigravity/cancel') {
          try {
            const body = ((await readJsonBody(req)) ?? {}) as { taskId?: string };
            const taskId = typeof body.taskId === 'string' ? body.taskId.trim() : '';
            if (!taskId) {
              sendJson(res, 400, { ok: false, error: 'taskId 不能为空' });
              return;
            }
            const result = cancelAntigravityTaskById(taskId);
            sendJson(res, 200, { ok: true, ...result });
          } catch (err) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/antigravity/stream') {
          let body: {
            prompt?: string;
            workspace?: string;
            addDirs?: string[];
            model?: string;
            effort?: string;
            mode?: string;
            continueLatest?: boolean;
            conversationId?: string;
            autoApprove?: boolean;
            sandbox?: boolean;
            timeoutSec?: number;
          } = {};
          try {
            body = ((await readJsonBody(req)) ?? {}) as typeof body;
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
            return;
          }

          const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
          if (!prompt) {
            sendJson(res, 400, { ok: false, error: 'prompt 不能为空' });
            return;
          }

          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          });

          let clientClosed = false;
          const heartbeat = setInterval(() => {
            if (!res.writableEnded && !res.destroyed) {
              res.write(': keepalive\n\n');
            }
          }, 15000);

          let activeTaskId = '';
          req.on('close', () => {
            clientClosed = true;
            clearInterval(heartbeat);
            if (activeTaskId) {
              cancelAntigravityTaskById(activeTaskId);
            }
          });

          try {
            const { task, handle } = await startAntigravityTaskStream(
              configStore,
              {
                prompt,
                triggerSource: 'web',
                workspace: body.workspace,
                addDirs: Array.isArray(body.addDirs) ? body.addDirs : [],
                model: body.model,
                effort: body.effort,
                mode: body.mode,
                continueLatest: Boolean(body.continueLatest),
                conversationId: body.conversationId,
                autoApprove: body.autoApprove,
                sandbox: body.sandbox,
                timeoutSec: body.timeoutSec,
              },
              {
                onStart: (payload) => {
                  activeTaskId = payload.taskId;
                  if (!clientClosed && !res.writableEnded) {
                    writeSseEvent(res, 'start', payload);
                  }
                },
                onInit: (payload) => {
                  if (!clientClosed && !res.writableEnded) {
                    writeSseEvent(res, 'init', payload);
                  }
                },
                onDelta: (payload) => {
                  if (!clientClosed && !res.writableEnded) {
                    writeSseEvent(res, 'delta', payload);
                  }
                },
                onStderr: (payload) => {
                  if (!clientClosed && !res.writableEnded) {
                    writeSseEvent(res, 'stderr', payload);
                  }
                },
              },
            );

            await handle.promise;
            activeTaskId = '';
            clearInterval(heartbeat);
            if (!clientClosed && !res.writableEnded) {
              writeSseEvent(res, 'done', {
                taskId: task.id,
                status: task.status,
                conversationId: task.conversationId ?? null,
                model: task.model,
                response: task.stdout,
                thinking: task.thinking,
                stderr: task.stderr,
                error: task.error ?? null,
                exitCode: task.exitCode,
                durationMs: task.durationMs,
                ttftMs: task.ttftMs,
                tokensPerSec: task.tokensPerSec,
                usageSource: task.usageSource,
                usage: {
                  inputTokens: task.inputTokens,
                  outputTokens: task.outputTokens,
                  thinkingTokens: task.thinkingTokens,
                  cacheReadTokens: task.cacheReadTokens,
                  totalTokens: task.totalTokens,
                },
                steps: task.steps,
              });
              res.end();
            }
          } catch (err) {
            activeTaskId = '';
            clearInterval(heartbeat);
            if (!clientClosed && !res.writableEnded) {
              writeSseEvent(res, 'error', {
                message: err instanceof Error ? err.message : String(err),
              });
              res.end();
            }
          }
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/export-client-config') {
          const entryScript = path.resolve(__dirname, 'index.js');
          const rootArgs = cfg.allowedRoots.flatMap((r) => ['--allow-root', r]);
          const nodeExe = process.execPath;
          const cmdArgs = [
            entryScript,
            '--transport',
            'stdio',
            '--mode',
            cfg.accessMode,
            ...(cfg.accessMode === 'restricted' ? rootArgs : []),
          ];
          const stdioCommand = [nodeExe, ...cmdArgs]
            .map((part) => (/\s/.test(part) ? `"${part}"` : part))
            .join(' ');
          const stdioConfig = {
            mcpServers: {
              'geminidesk-mcp': {
                command: nodeExe,
                args: cmdArgs,
              },
            },
          };

          const cloudGemini = buildCloudGeminiInfo(cfg, tunnelManager);
          const httpConfig = {
            mcpServers: {
              'geminidesk-mcp': {
                url: cloudGemini.streamableUrl,
                ...(cfg.http.authToken
                  ? { headers: { Authorization: `Bearer ${cfg.http.authToken}` } }
                  : {}),
              },
            },
          };

          sendJson(res, 200, {
            ok: true,
            stdioCommand,
            stdioConfig,
            httpConfig,
            cloudGemini,
          });
          return;
        }

        // Extensions & Local MCP Management Hub (/api/extensions/*)
        if (req.method === 'GET' && url.pathname === '/api/extensions/overview') {
          try {
            const currentCfg = configStore.get();
            const localScan = scanLocalMcpServers(currentCfg.extensions.upstreamServers);
            const upstreamStatuses = upstreamMcpManager.getStatuses(
              currentCfg.extensions.upstreamServers,
            );
            const skills = scanLocalSkills(currentCfg.extensions.skillsDirs);
            sendJson(res, 200, {
              ok: true,
              enabled: currentCfg.extensions.enabled,
              skillsDirs: currentCfg.extensions.skillsDirs,
              localClients: localScan.clients,
              localServers: localScan.servers,
              upstreamServers: upstreamStatuses,
              skills,
            });
          } catch (err) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/extensions/local/link') {
          try {
            const body = ((await readJsonBody(req)) ?? {}) as {
              clientId?: LocalClientId;
              serverId?: string;
              enabled?: boolean;
              toolPrefix?: string;
            };
            if (!body.clientId || !body.serverId) {
              sendJson(res, 400, { ok: false, error: 'clientId 和 serverId 为必填项' });
              return;
            }
            const rawEntry = resolveLocalMcpEntryRaw(body.clientId, body.serverId);
            const currentCfg = configStore.get();
            const existingList = [...currentCfg.extensions.upstreamServers];
            const matchIdx = existingList.findIndex(
              (u) =>
                u.id === body.serverId ||
                (rawEntry?.url && u.url && u.url === rawEntry.url) ||
                (rawEntry?.command &&
                  u.command &&
                  u.command === rawEntry.command &&
                  u.id.includes(body.serverId!)),
            );

            const targetEnabled = body.enabled !== false;
            let targetServerId = body.serverId;

            if (targetEnabled) {
              if (!rawEntry) {
                sendJson(res, 404, {
                  ok: false,
                  error: `未在本机 ${body.clientId} 配置中找到 MCP「${body.serverId}」`,
                });
                return;
              }
              const cleanPrefix = (body.toolPrefix || rawEntry.serverId)
                .replace(/[^a-zA-Z0-9_]/g, '_')
                .toLowerCase();
              const nextServer: UpstreamMcpServerConfig = {
                id: matchIdx >= 0 ? existingList[matchIdx].id : rawEntry.serverId,
                name: matchIdx >= 0 ? existingList[matchIdx].name : rawEntry.serverId,
                enabled: true,
                transport: rawEntry.transport,
                ...(rawEntry.url ? { url: rawEntry.url } : {}),
                ...(rawEntry.command ? { command: rawEntry.command } : {}),
                ...(rawEntry.args ? { args: rawEntry.args } : {}),
                headers: rawEntry.headers || {},
                env: rawEntry.env || {},
                toolPrefix: matchIdx >= 0 ? existingList[matchIdx].toolPrefix : cleanPrefix,
                timeoutMs: matchIdx >= 0 ? existingList[matchIdx].timeoutMs : 30000,
                sourceClient: rawEntry.clientId,
              };
              targetServerId = nextServer.id;
              if (matchIdx >= 0) {
                existingList[matchIdx] = nextServer;
              } else {
                existingList.push(nextServer);
              }
            } else if (matchIdx >= 0) {
              targetServerId = existingList[matchIdx].id;
              existingList[matchIdx] = {
                ...existingList[matchIdx],
                enabled: false,
              };
            }

            configStore.update({
              extensions: {
                enabled: true,
                upstreamServers: existingList,
              },
            });
            configStore.saveToFile();

            const updatedCfg = configStore.get();
            const targetCfg = updatedCfg.extensions.upstreamServers.find(
              (s) => s.id === targetServerId,
            );
            let syncStatus = null;
            if (targetCfg) {
              await upstreamMcpManager.syncServer(targetCfg);
              syncStatus = upstreamMcpManager.getStatuses([targetCfg])[0] ?? null;
            }
            refreshUiBundle();

            sendJson(res, 200, {
              ok: true,
              linked: targetEnabled,
              serverId: targetServerId,
              syncStatus,
              config: configStore.getSanitized(),
            });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/extensions/local/upsert') {
          try {
            const body = ((await readJsonBody(req)) ?? {}) as {
              clientId?: LocalClientId;
              serverId?: string;
              transport?: 'http' | 'stdio';
              url?: string;
              command?: string;
              args?: string[];
              headers?: Record<string, string>;
              env?: Record<string, string>;
              preserveSecrets?: boolean;
            };
            if (!body.clientId || !body.serverId?.trim()) {
              sendJson(res, 400, { ok: false, error: 'clientId 和 serverId 不能为空' });
              return;
            }
            const result = upsertLocalClientMcpServer({
              clientId: body.clientId,
              serverId: body.serverId.trim(),
              transport: body.transport === 'stdio' ? 'stdio' : 'http',
              url: body.url,
              command: body.command,
              args: body.args,
              headers: body.headers,
              env: body.env,
              preserveSecrets: body.preserveSecrets !== false,
            });
            sendJson(res, 200, { ok: true, ...result });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'DELETE' && url.pathname.startsWith('/api/extensions/local/')) {
          try {
            const rest = url.pathname.slice('/api/extensions/local/'.length);
            const parts = rest.split('/').map((s) => decodeURIComponent(s));
            if (parts.length < 2 || !parts[0] || !parts[1]) {
              sendJson(res, 400, { ok: false, error: '无效的本地 MCP 路径参数' });
              return;
            }
            const clientId = parts[0] as LocalClientId;
            const serverId = parts.slice(1).join('/');
            const result = deleteLocalClientMcpServer(clientId, serverId);
            sendJson(res, 200, { ok: true, ...result });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/extensions/upstream/upsert') {
          try {
            const body = ((await readJsonBody(req)) ?? {}) as Partial<UpstreamMcpServerConfig> & {
              preserveSecrets?: boolean;
            };
            const id = body.id?.trim();
            if (!id) {
              sendJson(res, 400, { ok: false, error: '服务 ID 不能为空' });
              return;
            }
            const transport = body.transport === 'stdio' ? 'stdio' : 'http';
            if (transport === 'http' && !body.url?.trim()) {
              sendJson(res, 400, { ok: false, error: 'HTTP 模式必须填写 URL' });
              return;
            }
            if (transport === 'stdio' && !body.command?.trim()) {
              sendJson(res, 400, { ok: false, error: 'Stdio 模式必须填写启动命令' });
              return;
            }

            const currentCfg = configStore.get();
            const existingList = [...currentCfg.extensions.upstreamServers];
            const idx = existingList.findIndex((s) => s.id === id);
            const prev = idx >= 0 ? existingList[idx] : undefined;

            const nextHeaders =
              body.headers && Object.keys(body.headers).length > 0
                ? body.headers
                : body.preserveSecrets !== false && prev?.headers
                  ? prev.headers
                  : undefined;
            const nextEnv =
              body.env && Object.keys(body.env).length > 0
                ? body.env
                : body.preserveSecrets !== false && prev?.env
                  ? prev.env
                  : undefined;

            const nextServer: UpstreamMcpServerConfig = {
              id,
              name: body.name?.trim() || prev?.name || id,
              enabled: body.enabled ?? prev?.enabled ?? true,
              transport,
              ...(transport === 'http' ? { url: body.url!.trim() } : {}),
              ...(transport === 'stdio'
                ? {
                    command: body.command!.trim(),
                    args: Array.isArray(body.args) ? body.args.map(String) : [],
                  }
                : {}),
              headers: nextHeaders || {},
              env: nextEnv || {},
              toolPrefix: (body.toolPrefix?.trim() || prev?.toolPrefix || id)
                .replace(/[^a-zA-Z0-9_]/g, '_')
                .toLowerCase(),
              timeoutMs:
                typeof body.timeoutMs === 'number' && Number.isFinite(body.timeoutMs)
                  ? body.timeoutMs
                  : (prev?.timeoutMs ?? 30000),
              ...(body.sourceClient || prev?.sourceClient
                ? { sourceClient: body.sourceClient || prev?.sourceClient }
                : {}),
            };

            if (idx >= 0) {
              existingList[idx] = nextServer;
            } else {
              existingList.push(nextServer);
            }

            configStore.update({
              extensions: {
                enabled: true,
                upstreamServers: existingList,
              },
            });
            configStore.saveToFile();

            await upstreamMcpManager.syncServer(nextServer);
            const syncStatus = upstreamMcpManager.getStatuses([nextServer])[0] ?? null;
            refreshUiBundle();

            sendJson(res, 200, {
              ok: true,
              serverId: id,
              syncStatus,
              config: configStore.getSanitized(),
            });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'DELETE' && url.pathname.startsWith('/api/extensions/upstream/')) {
          try {
            const id = decodeURIComponent(
              url.pathname.slice('/api/extensions/upstream/'.length),
            ).trim();
            if (!id) {
              sendJson(res, 400, { ok: false, error: '无效的上游服务 ID' });
              return;
            }
            const currentCfg = configStore.get();
            const nextList = currentCfg.extensions.upstreamServers.filter((s) => s.id !== id);
            await upstreamMcpManager.disconnectServer(id);
            configStore.update({
              extensions: {
                upstreamServers: nextList,
              },
            });
            configStore.saveToFile();
            refreshUiBundle();
            sendJson(res, 200, {
              ok: true,
              deleted: id,
              config: configStore.getSanitized(),
            });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/extensions/sync') {
          try {
            const body = ((await readJsonBody(req)) ?? {}) as { serverId?: string };
            const currentCfg = configStore.get();
            if (body.serverId) {
              const target = currentCfg.extensions.upstreamServers.find(
                (s) => s.id === body.serverId,
              );
              if (!target) {
                sendJson(res, 404, { ok: false, error: `未找到上游 MCP「${body.serverId}」` });
                return;
              }
              await upstreamMcpManager.syncServer(target);
              const status = upstreamMcpManager.getStatuses([target])[0];
              refreshUiBundle();
              sendJson(res, 200, { ok: true, statuses: status ? [status] : [] });
              return;
            }
            await upstreamMcpManager.syncAll(currentCfg.extensions.upstreamServers);
            const statuses = upstreamMcpManager.getStatuses(currentCfg.extensions.upstreamServers);
            refreshUiBundle();
            sendJson(res, 200, { ok: true, statuses });
          } catch (err) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/extensions/skills/read') {
          try {
            const name = url.searchParams.get('name')?.trim() || '';
            const file = url.searchParams.get('file')?.trim() || 'SKILL.md';
            if (!name) {
              sendJson(res, 400, { ok: false, error: '缺少技能名称参数 name' });
              return;
            }
            const currentCfg = configStore.get();
            const data = readLocalSkill(currentCfg.extensions.skillsDirs, name, file);
            sendJson(res, 200, { ok: true, ...data });
          } catch (err) {
            sendJson(res, 404, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          return;
        }

        sendJson(res, 404, { ok: false, error: `Unknown API route: ${url.pathname}` });
        return;
      }

      // Legacy SSE MCP Endpoints (/sse + /messages)
      if (url.pathname === '/sse' && req.method === 'GET') {
        if (!verifyAuthOrReject(req, res, url, cfg, false)) {
          return;
        }
        const tokenParam = cfg.http.allowQueryToken ? url.searchParams.get('token') : null;
        const messagesEndpoint = tokenParam
          ? `/messages?token=${encodeURIComponent(tokenParam)}`
          : '/messages';

        const { server } = createMcpServerBundle(configStore, audit);
        const sseTransport = new SSEServerTransport(messagesEndpoint, res);
        let sseClosed = false;
        const cleanupSse = () => {
          if (sseClosed) return;
          sseClosed = true;
          sseSessions.delete(sseTransport.sessionId);
          trafficMonitor.removeMcpSession(sseTransport.sessionId);
          sseTransport.onclose = undefined;
          server.close().catch(() => {});
        };
        sseSessions.set(sseTransport.sessionId, {
          transport: sseTransport,
          closeServer: () => server.close(),
        });
        reqSessionId = sseTransport.sessionId;
        trafficMonitor.registerMcpSession({
          id: sseTransport.sessionId,
          kind: 'mcp-sse',
          req,
          url,
          clientIp,
          isLoopback,
          lastMcpAction: 'sse:connect',
        });

        sseTransport.onclose = cleanupSse;
        res.on('close', cleanupSse);

        await server.connect(sseTransport);
        return;
      }

      if (url.pathname === '/messages' && req.method === 'POST') {
        if (!verifyAuthOrReject(req, res, url, cfg, true)) {
          return;
        }
        const sessionId = url.searchParams.get('sessionId');
        if (!sessionId) {
          sendJsonRpcError(res, 400, -32000, 'Missing sessionId query parameter.');
          return;
        }
        const existing = sseSessions.get(sessionId);
        if (!existing) {
          sendJsonRpcError(res, 404, -32001, 'SSE session not found');
          return;
        }
        const parsedBody = await readJsonBody(req);
        const mcpMeta = extractMcpActionFromBody(parsedBody);
        reqMcpMethod = mcpMeta.mcpMethod;
        reqSessionId = sessionId;
        trafficMonitor.touchMcpSession(sessionId, req, url, mcpMeta);
        await existing.transport.handlePostMessage(req, res, parsedBody);
        return;
      }

      // Streamable HTTP MCP Endpoint
      if (url.pathname !== cfg.http.path) {
        sendJsonRpcError(res, 404, -32000, `Not Found: ${url.pathname}`);
        return;
      }

      if (!verifyAuthOrReject(req, res, url, cfg, true)) {
        return;
      }

      if (req.method === 'HEAD') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end();
        return;
      }

      if (cfg.http.stateless) {
        if (req.method !== 'POST') {
          sendJsonRpcError(res, 405, -32000, 'Method not allowed in stateless mode.');
          return;
        }
        const body = await readJsonBody(req);
        const mcpMeta = extractMcpActionFromBody(body);
        reqMcpMethod = mcpMeta.mcpMethod;
        const { server } = createMcpServerBundle(configStore, audit);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
        });
        res.on('close', () => {
          transport.close().catch(() => {});
          server.close().catch(() => {});
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, body);
        return;
      }

      const sessionIdHeader = req.headers['mcp-session-id'];
      const sessionId = Array.isArray(sessionIdHeader) ? sessionIdHeader[0] : sessionIdHeader;

      if (req.method === 'POST') {
        const body = await readJsonBody(req);
        const mcpMeta = extractMcpActionFromBody(body);
        reqMcpMethod = mcpMeta.mcpMethod;

        if (sessionId) {
          if (revokedSessionIds.has(sessionId)) {
            sendJsonRpcError(res, 404, -32001, 'Session not found');
            return;
          }
          reqSessionId = sessionId;
          const existing = sessions.get(sessionId);
          if (existing) {
            trafficMonitor.touchMcpSession(sessionId, req, url, mcpMeta);
            await existing.transport.handleRequest(req, res, body);
            return;
          }
          trackRecoveredHttpSession({
            sessionId,
            req,
            url,
            clientIp,
            isLoopback,
            mcpMeta,
          });
          const { server } = createMcpServerBundle(configStore, audit);
          const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: undefined,
          });
          res.on('close', () => {
            transport.close().catch(() => {});
            server.close().catch(() => {});
          });
          res.setHeader('Mcp-Session-Id', sessionId);
          await server.connect(transport);
          await transport.handleRequest(req, res, body);
          return;
        }

        if (!isInitializeRequest(body)) {
          sendJsonRpcError(
            res,
            400,
            -32000,
            'Bad Request: Missing mcp-session-id header for non-initialize request.',
          );
          return;
        }

        const { server } = createMcpServerBundle(configStore, audit);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (newSessionId) => {
            reqSessionId = newSessionId;
            sessions.set(newSessionId, {
              transport,
              closeServer: () => server.close(),
            });
            trafficMonitor.registerMcpSession({
              id: newSessionId,
              kind: 'mcp-http',
              req,
              url,
              clientIp,
              isLoopback,
              clientName: mcpMeta.clientName,
              clientVersion: mcpMeta.clientVersion,
              lastMcpAction: mcpMeta.mcpMethod || 'initialize',
            });
          },
        });

        let transportClosed = false;
        transport.onclose = () => {
          if (transportClosed) return;
          transportClosed = true;
          const sid = transport.sessionId;
          if (sid) {
            sessions.delete(sid);
            trafficMonitor.removeMcpSession(sid);
          }
          transport.onclose = undefined;
          server.close().catch(() => {});
        };

        await server.connect(transport);
        await transport.handleRequest(req, res, body);
        return;
      }

      if (req.method === 'GET' || req.method === 'DELETE') {
        if (!sessionId) {
          sendJsonRpcError(res, 400, -32000, 'Bad Request: Missing mcp-session-id header.');
          return;
        }
        if (req.method === 'DELETE') {
          markSessionRevoked(sessionId);
          const existing = sessions.get(sessionId);
          sessions.delete(sessionId);
          trafficMonitor.removeMcpSession(sessionId);
          reqSessionId = sessionId;
          if (existing) {
            await existing.transport.handleRequest(req, res);
          } else {
            res.writeHead(200);
            res.end();
          }
          return;
        }
        if (revokedSessionIds.has(sessionId)) {
          sendJsonRpcError(res, 404, -32001, 'Session not found');
          return;
        }
        reqSessionId = sessionId;
        const existing = sessions.get(sessionId);
        if (existing) {
          trafficMonitor.touchMcpSession(sessionId, req, url, { mcpMethod: 'stream:get' });
          await existing.transport.handleRequest(req, res);
          return;
        }
        trackRecoveredHttpSession({
          sessionId,
          req,
          url,
          clientIp,
          isLoopback,
          mcpMeta: { mcpMethod: 'stream:get' },
        });
        const { server } = createMcpServerBundle(configStore, audit);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
        });
        res.on('close', () => {
          transport.close().catch(() => {});
          server.close().catch(() => {});
        });
        res.setHeader('Mcp-Session-Id', sessionId);
        await server.connect(transport);
        await transport.handleRequest(req, res);
        return;
      }

      sendJsonRpcError(res, 405, -32000, `Method ${req.method} not allowed.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      runtimeLogger.error('http', `HTTP 请求异常: ${message}`);
      if (message === 'Invalid JSON body') {
        sendJsonRpcError(res, 400, -32700, 'Parse error: Invalid JSON');
      } else if (message === 'Request body too large') {
        sendJsonRpcError(res, 413, -32000, 'Payload Too Large');
      } else {
        sendJsonRpcError(res, 500, -32603, 'Internal server error');
      }
    }
  });

  const initialHttpCfg = configStore.get();
  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(initialHttpCfg.http.port, initialHttpCfg.http.host, () => {
      httpServer.off('error', reject);
      resolve();
    });
  });

  const baseUrl = `http://${initialHttpCfg.http.host}:${initialHttpCfg.http.port}`;
  runtimeLogger.info(
    'http',
    `Streamable HTTP listening on ${baseUrl}${initialHttpCfg.http.path} | SSE at ${baseUrl}/sse (accessMode=${initialHttpCfg.accessMode}, stateless=${initialHttpCfg.http.stateless})`,
  );
  if (initialHttpCfg.ui.enabled) {
    runtimeLogger.info('ui', `Web Console available at ${baseUrl}/`);
  }

  // 启动时异步同步已关联的上游扩展 MCP 工具
  if (
    initialHttpCfg.extensions.enabled &&
    initialHttpCfg.extensions.upstreamServers.some((s) => s.enabled)
  ) {
    upstreamMcpManager
      .syncAll(initialHttpCfg.extensions.upstreamServers)
      .then(() => {
        refreshUiBundle();
        const statuses = upstreamMcpManager.getStatuses(
          configStore.get().extensions.upstreamServers,
        );
        const totalTools = statuses.reduce((acc, s) => acc + s.toolCount, 0);
        const okCount = statuses.filter((s) => s.connected).length;
        runtimeLogger.info(
          'extensions',
          `上游扩展 MCP 同步完成：${okCount}/${statuses.length} 个已连接，共聚合 ${totalTools} 个工具`,
        );
      })
      .catch((err) => {
        runtimeLogger.warn(
          'extensions',
          `启动同步上游扩展 MCP 失败: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  // 优先接管上次重启前保留在后台的常驻公网隧道（不更换地址，但若为僵尸连接会自动重建）
  const startupTunnelMode =
    initialHttpCfg.tunnel.provider === 'ngrok'
      ? 'ngrok'
      : initialHttpCfg.tunnel.provider === 'tailscale'
        ? 'tailscale'
        : initialHttpCfg.tunnel.cloudflareToken
          ? 'token'
          : 'quick';
  const startupTunnelOpts = {
    localPort: initialHttpCfg.http.port,
    localHost: initialHttpCfg.http.host,
    mode: startupTunnelMode as 'quick' | 'token' | 'ngrok' | 'tailscale',
    cloudflareToken: initialHttpCfg.tunnel.cloudflareToken,
    ngrokAuthToken: initialHttpCfg.tunnel.ngrokAuthToken,
    ngrokDomain: initialHttpCfg.tunnel.ngrokDomain,
    keepAliveOnRestart: initialHttpCfg.tunnel.keepAliveOnRestart,
    publicHealthUrl: initialHttpCfg.tunnel.customPublicUrl,
  };
  tunnelManager
    .restoreDetachedIfAlive(
      initialHttpCfg.http.port,
      initialHttpCfg.tunnel.provider !== 'custom' ? startupTunnelOpts : undefined,
    )
    .then((restored) => {
      if (restored?.running) {
        runtimeLogger.info(
          'tunnel',
          `已接管常驻公网隧道（地址保持不变）: ${restored.publicUrl || restored.mode}${initialHttpCfg.http.path}`,
        );
        return;
      }
      if (
        initialHttpCfg.tunnel.autoStartQuickTunnel &&
        initialHttpCfg.tunnel.provider !== 'custom'
      ) {
        return tunnelManager.startTunnel(startupTunnelOpts).then((t) => {
          if (t.publicUrl) {
            runtimeLogger.info(
              'tunnel',
              `公网 HTTPS 隧道就绪: ${t.publicUrl}${initialHttpCfg.http.path}`,
            );
          }
        });
      }
    })
    .catch((err) => {
      runtimeLogger.warn(
        'tunnel',
        `自动启动/接管隧道失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    });

  const shutdown = async () => {
    runtimeLogger.info('system', '收到退出信号，正在清理并关闭服务...');
    configStore.stopWatching();
    await upstreamMcpManager.closeAll().catch(() => {});
    for (const [runId, handle] of activeTerminalRuns.entries()) {
      handle.cancel('shutdown');
      activeTerminalRuns.delete(runId);
    }
    if (configStore.get().tunnel.keepAliveOnRestart && tunnelManager.getStatus().detached) {
      runtimeLogger.info('tunnel', '保留常驻公网隧道进程，重启后 MCP 地址保持不变');
      tunnelManager.detach();
    } else {
      await tunnelManager.stop().catch(() => {});
    }
    for (const [sid, session] of sessions.entries()) {
      await session.transport.close().catch(() => {});
      await session.closeServer().catch(() => {});
      sessions.delete(sid);
    }
    for (const [sid, session] of sseSessions.entries()) {
      await session.transport.close().catch(() => {});
      await session.closeServer().catch(() => {});
      sseSessions.delete(sid);
    }
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (await handleDaemonCli(argv)) {
    return;
  }
  if (handleConsoleAuthCli(argv)) {
    return;
  }

  const initialConfig = loadConfig(argv);
  const configStore = new ConfigStore(initialConfig);
  configStore.startWatching((cfg) => {
    runtimeLogger.info(
      'config',
      `Config reloaded from ${cfg.configFilePath} (accessMode=${cfg.accessMode})`,
    );
  });
  const audit = new AuditLogger(configStore);

  if (initialConfig.transport === 'http') {
    await startHttpServer(configStore, audit);
  } else {
    await startStdioServer(configStore, audit);
  }
}

main().catch((error) => {
  runtimeLogger.error(
    'system',
    `启动失败: ${error instanceof Error ? error.stack || error.message : String(error)}`,
  );
  process.exit(1);
});
