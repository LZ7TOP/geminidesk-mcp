import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type AccessMode = 'restricted' | 'full';
export type TransportMode = 'stdio' | 'http';

export interface MysqlProfile {
  name: string;
  host: string;
  port: number;
  user: string;
  password: string;
  database?: string;
}

export interface SanitizedMysqlProfile {
  name: string;
  host: string;
  port: number;
  user: string;
  hasPassword: boolean;
  database?: string;
}

export interface AppShortcutPreset {
  id: string;
  name: string;
  category: string;
  description: string;
  command: string;
  cwd?: string;
}

export interface UpstreamMcpServerConfig {
  id: string;
  name: string;
  enabled: boolean;
  transport: 'http' | 'stdio';
  url?: string;
  command?: string;
  args?: string[];
  headers: Record<string, string>;
  env: Record<string, string>;
  toolPrefix: string;
  timeoutMs: number;
  sourceClient?: string;
}

export interface SanitizedUpstreamMcpServerConfig {
  id: string;
  name: string;
  enabled: boolean;
  transport: 'http' | 'stdio';
  url?: string;
  command?: string;
  args?: string[];
  headerKeys: string[];
  envKeys: string[];
  hasSecretHeaders: boolean;
  hasSecretEnv: boolean;
  toolPrefix: string;
  timeoutMs: number;
  sourceClient?: string;
}

const DEFAULT_SKILLS_DIRS = ['~/.agents/skills', '~/.claude/skills'];

function parseStringRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim();
    if (!key || v === undefined || v === null) continue;
    out[key] = String(v);
  }
  return out;
}

function parseUpstreamServers(raw: unknown): UpstreamMcpServerConfig[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list: UpstreamMcpServerConfig[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const transport: 'http' | 'stdio' = obj.transport === 'stdio' ? 'stdio' : 'http';
    const url = typeof obj.url === 'string' ? obj.url.trim() : undefined;
    const command = typeof obj.command === 'string' ? obj.command.trim() : undefined;
    if (transport === 'http' && !url) continue;
    if (transport === 'stdio' && !command) continue;
    const args = Array.isArray(obj.args) ? obj.args.map((a) => String(a)) : undefined;
    const rawPrefix =
      typeof obj.toolPrefix === 'string' && obj.toolPrefix.trim() ? obj.toolPrefix.trim() : id;
    const toolPrefix = rawPrefix.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase() || 'ext';
    list.push({
      id,
      name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : id,
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
      transport,
      ...(url ? { url } : {}),
      ...(command ? { command } : {}),
      ...(args ? { args } : {}),
      headers: parseStringRecord(obj.headers),
      env: parseStringRecord(obj.env),
      toolPrefix,
      timeoutMs:
        typeof obj.timeoutMs === 'number' && obj.timeoutMs >= 2000
          ? Math.min(180000, Math.round(obj.timeoutMs))
          : 30000,
      ...(typeof obj.sourceClient === 'string' && obj.sourceClient.trim()
        ? { sourceClient: obj.sourceClient.trim() }
        : {}),
    });
  }
  return list;
}

function mergeUpstreamServers(
  existing: UpstreamMcpServerConfig[],
  incoming: UpstreamMcpServerConfig[],
): UpstreamMcpServerConfig[] {
  const prevById = new Map(existing.map((s) => [s.id, s]));
  return incoming.map((item) => {
    const prev = prevById.get(item.id);
    const headers =
      Object.keys(item.headers || {}).length > 0 ? item.headers : prev ? { ...prev.headers } : {};
    const env = Object.keys(item.env || {}).length > 0 ? item.env : prev ? { ...prev.env } : {};
    return {
      ...item,
      headers,
      env,
      toolPrefix:
        (item.toolPrefix || item.id).replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase() || 'ext',
    };
  });
}

export interface McpConfig {
  transport: TransportMode;
  accessMode: AccessMode;
  allowedRoots: string[];
  blockedPaths: string[];
  allowRuntimeConfigUpdate: boolean;
  configFilePath: string;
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
    presets: AppShortcutPreset[];
  };
  antigravity: {
    enabled: boolean;
    binaryPath: string;
    defaultWorkspace: string;
    defaultTimeoutSec: number;
    autoApprovePermissions: boolean;
    sandbox: boolean;
    activeModel: string;
    dailyTokenLimit: number;
    monthlyTokenLimit: number;
    dailyTaskLimit: number;
  };
  network: {
    enabled: boolean;
  };
  clipboard: {
    enabled: boolean;
  };
  browser: {
    enabled: boolean;
    executablePath: string;
    headless: boolean;
    defaultViewportWidth: number;
    defaultViewportHeight: number;
    defaultTimeoutMs: number;
    cdpUrl: string;
  };
  extensions: {
    enabled: boolean;
    skillsDirs: string[];
    upstreamServers: UpstreamMcpServerConfig[];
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
    localOnly: boolean;
  };
  security: {
    protectSensitiveFiles: boolean;
    allowMcpPolicyUpdate: boolean;
    allowMcpAuditCleanup: boolean;
    readOnlyRemote: boolean;
  };
  tunnel: {
    provider: 'cloudflared' | 'ngrok' | 'tailscale' | 'custom';
    customPublicUrl: string;
    cloudflareToken?: string;
    ngrokAuthToken?: string;
    ngrokDomain: string;
    keepAliveOnRestart: boolean;
    autoStartQuickTunnel: boolean;
  };
  http: {
    host: string;
    port: number;
    path: string;
    authToken?: string;
    allowQueryToken: boolean;
    stateless: boolean;
    corsOrigins: string[];
    allowedIps: string[];
  };
}

export interface CliOptions {
  transport?: TransportMode;
  configPath?: string;
  accessMode?: AccessMode;
  port?: number;
  host?: string;
  allowedRoots?: string[];
  manageServices?: boolean;
}

export const DEFAULT_BLOCKED_PATTERNS = [
  '\\brm\\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\\s+--force)\\s+(/|/\\*)\\s*$',
  '\\bmkfs(\\.[a-z0-9]+)?\\b',
  '\\bdd\\s+.*\\bof=/dev/(disk|sd|nvme|hd)',
  ':\\(\\)\\s*\\{\\s*:\\s*\\|\\s*:\\s*&\\s*\\}\\s*;\\s*:',
  '\\b(shutdown|reboot|halt|poweroff)\\b',
  '\\bformat\\s+[a-z]:',
  '\\b(rd|rmdir)\\s+.*(/s|/q).*([a-z]:\\\\|/\\s*$)',
  '\\bRemove-Item\\b.*-Recurse.*-Force\\s+[a-z]:\\\\?\\s*$',
];

const IS_WIN = process.platform === 'win32';

export const DEFAULT_APP_PRESETS: AppShortcutPreset[] = [
  {
    id: 'redis-ping',
    name: 'Redis Ping & DB Size',
    category: 'Redis',
    description: '检查本地 Redis 连通性及当前 Key 总数',
    command: 'redis-cli ping && redis-cli dbsize',
  },
  {
    id: 'redis-info',
    name: 'Redis 运行状态概览',
    category: 'Redis',
    description: '查看 Redis 版本、内存占用与连接数',
    command: IS_WIN
      ? 'redis-cli info server && redis-cli info memory'
      : 'redis-cli info server && redis-cli info memory | head -n 15',
  },
  {
    id: 'docker-ps',
    name: 'Docker 容器列表',
    category: 'Docker',
    description: '查看全部 Docker 容器状态',
    command: 'docker ps -a',
  },
  {
    id: 'docker-images',
    name: 'Docker 镜像列表',
    category: 'Docker',
    description: '查看本地全部 Docker 镜像',
    command: 'docker images',
  },
  ...(IS_WIN
    ? [
        {
          id: 'win-winget-list',
          name: 'Winget 可更新软件',
          category: 'Windows',
          description: '检查可通过 winget 升级的本地软件',
          command: 'winget upgrade',
        },
        {
          id: 'win-dns-flush',
          name: '刷新 DNS 缓存',
          category: 'Windows',
          description: '清理 Windows 本地 DNS 解析缓存',
          command: 'ipconfig /flushdns',
        },
        {
          id: 'win-net-info',
          name: '本机网络与 IP 配置',
          category: 'Windows',
          description: '查看 Windows 网卡与 IPv4/IPv6 地址',
          command: 'ipconfig',
        },
      ]
    : [
        {
          id: 'brew-outdated',
          name: 'Homebrew 可更新包',
          category: 'Homebrew',
          description: '检查可通过 brew 升级的软件与公式',
          command: 'brew outdated',
        },
        {
          id: 'brew-cleanup',
          name: 'Homebrew 清理缓存',
          category: 'Homebrew',
          description: '清理 Homebrew 旧版本下载缓存释放空间',
          command: 'brew cleanup -s',
        },
        {
          id: 'mac-apps',
          name: '查看已安装应用',
          category: 'macOS',
          description: '列出 /Applications 目录中的桌面软件',
          command: 'ls -1 /Applications',
        },
        {
          id: 'mac-dns-flush',
          name: '刷新 DNS 缓存',
          category: 'macOS',
          description: '清理 macOS 本地 DNS 解析缓存',
          command: 'dscacheutil -flushcache',
        },
      ]),
  {
    id: 'node-global',
    name: 'Node / npm 全局包',
    category: 'Node',
    description: '查看当前 Node 版本及全局安装的 npm 工具',
    command: 'node -v && npm -v && npm list -g --depth=0',
  },
  {
    id: 'python-pip',
    name: 'Python 环境与包列表',
    category: 'Python',
    description: '查看 Python 版本及已安装的 pip 包',
    command: IS_WIN
      ? 'python --version && python -m pip list'
      : 'python3 --version && python3 -m pip list',
  },
];

/**
 * Checks whether a file exists on disk, including Windows App Execution Aliases
 * (reparse points in %LOCALAPPDATA%\Microsoft\WindowsApps where fs.existsSync returns false).
 */
export function fileExistsSync(filePath: string): boolean {
  if (fs.existsSync(filePath)) return true;
  if (process.platform === 'win32') {
    try {
      fs.accessSync(filePath);
      return true;
    } catch {
      try {
        fs.lstatSync(filePath);
        return true;
      } catch {
        return false;
      }
    }
  }
  return false;
}

export function resolveExecutable(name: string, fallbackCandidates: string[] = []): string {
  const isWin = process.platform === 'win32';
  const localAppData = process.env.LOCALAPPDATA;
  const appData = process.env.APPDATA;
  const programFiles = process.env.ProgramFiles;
  const programFilesX86 = process.env['ProgramFiles(x86)'];
  const extraDirs = isWin
    ? [
        localAppData ? path.join(localAppData, 'Microsoft', 'WindowsApps') : '',
        localAppData ? path.join(localAppData, 'Microsoft', 'WinGet', 'Links') : '',
        localAppData ? path.join(localAppData, 'agy', 'bin') : '',
        localAppData ? path.join(localAppData, 'ngrok') : '',
        appData ? path.join(appData, 'npm') : '',
        programFiles ? path.join(programFiles, 'Git', 'cmd') : '',
        programFiles ? path.join(programFiles, 'cloudflared') : '',
        programFilesX86 ? path.join(programFilesX86, 'cloudflared') : '',
        programFiles ? path.join(programFiles, 'Tailscale') : '',
        programFiles ? path.join(programFiles, 'nodejs') : '',
        programFiles ? path.join(programFiles, 'Docker', 'Docker', 'resources', 'bin') : '',
      ].filter(Boolean)
    : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/local/mysql/bin', '/usr/bin', '/bin'];

  const rawPath = process.env.PATH ?? process.env.Path ?? '';
  const pathDirs = rawPath.split(path.delimiter).filter(Boolean);
  const searchDirs = Array.from(new Set([...pathDirs, ...extraDirs]));

  const hasExt = isWin && /\.[a-z0-9]+$/i.test(name);
  const winExts = isWin ? (hasExt ? [''] : ['.exe', '.cmd', '.bat', '.com']) : [''];

  for (const dir of searchDirs) {
    for (const ext of winExts) {
      const candidate = path.join(dir, `${name}${ext}`);
      if (fileExistsSync(candidate)) {
        return candidate;
      }
    }
  }
  for (const candidate of fallbackCandidates) {
    if (fileExistsSync(candidate)) {
      return candidate;
    }
  }
  if (isWin && localAppData && !hasExt) {
    const winGetPkgs = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
    try {
      for (const pkgDir of fs.readdirSync(winGetPkgs)) {
        const pkgPath = path.join(winGetPkgs, pkgDir);
        const direct = path.join(pkgPath, `${name}.exe`);
        if (fileExistsSync(direct)) return direct;
        try {
          for (const sub of fs.readdirSync(pkgPath, { withFileTypes: true })) {
            if (!sub.isDirectory()) continue;
            const nested = path.join(pkgPath, sub.name, `${name}.exe`);
            if (fileExistsSync(nested)) return nested;
          }
        } catch {
          // ignore unreadable subdirectory
        }
      }
    } catch {
      // ignore missing WinGet Packages dir
    }
  }
  return name;
}

function parseBooleanEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

function parseNumberEnv(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function parseMysqlProfiles(value: unknown): MysqlProfile[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const profiles: MysqlProfile[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (typeof item.name !== 'string' || !item.name.trim()) continue;
    profiles.push({
      name: item.name.trim(),
      host: typeof item.host === 'string' && item.host.trim() ? item.host.trim() : '127.0.0.1',
      port: typeof item.port === 'number' && Number.isInteger(item.port) ? item.port : 3306,
      user: typeof item.user === 'string' && item.user.trim() ? item.user.trim() : 'root',
      password: typeof item.password === 'string' ? item.password : '',
      database:
        typeof item.database === 'string' && item.database.trim()
          ? item.database.trim()
          : undefined,
    });
  }
  return profiles;
}

function parseAppPresets(value: unknown): AppShortcutPreset[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const presets: AppShortcutPreset[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (
      typeof item.id !== 'string' ||
      !item.id.trim() ||
      typeof item.name !== 'string' ||
      !item.name.trim() ||
      typeof item.command !== 'string' ||
      !item.command.trim()
    ) {
      continue;
    }
    presets.push({
      id: item.id.trim(),
      name: item.name.trim(),
      category:
        typeof item.category === 'string' && item.category.trim() ? item.category.trim() : '自定义',
      description: typeof item.description === 'string' ? item.description.trim() : '',
      command: item.command.trim(),
      cwd: typeof item.cwd === 'string' && item.cwd.trim() ? item.cwd.trim() : undefined,
    });
  }
  return presets;
}

export function expandHome(inputPath: string): string {
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

export function parseCliArgs(argv: string[]): CliOptions {
  const options: CliOptions = {};
  const roots: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];

    if ((arg === '--transport' || arg === '-t') && next) {
      if (next === 'stdio' || next === 'http') {
        options.transport = next;
      } else {
        throw new Error(`Unsupported transport "${next}". Expected "stdio" or "http".`);
      }
      i += 1;
    } else if ((arg === '--config' || arg === '-c') && next) {
      options.configPath = next;
      i += 1;
    } else if ((arg === '--mode' || arg === '-m') && next) {
      if (next === 'restricted' || next === 'full') {
        options.accessMode = next;
      } else {
        throw new Error(`Unsupported access mode "${next}". Expected "restricted" or "full".`);
      }
      i += 1;
    } else if ((arg === '--port' || arg === '-p') && next) {
      const port = Number(next);
      if (!Number.isInteger(port) || port <= 0 || port > 65535) {
        throw new Error(`Invalid port "${next}".`);
      }
      options.port = port;
      i += 1;
    } else if (arg === '--host' && next) {
      options.host = next;
      i += 1;
    } else if (arg === '--allow-root' && next) {
      roots.push(next);
      i += 1;
    } else if (arg === '--manage-services') {
      options.manageServices = true;
    } else if (arg === '--no-manage-services') {
      options.manageServices = false;
    }
  }

  if (roots.length > 0) {
    options.allowedRoots = roots;
  }

  return options;
}

function resolveConfigFileLocation(explicitPath?: string): {
  targetPath: string;
  exists: boolean;
  mustExist: boolean;
} {
  if (explicitPath) {
    const targetPath = path.resolve(expandHome(explicitPath));
    return { targetPath, exists: fs.existsSync(targetPath), mustExist: true };
  }
  if (process.env.MCP_CONFIG_PATH) {
    const targetPath = path.resolve(expandHome(process.env.MCP_CONFIG_PATH));
    return { targetPath, exists: fs.existsSync(targetPath), mustExist: true };
  }
  const cwdConfigPath = path.join(process.cwd(), 'mcp-config.json');
  if (fs.existsSync(cwdConfigPath)) {
    return { targetPath: cwdConfigPath, exists: true, mustExist: false };
  }
  const homeConfigPath = path.join(os.homedir(), '.local-system-mcp', 'mcp-config.json');
  if (fs.existsSync(homeConfigPath)) {
    return { targetPath: homeConfigPath, exists: true, mustExist: false };
  }
  const cwd = process.cwd();
  const root = path.parse(cwd).root;
  const tmpDir = path.resolve(os.tmpdir());
  const isTempOrRoot =
    cwd === root || cwd === '/tmp' || cwd === '/private/tmp' || path.resolve(cwd) === tmpDir;
  return {
    targetPath: isTempOrRoot ? homeConfigPath : cwdConfigPath,
    exists: false,
    mustExist: false,
  };
}

function loadConfigFile(explicitPath?: string): {
  configFilePath: string;
  data: Record<string, unknown>;
} {
  const loc = resolveConfigFileLocation(explicitPath);
  if (!loc.exists) {
    if (loc.mustExist) {
      throw new Error(`Config file not found: ${loc.targetPath}`);
    }
    return { configFilePath: loc.targetPath, data: {} };
  }

  const raw = fs.readFileSync(loc.targetPath, 'utf8');
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid JSON object in config file: ${loc.targetPath}`);
  }
  return { configFilePath: loc.targetPath, data: parsed as Record<string, unknown> };
}

export function loadConfig(argv: string[] = process.argv.slice(2)): McpConfig {
  const cli = parseCliArgs(argv);
  const { configFilePath, data: fileCfg } = loadConfigFile(cli.configPath);

  const fileFs = (fileCfg.filesystem ?? {}) as Record<string, unknown>;
  const fileTerm = (fileCfg.terminal ?? {}) as Record<string, unknown>;
  const fileServices = (fileCfg.services ?? {}) as Record<string, unknown>;
  const fileGit = (fileCfg.git ?? {}) as Record<string, unknown>;
  const fileMysql = (fileCfg.mysql ?? {}) as Record<string, unknown>;
  const fileApps = (fileCfg.apps ?? {}) as Record<string, unknown>;
  const fileAntigravity = (fileCfg.antigravity ?? {}) as Record<string, unknown>;
  const fileNetwork = (fileCfg.network ?? {}) as Record<string, unknown>;
  const fileClipboard = (fileCfg.clipboard ?? {}) as Record<string, unknown>;
  const fileBrowser = (fileCfg.browser ?? {}) as Record<string, unknown>;
  const fileExtensions = (fileCfg.extensions ?? {}) as Record<string, unknown>;
  const fileAudit = (fileCfg.audit ?? {}) as Record<string, unknown>;
  const fileUi = (fileCfg.ui ?? {}) as Record<string, unknown>;
  const fileSecurity = (fileCfg.security ?? {}) as Record<string, unknown>;
  const fileTunnel = (fileCfg.tunnel ?? {}) as Record<string, unknown>;
  const fileHttp = (fileCfg.http ?? {}) as Record<string, unknown>;

  const envTransport = process.env.MCP_TRANSPORT;
  const transport: TransportMode =
    cli.transport ??
    (envTransport === 'stdio' || envTransport === 'http' ? envTransport : undefined) ??
    (fileCfg.transport === 'stdio' || fileCfg.transport === 'http' ? fileCfg.transport : 'stdio');

  const envMode = process.env.MCP_ACCESS_MODE;
  const accessMode: AccessMode =
    cli.accessMode ??
    (envMode === 'restricted' || envMode === 'full' ? envMode : undefined) ??
    (fileCfg.accessMode === 'restricted' || fileCfg.accessMode === 'full'
      ? fileCfg.accessMode
      : 'full');

  const envRoots = process.env.MCP_ALLOWED_ROOTS
    ? process.env.MCP_ALLOWED_ROOTS.split(path.delimiter)
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const fileRoots = parseStringArray(fileCfg.allowedRoots);
  const rawRoots = cli.allowedRoots ?? envRoots ?? fileRoots ?? [process.cwd()];
  const allowedRoots = rawRoots.map((root) => path.resolve(expandHome(root)));

  const envBlockedPaths = process.env.MCP_BLOCKED_PATHS
    ? process.env.MCP_BLOCKED_PATHS.split(path.delimiter)
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
  const fileBlockedPaths = parseStringArray(fileCfg.blockedPaths);
  const blockedPaths = (envBlockedPaths ?? fileBlockedPaths ?? []).map((p) =>
    path.resolve(expandHome(p)),
  );

  const defaultCwd =
    typeof fileTerm.defaultCwd === 'string' && fileTerm.defaultCwd.trim().length > 0
      ? path.resolve(expandHome(fileTerm.defaultCwd))
      : (allowedRoots[0] ?? process.cwd());

  const fileBlockedPatterns = Array.isArray(fileTerm.blockedPatterns)
    ? fileTerm.blockedPatterns.filter((item): item is string => typeof item === 'string')
    : undefined;

  const blockedPatterns =
    fileBlockedPatterns ?? (accessMode === 'restricted' ? [...DEFAULT_BLOCKED_PATTERNS] : []);

  const allowedCommands = parseStringArray(fileTerm.allowedCommands) ?? [];

  const rawHttpPath =
    process.env.MCP_HTTP_PATH ?? (typeof fileHttp.path === 'string' ? fileHttp.path : '/mcp');

  const fileCorsOrigins = parseStringArray(fileHttp.corsOrigins) ?? ['*'];

  const defaultLogFile = path.join(os.homedir(), '.local-system-mcp', 'logs', 'mcp-audit.jsonl');
  const rawLogFile =
    process.env.MCP_AUDIT_LOG_FILE ??
    (typeof fileAudit.logFilePath === 'string' && fileAudit.logFilePath.trim().length > 0
      ? fileAudit.logFilePath
      : defaultLogFile);

  const hasMysqlEnv = Boolean(
    process.env.MYSQL_HOST ||
    process.env.MYSQL_PORT ||
    process.env.MYSQL_USER ||
    process.env.MYSQL_PASSWORD ||
    process.env.MYSQL_DATABASE,
  );
  const defaultMysqlProfiles: MysqlProfile[] = hasMysqlEnv
    ? [
        {
          name: 'local',
          host: process.env.MYSQL_HOST ?? '127.0.0.1',
          port: parseNumberEnv(process.env.MYSQL_PORT, 3306),
          user: process.env.MYSQL_USER ?? 'root',
          password: process.env.MYSQL_PASSWORD ?? '',
          database: process.env.MYSQL_DATABASE || undefined,
        },
      ]
    : [];
  const parsedMysqlProfiles = parseMysqlProfiles(fileMysql.profiles);
  const mysqlProfiles =
    parsedMysqlProfiles !== undefined ? parsedMysqlProfiles : defaultMysqlProfiles;

  const parsedAppPresets = parseAppPresets(fileApps.presets);

  return {
    transport,
    accessMode,
    allowedRoots,
    blockedPaths,
    allowRuntimeConfigUpdate: parseBooleanEnv(
      process.env.MCP_ALLOW_CONFIG_UPDATE,
      typeof fileCfg.allowRuntimeConfigUpdate === 'boolean'
        ? fileCfg.allowRuntimeConfigUpdate
        : true,
    ),
    configFilePath,
    filesystem: {
      read: parseBooleanEnv(
        process.env.MCP_FS_READ,
        typeof fileFs.read === 'boolean' ? fileFs.read : true,
      ),
      write: parseBooleanEnv(
        process.env.MCP_FS_WRITE,
        typeof fileFs.write === 'boolean' ? fileFs.write : true,
      ),
      delete: parseBooleanEnv(
        process.env.MCP_FS_DELETE,
        typeof fileFs.delete === 'boolean' ? fileFs.delete : true,
      ),
      chmod: parseBooleanEnv(
        process.env.MCP_FS_CHMOD,
        typeof fileFs.chmod === 'boolean' ? fileFs.chmod : true,
      ),
      chown: parseBooleanEnv(
        process.env.MCP_FS_CHOWN,
        typeof fileFs.chown === 'boolean' ? fileFs.chown : true,
      ),
      maxReadBytes: parseNumberEnv(
        process.env.MCP_FS_MAX_READ_BYTES,
        typeof fileFs.maxReadBytes === 'number' ? fileFs.maxReadBytes : 10 * 1024 * 1024,
      ),
      maxWriteBytes: parseNumberEnv(
        process.env.MCP_FS_MAX_WRITE_BYTES,
        typeof fileFs.maxWriteBytes === 'number' ? fileFs.maxWriteBytes : 20 * 1024 * 1024,
      ),
    },
    terminal: {
      enabled: parseBooleanEnv(
        process.env.MCP_TERMINAL_ENABLED,
        typeof fileTerm.enabled === 'boolean' ? fileTerm.enabled : true,
      ),
      timeoutMs: parseNumberEnv(
        process.env.MCP_TERMINAL_TIMEOUT_MS,
        typeof fileTerm.timeoutMs === 'number' ? fileTerm.timeoutMs : 60_000,
      ),
      maxOutputBytes: parseNumberEnv(
        process.env.MCP_TERMINAL_MAX_OUTPUT_BYTES,
        typeof fileTerm.maxOutputBytes === 'number' ? fileTerm.maxOutputBytes : 1024 * 1024,
      ),
      defaultCwd,
      blockedPatterns,
      allowedCommands,
    },
    services: {
      enabled: parseBooleanEnv(
        process.env.MCP_SERVICES_ENABLED,
        typeof fileServices.enabled === 'boolean' ? fileServices.enabled : true,
      ),
      manage:
        cli.manageServices ??
        parseBooleanEnv(
          process.env.MCP_SERVICES_MANAGE,
          typeof fileServices.manage === 'boolean' ? fileServices.manage : true,
        ),
    },
    git: {
      enabled: parseBooleanEnv(
        process.env.MCP_GIT_ENABLED,
        typeof fileGit.enabled === 'boolean' ? fileGit.enabled : true,
      ),
      binaryPath:
        typeof fileGit.binaryPath === 'string' && fileGit.binaryPath.trim()
          ? fileGit.binaryPath.trim()
          : resolveExecutable('git', ['/usr/bin/git', '/opt/homebrew/bin/git']),
      defaultRepoPath:
        typeof fileGit.defaultRepoPath === 'string' && fileGit.defaultRepoPath.trim()
          ? path.resolve(expandHome(fileGit.defaultRepoPath))
          : defaultCwd,
    },
    mysql: {
      enabled: parseBooleanEnv(
        process.env.MCP_MYSQL_ENABLED,
        typeof fileMysql.enabled === 'boolean' ? fileMysql.enabled : true,
      ),
      binaryPath:
        typeof fileMysql.binaryPath === 'string' && fileMysql.binaryPath.trim()
          ? fileMysql.binaryPath.trim()
          : resolveExecutable('mysql', ['/usr/local/mysql/bin/mysql', '/opt/homebrew/bin/mysql']),
      mysqldumpPath:
        typeof fileMysql.mysqldumpPath === 'string' && fileMysql.mysqldumpPath.trim()
          ? fileMysql.mysqldumpPath.trim()
          : resolveExecutable('mysqldump', [
              '/usr/local/mysql/bin/mysqldump',
              '/opt/homebrew/bin/mysqldump',
            ]),
      defaultProfile:
        typeof fileMysql.defaultProfile === 'string' && fileMysql.defaultProfile.trim()
          ? fileMysql.defaultProfile.trim()
          : (mysqlProfiles[0]?.name ?? ''),
      profiles: mysqlProfiles,
    },
    apps: {
      enabled: parseBooleanEnv(
        process.env.MCP_APPS_ENABLED,
        typeof fileApps.enabled === 'boolean' ? fileApps.enabled : true,
      ),
      presets: parsedAppPresets ?? [...DEFAULT_APP_PRESETS],
    },
    antigravity: {
      enabled: parseBooleanEnv(
        process.env.MCP_ANTIGRAVITY_ENABLED,
        typeof fileAntigravity.enabled === 'boolean' ? fileAntigravity.enabled : true,
      ),
      binaryPath:
        process.env.MCP_ANTIGRAVITY_BIN ??
        (typeof fileAntigravity.binaryPath === 'string' && fileAntigravity.binaryPath.trim()
          ? fileAntigravity.binaryPath.trim()
          : 'agy'),
      defaultWorkspace:
        typeof fileAntigravity.defaultWorkspace === 'string' &&
        fileAntigravity.defaultWorkspace.trim()
          ? path.resolve(expandHome(fileAntigravity.defaultWorkspace.trim()))
          : defaultCwd,
      defaultTimeoutSec: parseNumberEnv(
        process.env.MCP_ANTIGRAVITY_TIMEOUT_SEC,
        typeof fileAntigravity.defaultTimeoutSec === 'number'
          ? fileAntigravity.defaultTimeoutSec
          : 300,
      ),
      autoApprovePermissions: parseBooleanEnv(
        process.env.MCP_ANTIGRAVITY_AUTO_APPROVE,
        typeof fileAntigravity.autoApprovePermissions === 'boolean'
          ? fileAntigravity.autoApprovePermissions
          : true,
      ),
      sandbox: parseBooleanEnv(
        process.env.MCP_ANTIGRAVITY_SANDBOX,
        typeof fileAntigravity.sandbox === 'boolean' ? fileAntigravity.sandbox : false,
      ),
      activeModel:
        process.env.MCP_ANTIGRAVITY_MODEL ??
        (typeof fileAntigravity.activeModel === 'string' && fileAntigravity.activeModel.trim()
          ? fileAntigravity.activeModel.trim()
          : 'gemini-4-neon-high'),
      dailyTokenLimit: parseNumberEnv(
        process.env.MCP_ANTIGRAVITY_DAILY_TOKEN_LIMIT,
        typeof fileAntigravity.dailyTokenLimit === 'number'
          ? fileAntigravity.dailyTokenLimit
          : 500_000,
      ),
      monthlyTokenLimit: parseNumberEnv(
        process.env.MCP_ANTIGRAVITY_MONTHLY_TOKEN_LIMIT,
        typeof fileAntigravity.monthlyTokenLimit === 'number'
          ? fileAntigravity.monthlyTokenLimit
          : 10_000_000,
      ),
      dailyTaskLimit: parseNumberEnv(
        process.env.MCP_ANTIGRAVITY_DAILY_TASK_LIMIT,
        typeof fileAntigravity.dailyTaskLimit === 'number' ? fileAntigravity.dailyTaskLimit : 100,
      ),
    },
    network: {
      enabled: parseBooleanEnv(
        process.env.MCP_NETWORK_ENABLED,
        typeof fileNetwork.enabled === 'boolean' ? fileNetwork.enabled : true,
      ),
    },
    extensions: {
      enabled: parseBooleanEnv(
        process.env.MCP_EXTENSIONS_ENABLED,
        typeof fileExtensions.enabled === 'boolean' ? fileExtensions.enabled : true,
      ),
      skillsDirs: parseStringArray(fileExtensions.skillsDirs) ?? [...DEFAULT_SKILLS_DIRS],
      upstreamServers: parseUpstreamServers(fileExtensions.upstreamServers) ?? [],
    },
    clipboard: {
      enabled: parseBooleanEnv(
        process.env.MCP_CLIPBOARD_ENABLED,
        typeof fileClipboard.enabled === 'boolean' ? fileClipboard.enabled : true,
      ),
    },
    browser: {
      enabled: parseBooleanEnv(
        process.env.MCP_BROWSER_ENABLED,
        typeof fileBrowser.enabled === 'boolean' ? fileBrowser.enabled : true,
      ),
      executablePath:
        process.env.MCP_BROWSER_EXECUTABLE_PATH ??
        (typeof fileBrowser.executablePath === 'string' ? fileBrowser.executablePath.trim() : ''),
      headless: parseBooleanEnv(
        process.env.MCP_BROWSER_HEADLESS,
        typeof fileBrowser.headless === 'boolean' ? fileBrowser.headless : true,
      ),
      defaultViewportWidth: parseNumberEnv(
        process.env.MCP_BROWSER_VIEWPORT_WIDTH,
        typeof fileBrowser.defaultViewportWidth === 'number' &&
          fileBrowser.defaultViewportWidth >= 320
          ? fileBrowser.defaultViewportWidth
          : 1440,
      ),
      defaultViewportHeight: parseNumberEnv(
        process.env.MCP_BROWSER_VIEWPORT_HEIGHT,
        typeof fileBrowser.defaultViewportHeight === 'number' &&
          fileBrowser.defaultViewportHeight >= 240
          ? fileBrowser.defaultViewportHeight
          : 900,
      ),
      defaultTimeoutMs: parseNumberEnv(
        process.env.MCP_BROWSER_TIMEOUT_MS,
        typeof fileBrowser.defaultTimeoutMs === 'number' && fileBrowser.defaultTimeoutMs >= 1000
          ? fileBrowser.defaultTimeoutMs
          : 30000,
      ),
      cdpUrl:
        process.env.MCP_BROWSER_CDP_URL ??
        (typeof fileBrowser.cdpUrl === 'string' ? fileBrowser.cdpUrl.trim() : ''),
    },
    audit: {
      enabled: parseBooleanEnv(
        process.env.MCP_AUDIT_ENABLED,
        typeof fileAudit.enabled === 'boolean' ? fileAudit.enabled : true,
      ),
      recordReads: parseBooleanEnv(
        process.env.MCP_AUDIT_RECORD_READS,
        typeof fileAudit.recordReads === 'boolean' ? fileAudit.recordReads : false,
      ),
      maxEntries: parseNumberEnv(
        process.env.MCP_AUDIT_MAX_ENTRIES,
        typeof fileAudit.maxEntries === 'number' ? fileAudit.maxEntries : 500,
      ),
      persistToFile: parseBooleanEnv(
        process.env.MCP_AUDIT_PERSIST,
        typeof fileAudit.persistToFile === 'boolean' ? fileAudit.persistToFile : true,
      ),
      logFilePath: path.resolve(expandHome(rawLogFile)),
      retentionDays: parseNumberEnv(
        process.env.MCP_AUDIT_RETENTION_DAYS,
        typeof fileAudit.retentionDays === 'number' ? fileAudit.retentionDays : 30,
      ),
    },
    ui: {
      enabled: parseBooleanEnv(
        process.env.MCP_UI_ENABLED,
        typeof fileUi.enabled === 'boolean' ? fileUi.enabled : true,
      ),
      title:
        process.env.MCP_UI_TITLE ??
        (typeof fileUi.title === 'string' && fileUi.title.trim().length > 0
          ? fileUi.title
          : 'GeminiDesk MCP'),
      requireConfirm: parseBooleanEnv(
        process.env.MCP_UI_REQUIRE_CONFIRM,
        typeof fileUi.requireConfirm === 'boolean' ? fileUi.requireConfirm : false,
      ),
      localOnly: parseBooleanEnv(
        process.env.MCP_UI_LOCAL_ONLY,
        typeof fileUi.localOnly === 'boolean' ? fileUi.localOnly : true,
      ),
    },
    security: {
      protectSensitiveFiles: parseBooleanEnv(
        process.env.MCP_PROTECT_SENSITIVE_FILES,
        typeof fileSecurity.protectSensitiveFiles === 'boolean'
          ? fileSecurity.protectSensitiveFiles
          : true,
      ),
      allowMcpPolicyUpdate: parseBooleanEnv(
        process.env.MCP_ALLOW_MCP_POLICY_UPDATE,
        typeof fileSecurity.allowMcpPolicyUpdate === 'boolean'
          ? fileSecurity.allowMcpPolicyUpdate
          : false,
      ),
      allowMcpAuditCleanup: parseBooleanEnv(
        process.env.MCP_ALLOW_MCP_AUDIT_CLEANUP,
        typeof fileSecurity.allowMcpAuditCleanup === 'boolean'
          ? fileSecurity.allowMcpAuditCleanup
          : false,
      ),
      readOnlyRemote: parseBooleanEnv(
        process.env.MCP_READ_ONLY_REMOTE,
        typeof fileSecurity.readOnlyRemote === 'boolean' ? fileSecurity.readOnlyRemote : false,
      ),
    },
    tunnel: {
      provider:
        fileTunnel.provider === 'custom' ||
        fileTunnel.provider === 'cloudflared' ||
        fileTunnel.provider === 'ngrok' ||
        fileTunnel.provider === 'tailscale'
          ? fileTunnel.provider
          : 'cloudflared',
      customPublicUrl:
        process.env.MCP_PUBLIC_URL ??
        (typeof fileTunnel.customPublicUrl === 'string' ? fileTunnel.customPublicUrl.trim() : ''),
      cloudflareToken:
        process.env.MCP_CLOUDFLARE_TOKEN ??
        (typeof fileTunnel.cloudflareToken === 'string' && fileTunnel.cloudflareToken.trim()
          ? fileTunnel.cloudflareToken.trim()
          : undefined),
      ngrokAuthToken:
        process.env.MCP_NGROK_AUTHTOKEN ??
        (typeof fileTunnel.ngrokAuthToken === 'string' && fileTunnel.ngrokAuthToken.trim()
          ? fileTunnel.ngrokAuthToken.trim()
          : undefined),
      ngrokDomain:
        process.env.MCP_NGROK_DOMAIN ??
        (typeof fileTunnel.ngrokDomain === 'string' ? fileTunnel.ngrokDomain.trim() : ''),
      keepAliveOnRestart: parseBooleanEnv(
        process.env.MCP_TUNNEL_KEEP_ALIVE,
        typeof fileTunnel.keepAliveOnRestart === 'boolean' ? fileTunnel.keepAliveOnRestart : true,
      ),
      autoStartQuickTunnel: parseBooleanEnv(
        process.env.MCP_AUTO_TUNNEL,
        typeof fileTunnel.autoStartQuickTunnel === 'boolean'
          ? fileTunnel.autoStartQuickTunnel
          : false,
      ),
    },
    http: {
      host:
        cli.host ??
        process.env.MCP_HTTP_HOST ??
        (typeof fileHttp.host === 'string' ? fileHttp.host : '127.0.0.1'),
      port:
        cli.port ??
        parseNumberEnv(
          process.env.MCP_HTTP_PORT,
          typeof fileHttp.port === 'number' ? fileHttp.port : 3000,
        ),
      path: rawHttpPath.startsWith('/') ? rawHttpPath : `/${rawHttpPath}`,
      authToken:
        process.env.MCP_HTTP_AUTH_TOKEN ??
        (typeof fileHttp.authToken === 'string' && fileHttp.authToken.length > 0
          ? fileHttp.authToken
          : undefined),
      allowQueryToken: parseBooleanEnv(
        process.env.MCP_HTTP_ALLOW_QUERY_TOKEN,
        typeof fileHttp.allowQueryToken === 'boolean' ? fileHttp.allowQueryToken : true,
      ),
      stateless: parseBooleanEnv(
        process.env.MCP_HTTP_STATELESS,
        typeof fileHttp.stateless === 'boolean' ? fileHttp.stateless : false,
      ),
      corsOrigins: fileCorsOrigins,
      allowedIps: process.env.MCP_HTTP_ALLOWED_IPS
        ? process.env.MCP_HTTP_ALLOWED_IPS.split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : (parseStringArray(fileHttp.allowedIps) ?? []),
    },
  };
}

export interface ConfigPatch {
  accessMode?: AccessMode;
  allowedRoots?: string[];
  blockedPaths?: string[];
  filesystem?: Partial<McpConfig['filesystem']>;
  terminal?: Partial<McpConfig['terminal']>;
  services?: Partial<McpConfig['services']>;
  git?: Partial<McpConfig['git']>;
  mysql?: {
    enabled?: boolean;
    binaryPath?: string;
    mysqldumpPath?: string;
    defaultProfile?: string;
    profiles?: MysqlProfile[];
  };
  apps?: {
    enabled?: boolean;
    presets?: AppShortcutPreset[];
  };
  antigravity?: Partial<McpConfig['antigravity']>;
  network?: Partial<McpConfig['network']>;
  clipboard?: Partial<McpConfig['clipboard']>;
  browser?: Partial<McpConfig['browser']>;
  extensions?: {
    enabled?: boolean;
    skillsDirs?: string[];
    upstreamServers?: UpstreamMcpServerConfig[];
  };
  audit?: Partial<McpConfig['audit']>;
  ui?: Partial<McpConfig['ui']>;
  security?: Partial<McpConfig['security']>;
  tunnel?: {
    provider?: 'cloudflared' | 'ngrok' | 'tailscale' | 'custom';
    customPublicUrl?: string;
    cloudflareToken?: string;
    ngrokAuthToken?: string;
    ngrokDomain?: string;
    keepAliveOnRestart?: boolean;
    autoStartQuickTunnel?: boolean;
  };
  http?: {
    authToken?: string;
    allowQueryToken?: boolean;
    stateless?: boolean;
    corsOrigins?: string[];
    allowedIps?: string[];
  };
}

export type SanitizedMcpConfig = Omit<McpConfig, 'http' | 'mysql' | 'tunnel' | 'extensions'> & {
  mysql: Omit<McpConfig['mysql'], 'profiles'> & {
    profiles: SanitizedMysqlProfile[];
  };
  extensions: Omit<McpConfig['extensions'], 'upstreamServers'> & {
    upstreamServers: SanitizedUpstreamMcpServerConfig[];
  };
  tunnel: Omit<McpConfig['tunnel'], 'cloudflareToken' | 'ngrokAuthToken'> & {
    hasCloudflareToken: boolean;
    hasNgrokAuthToken: boolean;
  };
  http: Omit<McpConfig['http'], 'authToken'> & { hasAuthToken: boolean };
};

/**
 * Holds the active server configuration, supports atomic runtime updates,
 * file persistence, and cross-process config watching.
 */
export class ConfigStore {
  private current: McpConfig;
  private watchedPath: string | null = null;
  private watchListener: ((curr: fs.Stats, prev: fs.Stats) => void) | null = null;
  private lastContentSnapshot = '';

  constructor(initial: McpConfig) {
    this.current = initial;
    try {
      if (fs.existsSync(initial.configFilePath)) {
        this.lastContentSnapshot = fs.readFileSync(initial.configFilePath, 'utf8');
      }
    } catch {
      this.lastContentSnapshot = '';
    }
  }

  get(): McpConfig {
    return this.current;
  }

  getSanitized(): SanitizedMcpConfig {
    const { authToken, ...httpRest } = this.current.http;
    const { profiles, ...mysqlRest } = this.current.mysql;
    const { cloudflareToken, ngrokAuthToken, ...tunnelRest } = this.current.tunnel;
    const { upstreamServers, ...extRest } = this.current.extensions;
    return {
      ...this.current,
      mysql: {
        ...mysqlRest,
        profiles: profiles.map(({ password, ...rest }) => ({
          ...rest,
          hasPassword: password.length > 0,
        })),
      },
      extensions: {
        ...extRest,
        upstreamServers: upstreamServers.map(({ headers, env, ...rest }) => ({
          ...rest,
          headerKeys: Object.keys(headers || {}),
          envKeys: Object.keys(env || {}),
          hasSecretHeaders: Object.keys(headers || {}).length > 0,
          hasSecretEnv: Object.keys(env || {}).length > 0,
        })),
      },
      tunnel: {
        ...tunnelRest,
        hasCloudflareToken: Boolean(cloudflareToken),
        hasNgrokAuthToken: Boolean(ngrokAuthToken),
      },
      http: {
        ...httpRest,
        hasAuthToken: Boolean(authToken),
      },
    };
  }

  update(patch: ConfigPatch): McpConfig {
    if (!this.current.allowRuntimeConfigUpdate) {
      throw new Error('Runtime config updates are disabled by allowRuntimeConfigUpdate=false.');
    }

    const nextMode = patch.accessMode ?? this.current.accessMode;
    const nextAllowedRoots = patch.allowedRoots
      ? patch.allowedRoots.map((r) => path.resolve(expandHome(r.trim()))).filter(Boolean)
      : this.current.allowedRoots;

    const nextBlockedPaths = patch.blockedPaths
      ? patch.blockedPaths.map((p) => path.resolve(expandHome(p.trim()))).filter(Boolean)
      : this.current.blockedPaths;

    const nextDefaultCwd = patch.terminal?.defaultCwd
      ? path.resolve(expandHome(patch.terminal.defaultCwd.trim()))
      : this.current.terminal.defaultCwd;

    const nextGitRepoPath = patch.git?.defaultRepoPath
      ? path.resolve(expandHome(patch.git.defaultRepoPath.trim()))
      : this.current.git.defaultRepoPath;

    const nextLogFilePath = patch.audit?.logFilePath
      ? path.resolve(expandHome(patch.audit.logFilePath.trim()))
      : this.current.audit.logFilePath;

    const candidateBlockedPatterns =
      patch.terminal?.blockedPatterns ??
      (patch.accessMode &&
      patch.accessMode !== this.current.accessMode &&
      !patch.terminal?.blockedPatterns
        ? patch.accessMode === 'restricted'
          ? [...DEFAULT_BLOCKED_PATTERNS]
          : []
        : this.current.terminal.blockedPatterns);

    for (const pattern of candidateBlockedPatterns) {
      new RegExp(pattern, 'i');
    }

    const candidateAllowedCommands =
      patch.terminal?.allowedCommands ?? this.current.terminal.allowedCommands;
    for (const pattern of candidateAllowedCommands) {
      new RegExp(pattern, 'i');
    }

    // Preserve existing profile passwords if a UI update leaves password undefined
    let nextMysqlProfiles = this.current.mysql.profiles;
    if (patch.mysql?.profiles) {
      const existingByName = new Map(this.current.mysql.profiles.map((p) => [p.name, p]));
      nextMysqlProfiles = patch.mysql.profiles.map((incoming) => {
        const prev = existingByName.get(incoming.name);
        return {
          ...incoming,
          password: incoming.password !== undefined ? incoming.password : (prev?.password ?? ''),
        };
      });
    }

    this.current = {
      ...this.current,
      accessMode: nextMode,
      allowedRoots: nextAllowedRoots.length > 0 ? nextAllowedRoots : [process.cwd()],
      blockedPaths: nextBlockedPaths,
      filesystem: {
        ...this.current.filesystem,
        ...patch.filesystem,
      },
      terminal: {
        ...this.current.terminal,
        ...patch.terminal,
        defaultCwd: nextDefaultCwd,
        blockedPatterns: candidateBlockedPatterns,
        allowedCommands: candidateAllowedCommands,
      },
      services: {
        ...this.current.services,
        ...patch.services,
      },
      git: {
        ...this.current.git,
        ...patch.git,
        defaultRepoPath: nextGitRepoPath,
      },
      mysql: {
        ...this.current.mysql,
        ...(patch.mysql?.enabled !== undefined ? { enabled: patch.mysql.enabled } : {}),
        ...(patch.mysql?.binaryPath !== undefined ? { binaryPath: patch.mysql.binaryPath } : {}),
        ...(patch.mysql?.mysqldumpPath !== undefined
          ? { mysqldumpPath: patch.mysql.mysqldumpPath }
          : {}),
        ...(patch.mysql?.defaultProfile !== undefined
          ? { defaultProfile: patch.mysql.defaultProfile }
          : {}),
        profiles: nextMysqlProfiles,
      },
      apps: {
        ...this.current.apps,
        ...(patch.apps?.enabled !== undefined ? { enabled: patch.apps.enabled } : {}),
        ...(patch.apps?.presets !== undefined ? { presets: patch.apps.presets } : {}),
      },
      antigravity: {
        ...this.current.antigravity,
        ...patch.antigravity,
        defaultWorkspace: patch.antigravity?.defaultWorkspace
          ? path.resolve(expandHome(patch.antigravity.defaultWorkspace.trim()))
          : this.current.antigravity.defaultWorkspace,
      },
      network: {
        ...this.current.network,
        ...patch.network,
      },
      clipboard: {
        ...this.current.clipboard,
        ...patch.clipboard,
      },
      browser: {
        ...this.current.browser,
        ...patch.browser,
        ...(patch.browser?.executablePath !== undefined
          ? { executablePath: patch.browser.executablePath.trim() }
          : {}),
        ...(patch.browser?.cdpUrl !== undefined ? { cdpUrl: patch.browser.cdpUrl.trim() } : {}),
      },
      extensions: {
        ...this.current.extensions,
        ...(patch.extensions?.enabled !== undefined ? { enabled: patch.extensions.enabled } : {}),
        ...(patch.extensions?.skillsDirs !== undefined
          ? {
              skillsDirs: patch.extensions.skillsDirs.map((d) => d.trim()).filter(Boolean),
            }
          : {}),
        ...(patch.extensions?.upstreamServers !== undefined
          ? {
              upstreamServers: mergeUpstreamServers(
                this.current.extensions.upstreamServers,
                patch.extensions.upstreamServers,
              ),
            }
          : {}),
      },
      audit: {
        ...this.current.audit,
        ...patch.audit,
        logFilePath: nextLogFilePath,
      },
      ui: {
        ...this.current.ui,
        ...patch.ui,
      },
      security: {
        ...this.current.security,
        ...patch.security,
      },
      tunnel: {
        ...this.current.tunnel,
        ...(patch.tunnel?.provider !== undefined ? { provider: patch.tunnel.provider } : {}),
        ...(patch.tunnel?.customPublicUrl !== undefined
          ? { customPublicUrl: patch.tunnel.customPublicUrl.trim() }
          : {}),
        ...(patch.tunnel?.autoStartQuickTunnel !== undefined
          ? { autoStartQuickTunnel: patch.tunnel.autoStartQuickTunnel }
          : {}),
        ...(patch.tunnel?.keepAliveOnRestart !== undefined
          ? { keepAliveOnRestart: patch.tunnel.keepAliveOnRestart }
          : {}),
        ...(patch.tunnel?.cloudflareToken !== undefined
          ? { cloudflareToken: patch.tunnel.cloudflareToken.trim() || undefined }
          : {}),
        ...(patch.tunnel?.ngrokAuthToken !== undefined
          ? { ngrokAuthToken: patch.tunnel.ngrokAuthToken.trim() || undefined }
          : {}),
        ...(patch.tunnel?.ngrokDomain !== undefined
          ? { ngrokDomain: patch.tunnel.ngrokDomain.trim() }
          : {}),
      },
      http: {
        ...this.current.http,
        ...(patch.http?.allowQueryToken !== undefined
          ? { allowQueryToken: patch.http.allowQueryToken }
          : {}),
        ...(patch.http?.stateless !== undefined ? { stateless: patch.http.stateless } : {}),
        ...(patch.http?.corsOrigins !== undefined ? { corsOrigins: patch.http.corsOrigins } : {}),
        ...(patch.http?.allowedIps !== undefined
          ? { allowedIps: patch.http.allowedIps.map((ip) => ip.trim()).filter(Boolean) }
          : {}),
        ...(patch.http?.authToken !== undefined
          ? { authToken: patch.http.authToken.trim() || undefined }
          : {}),
      },
    };

    return this.current;
  }

  saveToFile(customPath?: string): string {
    if (!this.current.allowRuntimeConfigUpdate) {
      throw new Error('Runtime config updates are disabled by allowRuntimeConfigUpdate=false.');
    }

    const targetPath = customPath
      ? path.resolve(expandHome(customPath))
      : this.current.configFilePath;

    const serializable = {
      transport: this.current.transport,
      accessMode: this.current.accessMode,
      allowedRoots: this.current.allowedRoots,
      blockedPaths: this.current.blockedPaths,
      allowRuntimeConfigUpdate: this.current.allowRuntimeConfigUpdate,
      filesystem: this.current.filesystem,
      terminal: this.current.terminal,
      services: this.current.services,
      git: this.current.git,
      mysql: this.current.mysql,
      apps: this.current.apps,
      antigravity: this.current.antigravity,
      network: this.current.network,
      clipboard: this.current.clipboard,
      browser: this.current.browser,
      extensions: this.current.extensions,
      audit: this.current.audit,
      ui: this.current.ui,
      security: this.current.security,
      tunnel: {
        provider: this.current.tunnel.provider,
        customPublicUrl: this.current.tunnel.customPublicUrl,
        cloudflareToken: this.current.tunnel.cloudflareToken ?? '',
        ngrokAuthToken: this.current.tunnel.ngrokAuthToken ?? '',
        ngrokDomain: this.current.tunnel.ngrokDomain,
        keepAliveOnRestart: this.current.tunnel.keepAliveOnRestart,
        autoStartQuickTunnel: this.current.tunnel.autoStartQuickTunnel,
      },
      http: {
        host: this.current.http.host,
        port: this.current.http.port,
        path: this.current.http.path,
        authToken: this.current.http.authToken ?? '',
        allowQueryToken: this.current.http.allowQueryToken,
        stateless: this.current.http.stateless,
        corsOrigins: this.current.http.corsOrigins,
        allowedIps: this.current.http.allowedIps,
      },
    };

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const serialized = `${JSON.stringify(serializable, null, 2)}\n`;
    if (targetPath === this.current.configFilePath) {
      this.lastContentSnapshot = serialized;
    }
    fs.writeFileSync(targetPath, serialized, 'utf8');
    return targetPath;
  }

  reloadFromFile(): boolean {
    const targetPath = this.current.configFilePath;
    if (!fs.existsSync(targetPath)) return false;

    const raw = fs.readFileSync(targetPath, 'utf8');
    if (raw === this.lastContentSnapshot) return false;

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Invalid JSON object in config file: ${targetPath}`);
    }
    const cfg = parsed as Record<string, unknown>;
    const fileFs = (cfg.filesystem ?? {}) as Record<string, unknown>;
    const fileTerm = (cfg.terminal ?? {}) as Record<string, unknown>;
    const fileServices = (cfg.services ?? {}) as Record<string, unknown>;
    const fileGit = (cfg.git ?? {}) as Record<string, unknown>;
    const fileMysql = (cfg.mysql ?? {}) as Record<string, unknown>;
    const fileApps = (cfg.apps ?? {}) as Record<string, unknown>;
    const fileAntigravity = (cfg.antigravity ?? {}) as Record<string, unknown>;
    const fileNetwork = (cfg.network ?? {}) as Record<string, unknown>;
    const fileClipboard = (cfg.clipboard ?? {}) as Record<string, unknown>;
    const fileBrowser = (cfg.browser ?? {}) as Record<string, unknown>;
    const fileExtensions = (cfg.extensions ?? {}) as Record<string, unknown>;
    const fileAudit = (cfg.audit ?? {}) as Record<string, unknown>;
    const fileUi = (cfg.ui ?? {}) as Record<string, unknown>;
    const fileSecurity = (cfg.security ?? {}) as Record<string, unknown>;
    const fileTunnel = (cfg.tunnel ?? {}) as Record<string, unknown>;
    const fileHttp = (cfg.http ?? {}) as Record<string, unknown>;

    const patch: ConfigPatch = {
      ...(cfg.accessMode === 'restricted' || cfg.accessMode === 'full'
        ? { accessMode: cfg.accessMode }
        : {}),
      ...(parseStringArray(cfg.allowedRoots)
        ? { allowedRoots: parseStringArray(cfg.allowedRoots) }
        : {}),
      ...(Array.isArray(cfg.blockedPaths)
        ? {
            blockedPaths: cfg.blockedPaths.filter(
              (item): item is string => typeof item === 'string' && item.trim().length > 0,
            ),
          }
        : {}),
      filesystem: {
        ...(typeof fileFs.read === 'boolean' ? { read: fileFs.read } : {}),
        ...(typeof fileFs.write === 'boolean' ? { write: fileFs.write } : {}),
        ...(typeof fileFs.delete === 'boolean' ? { delete: fileFs.delete } : {}),
        ...(typeof fileFs.chmod === 'boolean' ? { chmod: fileFs.chmod } : {}),
        ...(typeof fileFs.chown === 'boolean' ? { chown: fileFs.chown } : {}),
        ...(typeof fileFs.maxReadBytes === 'number' && fileFs.maxReadBytes > 0
          ? { maxReadBytes: fileFs.maxReadBytes }
          : {}),
        ...(typeof fileFs.maxWriteBytes === 'number' && fileFs.maxWriteBytes > 0
          ? { maxWriteBytes: fileFs.maxWriteBytes }
          : {}),
      },
      terminal: {
        ...(typeof fileTerm.enabled === 'boolean' ? { enabled: fileTerm.enabled } : {}),
        ...(typeof fileTerm.timeoutMs === 'number' && fileTerm.timeoutMs > 0
          ? { timeoutMs: fileTerm.timeoutMs }
          : {}),
        ...(typeof fileTerm.maxOutputBytes === 'number' && fileTerm.maxOutputBytes > 0
          ? { maxOutputBytes: fileTerm.maxOutputBytes }
          : {}),
        ...(typeof fileTerm.defaultCwd === 'string' && fileTerm.defaultCwd.trim().length > 0
          ? { defaultCwd: fileTerm.defaultCwd }
          : {}),
        ...(Array.isArray(fileTerm.blockedPatterns)
          ? {
              blockedPatterns: fileTerm.blockedPatterns.filter(
                (item): item is string => typeof item === 'string',
              ),
            }
          : {}),
        ...(Array.isArray(fileTerm.allowedCommands)
          ? {
              allowedCommands: fileTerm.allowedCommands.filter(
                (item): item is string => typeof item === 'string' && item.trim().length > 0,
              ),
            }
          : {}),
      },
      services: {
        ...(typeof fileServices.enabled === 'boolean' ? { enabled: fileServices.enabled } : {}),
        ...(typeof fileServices.manage === 'boolean' ? { manage: fileServices.manage } : {}),
      },
      git: {
        ...(typeof fileGit.enabled === 'boolean' ? { enabled: fileGit.enabled } : {}),
        ...(typeof fileGit.binaryPath === 'string' && fileGit.binaryPath.trim()
          ? { binaryPath: fileGit.binaryPath.trim() }
          : {}),
        ...(typeof fileGit.defaultRepoPath === 'string' && fileGit.defaultRepoPath.trim()
          ? { defaultRepoPath: fileGit.defaultRepoPath.trim() }
          : {}),
      },
      mysql: {
        ...(typeof fileMysql.enabled === 'boolean' ? { enabled: fileMysql.enabled } : {}),
        ...(typeof fileMysql.binaryPath === 'string' && fileMysql.binaryPath.trim()
          ? { binaryPath: fileMysql.binaryPath.trim() }
          : {}),
        ...(typeof fileMysql.mysqldumpPath === 'string' && fileMysql.mysqldumpPath.trim()
          ? { mysqldumpPath: fileMysql.mysqldumpPath.trim() }
          : {}),
        ...(typeof fileMysql.defaultProfile === 'string' && fileMysql.defaultProfile.trim()
          ? { defaultProfile: fileMysql.defaultProfile.trim() }
          : {}),
        ...(parseMysqlProfiles(fileMysql.profiles)
          ? { profiles: parseMysqlProfiles(fileMysql.profiles) }
          : {}),
      },
      apps: {
        ...(typeof fileApps.enabled === 'boolean' ? { enabled: fileApps.enabled } : {}),
        ...(parseAppPresets(fileApps.presets)
          ? { presets: parseAppPresets(fileApps.presets) }
          : {}),
      },
      antigravity: {
        ...(typeof fileAntigravity.enabled === 'boolean'
          ? { enabled: fileAntigravity.enabled }
          : {}),
        ...(typeof fileAntigravity.binaryPath === 'string' && fileAntigravity.binaryPath.trim()
          ? { binaryPath: fileAntigravity.binaryPath.trim() }
          : {}),
        ...(typeof fileAntigravity.defaultWorkspace === 'string' &&
        fileAntigravity.defaultWorkspace.trim()
          ? { defaultWorkspace: fileAntigravity.defaultWorkspace.trim() }
          : {}),
        ...(typeof fileAntigravity.defaultTimeoutSec === 'number' &&
        fileAntigravity.defaultTimeoutSec >= 15
          ? { defaultTimeoutSec: fileAntigravity.defaultTimeoutSec }
          : {}),
        ...(typeof fileAntigravity.autoApprovePermissions === 'boolean'
          ? { autoApprovePermissions: fileAntigravity.autoApprovePermissions }
          : {}),
        ...(typeof fileAntigravity.sandbox === 'boolean'
          ? { sandbox: fileAntigravity.sandbox }
          : {}),
        ...(typeof fileAntigravity.activeModel === 'string' && fileAntigravity.activeModel.trim()
          ? { activeModel: fileAntigravity.activeModel.trim() }
          : {}),
        ...(typeof fileAntigravity.dailyTokenLimit === 'number' &&
        fileAntigravity.dailyTokenLimit > 0
          ? { dailyTokenLimit: fileAntigravity.dailyTokenLimit }
          : {}),
        ...(typeof fileAntigravity.monthlyTokenLimit === 'number' &&
        fileAntigravity.monthlyTokenLimit > 0
          ? { monthlyTokenLimit: fileAntigravity.monthlyTokenLimit }
          : {}),
        ...(typeof fileAntigravity.dailyTaskLimit === 'number' && fileAntigravity.dailyTaskLimit > 0
          ? { dailyTaskLimit: fileAntigravity.dailyTaskLimit }
          : {}),
      },
      network: {
        ...(typeof fileNetwork.enabled === 'boolean' ? { enabled: fileNetwork.enabled } : {}),
      },
      clipboard: {
        ...(typeof fileClipboard.enabled === 'boolean' ? { enabled: fileClipboard.enabled } : {}),
      },
      browser: {
        ...(typeof fileBrowser.enabled === 'boolean' ? { enabled: fileBrowser.enabled } : {}),
        ...(typeof fileBrowser.executablePath === 'string'
          ? { executablePath: fileBrowser.executablePath.trim() }
          : {}),
        ...(typeof fileBrowser.headless === 'boolean' ? { headless: fileBrowser.headless } : {}),
        ...(typeof fileBrowser.defaultViewportWidth === 'number' &&
        fileBrowser.defaultViewportWidth >= 320
          ? { defaultViewportWidth: fileBrowser.defaultViewportWidth }
          : {}),
        ...(typeof fileBrowser.defaultViewportHeight === 'number' &&
        fileBrowser.defaultViewportHeight >= 240
          ? { defaultViewportHeight: fileBrowser.defaultViewportHeight }
          : {}),
        ...(typeof fileBrowser.defaultTimeoutMs === 'number' && fileBrowser.defaultTimeoutMs >= 1000
          ? { defaultTimeoutMs: fileBrowser.defaultTimeoutMs }
          : {}),
        ...(typeof fileBrowser.cdpUrl === 'string' ? { cdpUrl: fileBrowser.cdpUrl.trim() } : {}),
      },
      extensions: {
        ...(typeof fileExtensions.enabled === 'boolean' ? { enabled: fileExtensions.enabled } : {}),
        ...(parseStringArray(fileExtensions.skillsDirs)
          ? { skillsDirs: parseStringArray(fileExtensions.skillsDirs) }
          : {}),
        ...(parseUpstreamServers(fileExtensions.upstreamServers)
          ? { upstreamServers: parseUpstreamServers(fileExtensions.upstreamServers) }
          : {}),
      },
      audit: {
        ...(typeof fileAudit.enabled === 'boolean' ? { enabled: fileAudit.enabled } : {}),
        ...(typeof fileAudit.recordReads === 'boolean'
          ? { recordReads: fileAudit.recordReads }
          : {}),
        ...(typeof fileAudit.maxEntries === 'number' && fileAudit.maxEntries > 0
          ? { maxEntries: fileAudit.maxEntries }
          : {}),
        ...(typeof fileAudit.persistToFile === 'boolean'
          ? { persistToFile: fileAudit.persistToFile }
          : {}),
        ...(typeof fileAudit.logFilePath === 'string' && fileAudit.logFilePath.trim().length > 0
          ? { logFilePath: fileAudit.logFilePath }
          : {}),
        ...(typeof fileAudit.retentionDays === 'number' && fileAudit.retentionDays > 0
          ? { retentionDays: fileAudit.retentionDays }
          : {}),
      },
      ui: {
        ...(typeof fileUi.enabled === 'boolean' ? { enabled: fileUi.enabled } : {}),
        ...(typeof fileUi.title === 'string' && fileUi.title.trim().length > 0
          ? { title: fileUi.title }
          : {}),
        ...(typeof fileUi.requireConfirm === 'boolean'
          ? { requireConfirm: fileUi.requireConfirm }
          : {}),
        ...(typeof fileUi.localOnly === 'boolean' ? { localOnly: fileUi.localOnly } : {}),
      },
      security: {
        ...(typeof fileSecurity.protectSensitiveFiles === 'boolean'
          ? { protectSensitiveFiles: fileSecurity.protectSensitiveFiles }
          : {}),
        ...(typeof fileSecurity.allowMcpPolicyUpdate === 'boolean'
          ? { allowMcpPolicyUpdate: fileSecurity.allowMcpPolicyUpdate }
          : {}),
        ...(typeof fileSecurity.allowMcpAuditCleanup === 'boolean'
          ? { allowMcpAuditCleanup: fileSecurity.allowMcpAuditCleanup }
          : {}),
        ...(typeof fileSecurity.readOnlyRemote === 'boolean'
          ? { readOnlyRemote: fileSecurity.readOnlyRemote }
          : {}),
      },
      tunnel: {
        ...(fileTunnel.provider === 'custom' ||
        fileTunnel.provider === 'cloudflared' ||
        fileTunnel.provider === 'ngrok' ||
        fileTunnel.provider === 'tailscale'
          ? { provider: fileTunnel.provider }
          : {}),
        ...(typeof fileTunnel.customPublicUrl === 'string'
          ? { customPublicUrl: fileTunnel.customPublicUrl }
          : {}),
        ...(typeof fileTunnel.cloudflareToken === 'string'
          ? { cloudflareToken: fileTunnel.cloudflareToken }
          : {}),
        ...(typeof fileTunnel.ngrokAuthToken === 'string'
          ? { ngrokAuthToken: fileTunnel.ngrokAuthToken }
          : {}),
        ...(typeof fileTunnel.ngrokDomain === 'string'
          ? { ngrokDomain: fileTunnel.ngrokDomain }
          : {}),
        ...(typeof fileTunnel.keepAliveOnRestart === 'boolean'
          ? { keepAliveOnRestart: fileTunnel.keepAliveOnRestart }
          : {}),
        ...(typeof fileTunnel.autoStartQuickTunnel === 'boolean'
          ? { autoStartQuickTunnel: fileTunnel.autoStartQuickTunnel }
          : {}),
      },
      http: {
        ...(typeof fileHttp.allowQueryToken === 'boolean'
          ? { allowQueryToken: fileHttp.allowQueryToken }
          : {}),
        ...(typeof fileHttp.stateless === 'boolean' ? { stateless: fileHttp.stateless } : {}),
        ...(typeof fileHttp.authToken === 'string' ? { authToken: fileHttp.authToken } : {}),
        ...(parseStringArray(fileHttp.corsOrigins)
          ? { corsOrigins: parseStringArray(fileHttp.corsOrigins) }
          : {}),
        ...(parseStringArray(fileHttp.allowedIps)
          ? { allowedIps: parseStringArray(fileHttp.allowedIps) }
          : {}),
      },
    };

    const prevAllow = this.current.allowRuntimeConfigUpdate;
    this.current = { ...this.current, allowRuntimeConfigUpdate: true };
    try {
      this.update(patch);
      this.lastContentSnapshot = raw;
    } finally {
      this.current = { ...this.current, allowRuntimeConfigUpdate: prevAllow };
    }
    return true;
  }

  startWatching(onReload?: (cfg: McpConfig) => void): void {
    if (this.watchListener) return;
    const targetPath = this.current.configFilePath;

    const listener = (curr: fs.Stats, prev: fs.Stats) => {
      if (curr.mtimeMs === 0 && prev.mtimeMs === 0) return;
      if (curr.mtimeMs === prev.mtimeMs && curr.size === prev.size) return;
      try {
        if (this.reloadFromFile()) {
          onReload?.(this.current);
        }
      } catch (err) {
        console.error(
          '[local-system-mcp] Failed to reload config file:',
          err instanceof Error ? err.message : String(err),
        );
      }
    };

    try {
      fs.watchFile(targetPath, { interval: 1000, persistent: false }, listener);
      this.watchedPath = targetPath;
      this.watchListener = listener;
    } catch {
      this.watchedPath = null;
      this.watchListener = null;
    }
  }

  stopWatching(): void {
    if (this.watchedPath && this.watchListener) {
      fs.unwatchFile(this.watchedPath, this.watchListener);
    }
    this.watchedPath = null;
    this.watchListener = null;
  }
}
