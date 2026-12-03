import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { lookupIpInfo, type IpGeoInfo } from './ipLookup.js';

export type SessionKind = 'mcp-http' | 'mcp-sse' | 'console';
export type RequestChannel = 'mcp' | 'sse' | 'api' | 'ui' | 'oauth' | 'health';

export interface ActiveSessionRecord {
  id: string;
  kind: SessionKind;
  label: string;
  clientName?: string;
  clientVersion?: string;
  clientIp: string;
  ipLocation: string;
  ipInfo?: IpGeoInfo;
  isLoopback: boolean;
  userAgent: string;
  origin: string;
  host: string;
  authMode: string;
  connectedAt: string;
  lastActiveAt: string;
  expiresAt?: string;
  requestCount: number;
  lastMethod: string;
  lastPath: string;
  lastMcpAction?: string;
}

export interface HttpRequestRecord {
  id: number;
  timestamp: string;
  method: string;
  path: string;
  query: string;
  channel: RequestChannel;
  clientIp: string;
  ipLocation: string;
  ipInfo?: IpGeoInfo;
  isLoopback: boolean;
  userAgent: string;
  origin: string;
  referer: string;
  host: string;
  sessionId: string | null;
  authMode: string;
  mcpMethod: string | null;
  statusCode: number;
  durationMs: number;
}

export interface TrafficSnapshot {
  serverTime: string;
  summary: {
    totalOnline: number;
    mcpHttpCount: number;
    mcpSseCount: number;
    consoleUserCount: number;
    totalRequests: number;
    errorRequests: number;
    avgDurationMs: number;
  };
  sessions: ActiveSessionRecord[];
  requests: HttpRequestRecord[];
}

const MAX_REQUEST_HISTORY = 300;
const CONSOLE_ACTIVE_TTL_MS = 5 * 60 * 1000;

export function maskQueryString(url: URL): string {
  if (!url.search) return '';
  const masked = new URLSearchParams();
  for (const [k, v] of url.searchParams.entries()) {
    const lower = k.toLowerCase();
    if (
      lower.includes('token') ||
      lower.includes('secret') ||
      lower.includes('password') ||
      lower.includes('key') ||
      lower.includes('code')
    ) {
      masked.set(k, v.length > 6 ? `${v.slice(0, 4)}***` : '***');
    } else {
      masked.set(k, v.length > 120 ? `${v.slice(0, 120)}…` : v);
    }
  }
  const s = masked.toString();
  return s ? `?${s}` : '';
}

export function detectRequestAuthMode(req: IncomingMessage, url: URL, isLoopback: boolean): string {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return 'bearer';
  }
  if (req.headers['x-api-key']) {
    return 'x-api-key';
  }
  if (url.searchParams.get('token')) {
    return 'query-token';
  }
  const cookie = req.headers.cookie;
  if (typeof cookie === 'string' && cookie.includes('gd_console_session=')) {
    return 'console-cookie';
  }
  return isLoopback ? 'loopback' : 'none';
}

export function classifyRequestChannel(pathname: string, mcpPath: string): RequestChannel {
  if (pathname === mcpPath) return 'mcp';
  if (pathname === '/sse' || pathname === '/messages') return 'sse';
  if (pathname === '/health') return 'health';
  if (
    pathname.startsWith('/.well-known/') ||
    pathname === '/authorize' ||
    pathname === '/token' ||
    pathname === '/register'
  ) {
    return 'oauth';
  }
  if (pathname.startsWith('/api/')) return 'api';
  return 'ui';
}

export function extractMcpActionFromBody(body: unknown): {
  mcpMethod: string | null;
  clientName?: string;
  clientVersion?: string;
} {
  if (!body || typeof body !== 'object') return { mcpMethod: null };
  const obj = body as {
    method?: unknown;
    params?: {
      name?: unknown;
      clientInfo?: { name?: unknown; version?: unknown };
    };
  };
  if (typeof obj.method !== 'string') return { mcpMethod: null };
  const method = obj.method;
  if (method === 'tools/call' && typeof obj.params?.name === 'string') {
    return { mcpMethod: `tools/call (${obj.params.name})` };
  }
  if (method === 'initialize') {
    const cName =
      typeof obj.params?.clientInfo?.name === 'string' ? obj.params.clientInfo.name : undefined;
    const cVer =
      typeof obj.params?.clientInfo?.version === 'string'
        ? obj.params.clientInfo.version
        : undefined;
    return { mcpMethod: 'initialize', clientName: cName, clientVersion: cVer };
  }
  return { mcpMethod: method };
}

function parseBrowserLabel(ua: string): string {
  const lower = ua.toLowerCase();
  let browser = '浏览器';
  if (lower.includes('edg/')) browser = 'Edge';
  else if (lower.includes('chrome/')) browser = 'Chrome';
  else if (lower.includes('firefox/')) browser = 'Firefox';
  else if (lower.includes('safari/')) browser = 'Safari';
  else if (lower.includes('curl/')) browser = 'curl';
  else if (lower.includes('node')) browser = 'Node.js';

  let os = '';
  if (lower.includes('mac os') || lower.includes('macintosh')) os = 'macOS';
  else if (lower.includes('windows')) os = 'Windows';
  else if (lower.includes('iphone') || lower.includes('ipad')) os = 'iOS';
  else if (lower.includes('android')) os = 'Android';
  else if (lower.includes('linux')) os = 'Linux';

  return os ? `${browser} · ${os}` : browser;
}

export class TrafficMonitor {
  private readonly mcpSessions = new Map<string, ActiveSessionRecord>();
  private readonly consoleUsers = new Map<string, ActiveSessionRecord>();
  private readonly requests: HttpRequestRecord[] = [];
  private nextReqId = 1;

  hasMcpSession(id: string): boolean {
    return this.mcpSessions.has(id);
  }

  registerMcpSession(params: {
    id: string;
    kind: 'mcp-http' | 'mcp-sse';
    req: IncomingMessage;
    url: URL;
    clientIp: string;
    isLoopback: boolean;
    clientName?: string;
    clientVersion?: string;
    lastMcpAction?: string;
  }): void {
    const now = new Date().toISOString();
    const ua = String(reqHeader(params.req, 'user-agent') || 'Unknown');
    const origin = String(reqHeader(params.req, 'origin') || '');
    const host = String(reqHeader(params.req, 'host') || '');
    const ipInfo = lookupIpInfo(params.clientIp);
    const label = params.clientName
      ? `${params.clientName}${params.clientVersion ? ` v${params.clientVersion}` : ''}`
      : params.kind === 'mcp-sse'
        ? 'MCP SSE 客户端'
        : 'MCP HTTP 客户端';

    this.mcpSessions.set(params.id, {
      id: params.id,
      kind: params.kind,
      label,
      clientName: params.clientName,
      clientVersion: params.clientVersion,
      clientIp: params.clientIp,
      ipLocation: ipInfo.summary,
      ipInfo,
      isLoopback: params.isLoopback,
      userAgent: ua,
      origin,
      host,
      authMode: detectRequestAuthMode(params.req, params.url, params.isLoopback),
      connectedAt: now,
      lastActiveAt: now,
      requestCount: 1,
      lastMethod: params.req.method || 'POST',
      lastPath: params.url.pathname,
      lastMcpAction: params.lastMcpAction,
    });
  }

  touchMcpSession(
    id: string,
    req: IncomingMessage,
    url: URL,
    meta?: { mcpMethod?: string | null; clientName?: string; clientVersion?: string },
  ): void {
    const existing = this.mcpSessions.get(id);
    if (!existing) return;
    existing.lastActiveAt = new Date().toISOString();
    existing.requestCount += 1;
    existing.lastMethod = req.method || existing.lastMethod;
    existing.lastPath = url.pathname;
    if (meta?.mcpMethod) existing.lastMcpAction = meta.mcpMethod;
    if (meta?.clientName) {
      existing.clientName = meta.clientName;
      existing.clientVersion = meta.clientVersion;
      existing.label = `${meta.clientName}${meta.clientVersion ? ` v${meta.clientVersion}` : ''}`;
    }
  }

  removeMcpSession(id: string): void {
    this.mcpSessions.delete(id);
  }

  touchConsoleUser(params: {
    req: IncomingMessage;
    url: URL;
    clientIp: string;
    isLoopback: boolean;
    authLabel?: string;
    expiresAtMs?: number;
  }): string {
    const ua = String(reqHeader(params.req, 'user-agent') || 'Unknown');
    const origin = String(reqHeader(params.req, 'origin') || '');
    const host = String(reqHeader(params.req, 'host') || '');
    const key = createHash('sha256')
      .update(`${params.clientIp}|${ua}|${params.authLabel || 'local'}`)
      .digest('hex')
      .slice(0, 12);
    const id = `web_${key}`;
    const now = new Date().toISOString();
    const existing = this.consoleUsers.get(id);
    const browserTag = parseBrowserLabel(ua);
    const label = params.authLabel
      ? `控制台 (${params.authLabel}) · ${browserTag}`
      : `控制台 · ${browserTag}`;

    if (existing) {
      existing.lastActiveAt = now;
      existing.requestCount += 1;
      existing.lastMethod = params.req.method || 'GET';
      existing.lastPath = params.url.pathname;
      if (params.expiresAtMs) existing.expiresAt = new Date(params.expiresAtMs).toISOString();
    } else {
      const ipInfo = lookupIpInfo(params.clientIp);
      this.consoleUsers.set(id, {
        id,
        kind: 'console',
        label,
        clientIp: params.clientIp,
        ipLocation: ipInfo.summary,
        ipInfo,
        isLoopback: params.isLoopback,
        userAgent: ua,
        origin,
        host,
        authMode:
          params.authLabel || detectRequestAuthMode(params.req, params.url, params.isLoopback),
        connectedAt: now,
        lastActiveAt: now,
        expiresAt: params.expiresAtMs ? new Date(params.expiresAtMs).toISOString() : undefined,
        requestCount: 1,
        lastMethod: params.req.method || 'GET',
        lastPath: params.url.pathname,
      });
    }
    this.pruneInactiveConsoleUsers();
    return id;
  }

  removeConsoleUser(id: string): boolean {
    return this.consoleUsers.delete(id);
  }

  private pruneInactiveConsoleUsers(): void {
    const cutoff = Date.now() - CONSOLE_ACTIVE_TTL_MS;
    for (const [id, rec] of this.consoleUsers.entries()) {
      const ts = Date.parse(rec.lastActiveAt);
      if (Number.isFinite(ts) && ts < cutoff) {
        this.consoleUsers.delete(id);
      }
    }
  }

  recordRequest(entry: Omit<HttpRequestRecord, 'id' | 'ipLocation' | 'ipInfo'>): void {
    const ipInfo = lookupIpInfo(entry.clientIp);
    this.requests.unshift({
      id: this.nextReqId++,
      ...entry,
      ipLocation: ipInfo.summary,
      ipInfo,
    });
    if (this.requests.length > MAX_REQUEST_HISTORY) {
      this.requests.length = MAX_REQUEST_HISTORY;
    }
  }

  clearRequests(): number {
    const n = this.requests.length;
    this.requests.length = 0;
    return n;
  }

  getSnapshot(options?: { channel?: string; q?: string; limit?: number }): TrafficSnapshot {
    this.pruneInactiveConsoleUsers();
    const allSessions = [...this.mcpSessions.values(), ...this.consoleUsers.values()].sort((a, b) =>
      b.lastActiveAt.localeCompare(a.lastActiveAt),
    );

    const mcpHttpCount = allSessions.filter((s) => s.kind === 'mcp-http').length;
    const mcpSseCount = allSessions.filter((s) => s.kind === 'mcp-sse').length;
    const consoleUserCount = allSessions.filter((s) => s.kind === 'console').length;

    let filteredReqs = this.requests;
    if (options?.channel) {
      filteredReqs = filteredReqs.filter((r) => r.channel === options.channel);
    }
    if (options?.q) {
      const needle = options.q.toLowerCase();
      filteredReqs = filteredReqs.filter(
        (r) =>
          r.path.toLowerCase().includes(needle) ||
          r.clientIp.toLowerCase().includes(needle) ||
          r.ipLocation.toLowerCase().includes(needle) ||
          r.userAgent.toLowerCase().includes(needle) ||
          (r.mcpMethod?.toLowerCase().includes(needle) ?? false) ||
          (r.sessionId?.toLowerCase().includes(needle) ?? false),
      );
    }
    const limit = Math.max(1, Math.min(options?.limit ?? 150, MAX_REQUEST_HISTORY));

    const errorRequests = this.requests.filter((r) => r.statusCode >= 400).length;
    const totalDur = this.requests.reduce((acc, r) => acc + r.durationMs, 0);
    const avgDurationMs =
      this.requests.length > 0 ? Math.round(totalDur / this.requests.length) : 0;

    return {
      serverTime: new Date().toISOString(),
      summary: {
        totalOnline: allSessions.length,
        mcpHttpCount,
        mcpSseCount,
        consoleUserCount,
        totalRequests: this.requests.length,
        errorRequests,
        avgDurationMs,
      },
      sessions: allSessions,
      requests: filteredReqs.slice(0, limit),
    };
  }
}

function reqHeader(req: IncomingMessage, name: string): string {
  const val = req.headers[name];
  if (Array.isArray(val)) return val.join(', ');
  return val ?? '';
}
