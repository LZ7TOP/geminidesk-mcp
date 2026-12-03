import type { SanitizedConfig } from '../../types';

export type SecurityTab = 'policy' | 'sessions' | 'requests';

export type SessionKind = 'mcp-http' | 'mcp-sse' | 'console';
export type RequestChannel = 'mcp' | 'sse' | 'api' | 'ui' | 'oauth' | 'health';

export interface IpGeoInfo {
  ip: string;
  country: string;
  countryCode: string;
  province: string;
  city: string;
  isp: string;
  regionRaw: string;
  summary: string;
  isLoopback: boolean;
  isPrivate: boolean;
}

export interface ActiveSessionRecord {
  id: string;
  kind: SessionKind;
  label: string;
  clientName?: string;
  clientVersion?: string;
  clientIp: string;
  ipLocation?: string;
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
  ipLocation?: string;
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

export const SESSION_KIND_LABELS: Record<SessionKind, string> = {
  'mcp-http': 'MCP HTTP',
  'mcp-sse': 'MCP SSE',
  console: '控制台用户',
};

export const CHANNEL_LABELS: Record<RequestChannel, string> = {
  mcp: 'MCP',
  sse: 'SSE',
  api: 'API',
  ui: 'Web UI',
  oauth: 'OAuth',
  health: 'Health',
};

export const AUTH_MODE_LABELS: Record<string, string> = {
  bearer: 'Bearer Token',
  'x-api-key': 'X-API-Key',
  'query-token': 'Query Token',
  'console-cookie': '登录 Cookie',
  loopback: '本机回环',
  none: '未携带',
};

export interface SecurityPageProps {
  config: SanitizedConfig | null;
  onConfigUpdated: (next: SanitizedConfig) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function formatFullDateTime(iso?: string, withMs = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return withMs ? `${base}.${pad(d.getMilliseconds(), 3)}` : base;
}

export function formatDurationSpan(startIso: string, nowIso?: string): string {
  const start = Date.parse(startIso);
  const now = nowIso ? Date.parse(nowIso) : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(now)) return '—';
  const sec = Math.max(0, Math.floor((now - start) / 1000));
  if (sec < 60) return `${sec} 秒`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分 ${sec % 60} 秒`;
  const hr = Math.floor(min / 60);
  return `${hr} 小时 ${min % 60} 分`;
}
