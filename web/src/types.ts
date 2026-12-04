export type AccessMode = 'full' | 'restricted';

export interface MysqlProfile {
  name: string;
  host: string;
  port: number;
  user: string;
  hasPassword: boolean;
  database?: string;
}

export interface AppPreset {
  id: string;
  name: string;
  category: string;
  description: string;
  command: string;
  cwd?: string;
}

export interface SanitizedConfig {
  configFilePath: string;
  transport: 'stdio' | 'http';
  accessMode: AccessMode;
  allowedRoots: string[];
  blockedPaths: string[];
  allowRuntimeConfigUpdate: boolean;
  filesystem: {
    read: boolean;
    write: boolean;
    delete: boolean;
    chmod: boolean;
    chown: boolean;
    maxReadBytes: number;
    maxWriteBytes: number;
  };
  terminal: {
    enabled: boolean;
    timeoutMs: number;
    maxOutputBytes: number;
    defaultCwd: string;
    blockedPatterns: string[];
    allowedCommands: string[];
  };
  services: {
    enabled: boolean;
    manage: boolean;
  };
  git: {
    enabled: boolean;
    binaryPath: string;
    defaultRepoPath: string;
  };
  mysql: {
    enabled: boolean;
    binaryPath: string;
    mysqldumpPath: string;
    defaultProfile: string;
    profiles: MysqlProfile[];
  };
  apps: {
    enabled: boolean;
    presets: AppPreset[];
  };
  antigravity?: {
    enabled: boolean;
    binaryPath: string;
    defaultWorkspace: string;
    defaultTimeoutSec: number;
    autoApprovePermissions: boolean;
    sandbox: boolean;
    activeModel?: string;
    dailyTokenLimit?: number;
    monthlyTokenLimit?: number;
    dailyTaskLimit?: number;
  };
  network?: {
    enabled: boolean;
  };
  clipboard?: {
    enabled: boolean;
  };
  browser?: {
    enabled: boolean;
    executablePath: string;
    headless: boolean;
    defaultViewportWidth: number;
    defaultViewportHeight: number;
    defaultTimeoutMs: number;
    cdpUrl: string;
  };
  extensions?: {
    enabled: boolean;
    skillsDirs: string[];
    upstreamServers: Array<{
      id: string;
      name: string;
      enabled: boolean;
      transport: 'http' | 'stdio';
      url?: string;
      command?: string;
      args?: string[];
      toolPrefix: string;
      sourceClient?: string;
      headerKeys: string[];
      envKeys: string[];
      hasSecretHeaders: boolean;
      hasSecretEnv: boolean;
    }>;
  };
  audit: {
    enabled: boolean;
    recordReads: boolean;
    maxEntries: number;
    persistToFile: boolean;
    logFilePath: string;
    retentionDays: number;
  };
  ui: {
    enabled: boolean;
    title: string;
    requireConfirm: boolean;
    localOnly?: boolean;
  };
  security?: {
    protectSensitiveFiles: boolean;
    allowMcpPolicyUpdate: boolean;
    allowMcpAuditCleanup: boolean;
    readOnlyRemote: boolean;
  };
  tunnel: {
    provider: 'cloudflared' | 'ngrok' | 'tailscale' | 'custom';
    customPublicUrl: string;
    hasCloudflareToken?: boolean;
    cloudflareToken?: string;
    hasNgrokAuthToken?: boolean;
    ngrokAuthToken?: string;
    ngrokDomain?: string;
    keepAliveOnRestart?: boolean;
    autoStartQuickTunnel: boolean;
  };
  http: {
    host: string;
    port: number;
    path: string;
    hasAuthToken?: boolean;
    authToken?: string;
    allowQueryToken: boolean;
    stateless: boolean;
    corsOrigins: string[];
    allowedIps?: string[];
  };
}

export interface DaemonStatus {
  supported: boolean;
  backend?: 'launchd' | 'pm2';
  label: string;
  installed: boolean;
  running: boolean;
  pid: number | null;
  plistPath: string;
  configPath: string;
  stdoutLog: string;
  stderrLog: string;
  detail?: string;
}

export interface TunnelStatus {
  provider?: 'cloudflared' | 'ngrok' | 'tailscale' | 'none';
  running: boolean;
  connected?: boolean;
  detached?: boolean;
  cloudflaredInstalled: boolean;
  cloudflaredPath: string | null;
  ngrokInstalled?: boolean;
  tailscaleInstalled?: boolean;
  mode: 'quick' | 'token' | 'ngrok' | 'tailscale' | 'none' | null;
  publicUrl: string | null;
  pid: number | null;
  startedAt: string | null;
  lastError: string | null;
  recentLogs: string[];
}

export interface CloudGeminiInfo {
  hasPublicHttps: boolean;
  publicBase: string;
  streamableUrl: string;
  streamableUrlWithToken: string;
  sseUrl: string;
  sseUrlWithToken: string;
  hasAuthToken: boolean;
  allowQueryToken: boolean;
}

export interface QuickStartStep {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface QuickStartResult {
  ok: boolean;
  generatedToken: string | null;
  daemon: DaemonStatus;
  tunnel: TunnelStatus;
  selftest: {
    ok: boolean;
    durationMs: number;
    streamableHttp: { ok: boolean; url: string; toolCount: number };
    sseEndpoint: { ok: boolean; status: number; url: string };
  } | null;
  cloudGemini: CloudGeminiInfo;
  steps: QuickStartStep[];
  config: SanitizedConfig;
}

export interface ToolParamDescriptor {
  name: string;
  type: string;
  required: boolean;
  description?: string;
  defaultValue?: unknown;
  enumValues?: string[];
}

export interface ToolDescriptor {
  name: string;
  title: string;
  description: string;
  category:
    | 'filesystem'
    | 'terminal'
    | 'services'
    | 'git'
    | 'mysql'
    | 'apps'
    | 'antigravity'
    | 'network'
    | 'clipboard'
    | 'docker'
    | 'browser'
    | 'system';
  auditCategory: 'read' | 'write' | 'delete' | 'exec' | 'control';
  params: ToolParamDescriptor[];
}

export interface RuntimeLogEntry {
  id: string;
  seq: number;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  tag: string;
  message: string;
  line: string;
}

export interface AuditEntry {
  id: number;
  timestamp: string;
  source: 'mcp' | 'ui';
  category: 'read' | 'write' | 'delete' | 'exec' | 'control';
  module?: string;
  action: string;
  argsSummary: string;
  argsDetail?: string;
  success: boolean;
  durationMs: number;
  error?: string;
}

export interface AuditStats {
  total: number;
  successCount: number;
  errorCount: number;
  avgDurationMs: number;
  byCategory: Record<'read' | 'write' | 'delete' | 'exec' | 'control', number>;
  bySource: Record<'mcp' | 'ui', number>;
  logFile: {
    path: string;
    exists: boolean;
    sizeBytes: number;
  };
}

export interface FsEntry {
  name: string;
  path: string;
  type: 'file' | 'directory' | 'symlink' | 'other';
  size: number;
  modeOctal: string;
  modeSymbolic: string;
  modifiedAt: string;
}

export interface DiskUsageResult {
  path: string;
  partition: {
    totalBytes: number;
    freeBytes: number;
    availableBytes: number;
    usedPercent: number;
  };
  directorySummary: {
    fileCount: number;
    dirCount: number;
    totalSizeBytes: number;
    truncated: boolean;
  };
}

export interface LaunchdServiceItem {
  pid: number | null;
  statusCode: number | null;
  label: string;
  running: boolean;
}

export interface PortListenerItem {
  command: string;
  pid: number;
  user: string;
  protocol: string;
  address: string;
  state: string;
}

export interface EnvInfo {
  platform: string;
  release: string;
  arch: string;
  hostname: string;
  user: {
    username: string;
    uid: number;
    gid: number;
    homedir: string;
    shell: string;
  };
  memory: { totalBytes: number; freeBytes: number };
  cpus: number;
  cpuModel: string;
  cpuUsagePercent?: number;
  loadAvg: number[];
  uptimeSeconds: number;
  process: {
    pid: number;
    nodeVersion: string;
    cwd: string;
  };
}

export type ViewKey =
  | 'overview'
  | 'files'
  | 'terminal'
  | 'antigravity'
  | 'ops'
  | 'extensions'
  | 'logs'
  | 'config'
  | 'security'
  | 'settings';
