#!/usr/bin/env node
/**
 * GeminiDesk MCP — Web 控制台截图采集脚本（零依赖，基于 Chrome DevTools 协议）
 *
 * 通过本机已安装的 Chrome / Edge / Chromium 驱动「已构建并运行中」的 Web 控制台，
 * 自动遍历 7 大工作区、切换深浅主题与移动端视口，输出可直接用于 README 的高清 WebP。
 *
 * 截图过程中会通过页面内 fetch 垫片，把本机真实用户名、主机名与家目录路径替换为中性
 * 占位符（请求方向反向还原），保证产出的图片可以安全提交到公开仓库。
 *
 * 用法：
 *   npm run build && npm run start:ui -- --port 3100
 *   node scripts/capture-screenshots.mjs [选项]
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP =
  'GeminiDesk MCP — Web 控制台截图采集脚本（零依赖，基于 Chrome DevTools 协议）\n\n用法：\n  npm run build && npm run start:ui -- --port 3100\n  node scripts/capture-screenshots.mjs [选项]\n\n选项：\n  --base-url <url>           控制台地址（默认 http://127.0.0.1:3100）\n  --out <dir>                输出目录（默认 docs/screenshots）\n  --chrome <path>            浏览器可执行文件路径（默认自动探测 Chrome / Edge / Chromium）\n  --width <n> --height <n>   桌面视口尺寸（默认 1440×900）\n  --scale <n>                设备像素比，越大越清晰（默认 2）\n  --quality <0-1>            WebP 压缩质量（默认 0.85）\n  --theme <light|dark|both>  主题（默认 both）\n  --only <a,b,c>             仅执行指定场景（overview, files, files-editor, terminal, ops-services,\n                             ops-git, ops-mysql, logs-live, logs-audit, config-mysql, config-runtime,\n                             settings-cloud, settings-tools, mobile-overview, mobile-nav）\n  --redact <from=to>         追加脱敏映射，可多次传入（默认自动处理用户名与主机名）\n  --png                      额外保留未压缩的 PNG 原图\n  --dump-text                同时导出页面可见文本（.txt），便于校对截图内容\n  --no-mock                  不使用内置演示数据（服务 / 端口 / 主机指标 / 审计 / 日志 / 终端输出将展示本机真实数据）\n  --mock <key=path.json>     为指定工具名或请求路径（如 /api/audit）注入演示数据（可多次传入，覆盖内置）\n  -h, --help                 显示帮助';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */
function parseArgs(argv) {
  const opts = {
    baseUrl: 'http://127.0.0.1:3100',
    out: path.join(REPO_ROOT, 'docs', 'screenshots'),
    chrome: process.env.CHROME_PATH || '',
    width: 1440,
    height: 900,
    scale: 2,
    quality: 0.85,
    theme: 'both',
    only: null,
    redact: [],
    png: false,
    dumpText: false,
    mock: new Map(),
    noMock: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const v = argv[i + 1];
      if (v === undefined) throw new Error(`参数 ${arg} 缺少取值\n\n${HELP}`);
      i += 1;
      return v;
    };
    switch (arg) {
      case '--base-url':
        opts.baseUrl = value().replace(/\/+$/, '');
        break;
      case '--out':
        opts.out = path.resolve(value());
        break;
      case '--chrome':
        opts.chrome = value();
        break;
      case '--width':
        opts.width = Number(value());
        break;
      case '--height':
        opts.height = Number(value());
        break;
      case '--scale':
        opts.scale = Number(value());
        break;
      case '--quality':
        opts.quality = Number(value());
        break;
      case '--theme':
        opts.theme = value();
        break;
      case '--only':
        opts.only = new Set(
          value()
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        );
        break;
      case '--redact': {
        const pair = value();
        const eq = pair.indexOf('=');
        if (eq <= 0) throw new Error('--redact 需要 from=to 形式');
        opts.redact.push([pair.slice(0, eq), pair.slice(eq + 1)]);
        break;
      }
      case '--png':
        opts.png = true;
        break;
      case '--dump-text':
        opts.dumpText = true;
        break;
      case '--no-mock':
        opts.noMock = true;
        break;
      case '--mock': {
        const pair = value();
        const eq = pair.indexOf('=');
        if (eq <= 0) throw new Error('--mock 需要 tool=path/to/data.json 形式');
        opts.mock.set(pair.slice(0, eq), path.resolve(pair.slice(eq + 1)));
        break;
      }
      case '-h':
      case '--help':
        console.log(HELP);
        process.exit(0);
        break;
      default:
        throw new Error(`未知参数 ${arg}\n\n${HELP}`);
    }
  }
  if (!['light', 'dark', 'both'].includes(opts.theme)) {
    throw new Error('--theme 仅支持 light / dark / both');
  }
  return opts;
}

/* ------------------------------------------------------------------ */
/* Browser                                                             */
/* ------------------------------------------------------------------ */
function detectChrome(explicit) {
  const which = (bin) => {
    try {
      return execFileSync('which', [bin], { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
    } catch {
      return '';
    }
  };
  const candidates = [explicit, process.env.CHROME_PATH].filter(Boolean);
  if (process.platform === 'darwin') {
    for (const app of ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser', 'Arc']) {
      candidates.push(`/Applications/${app}.app/Contents/MacOS/${app}`);
      candidates.push(`${process.env.HOME}/Applications/${app}.app/Contents/MacOS/${app}`);
    }
  } else if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    );
  } else {
    for (const bin of [
      'google-chrome',
      'google-chrome-stable',
      'chromium',
      'chromium-browser',
      'microsoft-edge',
    ]) {
      candidates.push(which(bin));
    }
  }
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, { timeout = 20000, interval = 100, label = 'condition' } = {}) {
  const startedAt = Date.now();
  for (;;) {
    const value = await fn().catch(() => null);
    if (value) return value;
    if (Date.now() - startedAt > timeout) throw new Error(`等待超时: ${label}`);
    await sleep(interval);
  }
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    ws.addEventListener('message', (ev) => {
      const raw = typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8');
      const msg = JSON.parse(raw);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${msg.error.message} (code ${msg.error.code})`));
        else p.resolve(msg.result);
        return;
      }
      for (const handler of this.handlers.get(msg.method) ?? []) handler(msg.params);
    });
    const failAll = (reason) => {
      for (const p of this.pending.values()) p.reject(new Error(`DevTools 连接中断: ${reason}`));
      this.pending.clear();
    };
    ws.addEventListener('close', (ev) => failAll(`socket closed (code ${ev.code})`));
    ws.addEventListener('error', () => failAll('socket error'));
  }
  send(method, params = {}) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(handler);
  }
  waitForEvent(method, timeout = 20000) {
    return new Promise((resolve, reject) => {
      const handler = (params) => {
        clearTimeout(timer);
        this.handlers.set(
          method,
          (this.handlers.get(method) ?? []).filter((h) => h !== handler),
        );
        resolve(params);
      };
      const timer = setTimeout(() => {
        this.handlers.set(
          method,
          (this.handlers.get(method) ?? []).filter((h) => h !== handler),
        );
        reject(new Error(`等待事件超时: ${method}`));
      }, timeout);
      this.on(method, handler);
    });
  }
}

async function connectCdp(port) {
  const target = await waitFor(
    async () => {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      return list.find((t) => t.type === 'page') ?? null;
    },
    { timeout: 15000, label: 'Chrome DevTools 端点' },
  );
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('无法连接 Chrome DevTools WebSocket')), {
      once: true,
    });
  });
  return new Cdp(ws);
}

/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/* Demo datasets (privacy-safe defaults for environment-revealing data) */
/* ------------------------------------------------------------------ */
const DEMO_HOME = '/Users/developer';
const DEMO_PROJECT = `${DEMO_HOME}/Projects/geminidesk-mcp`;
const DEMO_NODE = 'v22.14.0';
const pad2 = (n) => String(n).padStart(2, '0');

/** 生成与 runtimeLogger 显示格式一致的运行日志条目（固定演示时间戳， newest last） */
function makeLogEntries(lines) {
  const start = new Date(2026, 11, 2, 9, 41, 5, 102).getTime();
  return lines.map(([level, tag, message], i) => {
    const ts = new Date(start + i * 1737);
    const local = `${ts.getFullYear()}-${pad2(ts.getMonth() + 1)}-${pad2(ts.getDate())} ${pad2(ts.getHours())}:${pad2(ts.getMinutes())}:${pad2(ts.getSeconds())}.${String(ts.getMilliseconds()).padStart(3, '0')}`;
    return {
      id: `demo-log-${i}`,
      seq: 1000 + i,
      timestamp: ts.toISOString(),
      level,
      tag,
      message,
      line: `[${local}] [${level.toUpperCase().padEnd(5, ' ')}] [${tag}] ${message}`,
    };
  });
}

/** 生成审计记录与统计（newest first，与 AuditLogger.list 的顺序一致） */
function makeAuditEntries() {
  const start = new Date(2026, 11, 2, 9, 38, 12, 0).getTime();
  const rows = [
    [
      'ui',
      'exec',
      'terminal_exec',
      { command: 'git status -sb && ls -la && node -v', cwd: DEMO_PROJECT },
      true,
      72,
    ],
    ['mcp', 'read', 'fs_disk_usage', { path: '.' }, true, 219],
    ['mcp', 'read', 'terminal_env_info', {}, true, 5],
    ['mcp', 'read', 'fs_outline', { path: `${DEMO_PROJECT}/src/server.ts` }, true, 4],
    [
      'mcp',
      'write',
      'fs_edit_file',
      { path: `${DEMO_PROJECT}/web/src/views/OpsView.tsx`, replaceAll: false },
      true,
      9,
    ],
    [
      'mcp',
      'read',
      'fs_read_lines',
      { path: `${DEMO_PROJECT}/src/index.ts`, startLine: 438, endLine: 461 },
      true,
      2,
    ],
    [
      'mcp',
      'exec',
      'terminal_exec',
      { command: 'npm run typecheck', cwd: DEMO_PROJECT },
      true,
      4830,
    ],
    ['mcp', 'read', 'git_status', { repoPath: DEMO_PROJECT }, true, 41],
    [
      'mcp',
      'write',
      'git_commit',
      { repoPath: DEMO_PROJECT, message: 'feat(web): add screenshot gallery', addAll: true },
      true,
      362,
    ],
    [
      'mcp',
      'read',
      'mysql_query',
      { profile: '本地开发库', sql: 'SELECT COUNT(*) AS total FROM users' },
      true,
      18,
    ],
    ['ui', 'control', 'services_control_dev', { action: 'restart', service: 'redis' }, true, 1203],
    [
      'mcp',
      'read',
      'fs_search_content',
      { query: 'verifyAuthToken', path: DEMO_PROJECT },
      true,
      63,
    ],
    [
      'mcp',
      'exec',
      'terminal_exec',
      { command: 'npm run build', cwd: DEMO_PROJECT },
      false,
      60000,
      'Command timed out after 60000ms',
    ],
    [
      'ui',
      'delete',
      'logs_cleanup',
      { olderThanDays: 30, directory: `${DEMO_HOME}/Library/Logs` },
      true,
      145,
    ],
    ['mcp', 'read', 'services_list_ports', {}, true, 46],
    ['ui', 'control', 'system_update_policy', { accessMode: 'restricted' }, true, 1],
  ];
  const byCategory = { read: 0, write: 0, delete: 0, exec: 0, control: 0 };
  const bySource = { mcp: 0, ui: 0 };
  let successCount = 0;
  let errorCount = 0;
  let totalDuration = 0;
  const entries = rows
    .map(([source, category, action, args, success, durationMs, error], i) => {
      const ts = new Date(start + i * 4721);
      byCategory[category] += 1;
      bySource[source] += 1;
      totalDuration += durationMs;
      if (success) successCount += 1;
      else errorCount += 1;
      const entry = {
        id: 1000 + i,
        timestamp: ts.toISOString(),
        source,
        category,
        action,
        argsSummary: JSON.stringify(args),
        success,
        durationMs,
      };
      if (error) entry.error = error;
      return entry;
    })
    .reverse();
  const stats = {
    total: rows.length,
    successCount,
    errorCount,
    avgDurationMs: Math.round(totalDuration / rows.length),
    byCategory,
    bySource,
    logFile: {
      path: `${DEMO_HOME}/.local-system-mcp/logs/mcp-audit.jsonl`,
      exists: true,
      sizeBytes: 48213,
    },
  };
  return { stats, entries };
}

const DEMO_TERMINAL_OUTPUT = [
  'total 384',
  'drwxr-xr-x@  21 developer  staff    672 Dec  2 09:38 .',
  'drwxr-xr-x@   4 developer  staff    128 Nov 28 14:05 ..',
  '-rw-r--r--@   1 developer  staff    310 Nov 28 14:02 .gitignore',
  '-rw-r--r--@   1 developer  staff    605 Nov 28 14:02 .gitmessage',
  'drwxr-xr-x@   5 developer  staff    160 Nov 28 14:04 .husky',
  '-rw-r--r--@   1 developer  staff    684 Nov 28 14:02 .prettierrc.json',
  '-rw-r--r--@   1 developer  staff   1084 Nov 28 14:02 LICENSE',
  '-rw-r--r--@   1 developer  staff  49296 Dec  2 09:40 README.md',
  '-rw-r--r--@   1 developer  staff   2988 Dec  2 09:36 package.json',
  'drwxr-xr-x@  12 developer  staff    384 Dec  2 09:38 dist',
  'drwxr-xr-x@   8 developer  staff    256 Dec  2 09:31 docs',
  'drwxr-xr-x@   7 developer  staff    224 Nov 30 10:12 src',
  'drwxr-xr-x@   6 developer  staff    192 Dec  1 16:40 web',
  DEMO_NODE,
].join('\n');

/**
 * 构建全部演示数据。json 为按「工具名 / 请求路径」索引的 JSON 响应替换表；
 * logSnapshot 替换运行日志 SSE 的首帧；terminal 用于合成一条完整的终端 SSE 流。
 */
function buildDemoDatasets(hostname) {
  return {
    json: {
      services_list_system: {
        platform: 'darwin',
        source: 'launchctl list',
        totalMatched: 14,
        truncated: false,
        services: [
          { pid: 1, statusCode: 0, label: 'com.apple.launchd', running: true },
          { pid: 812, statusCode: 0, label: 'com.apple.cfprefsd.xpc.agent', running: true },
          { pid: 531, statusCode: 0, label: 'com.apple.Dock', running: true },
          { pid: 2201, statusCode: 0, label: 'com.apple.Finder', running: true },
          { pid: 948, statusCode: 0, label: 'com.apple.WindowServer', running: true },
          { pid: 3310, statusCode: 0, label: 'com.openssh.sshd', running: true },
          { pid: null, statusCode: 0, label: 'com.apple.screensharing', running: false },
          { pid: 712, statusCode: 0, label: 'homebrew.mxcl.redis', running: true },
          { pid: 1201, statusCode: 0, label: 'homebrew.mxcl.postgresql@16', running: true },
          { pid: null, statusCode: 0, label: 'homebrew.mxcl.mysql', running: false },
          { pid: 1204, statusCode: 0, label: 'homebrew.mxcl.nginx', running: true },
          { pid: 4510, statusCode: 0, label: 'com.docker.helper', running: true },
          { pid: null, statusCode: 0, label: 'com.cloudflare.cloudflared', running: false },
          { pid: 8860, statusCode: 0, label: 'application.com.docker.docker', running: true },
        ],
      },
      services_list_ports: {
        totalMatched: 12,
        truncated: false,
        ports: [
          {
            command: 'node',
            pid: 4821,
            user: 'developer',
            protocol: 'TCP',
            address: '127.0.0.1:3000',
            state: 'LISTEN',
          },
          {
            command: 'redis-ser',
            pid: 712,
            user: 'developer',
            protocol: 'TCP',
            address: '127.0.0.1:6379',
            state: 'LISTEN',
          },
          {
            command: 'postgres',
            pid: 1201,
            user: 'developer',
            protocol: 'TCP',
            address: '127.0.0.1:5432',
            state: 'LISTEN',
          },
          {
            command: 'nginx',
            pid: 1204,
            user: 'root',
            protocol: 'TCP',
            address: '*:8080',
            state: 'LISTEN',
          },
          {
            command: 'com.docke',
            pid: 4510,
            user: 'developer',
            protocol: 'TCP',
            address: '127.0.0.1:2375',
            state: 'LISTEN',
          },
          {
            command: 'mysqld',
            pid: 1532,
            user: '_mysql',
            protocol: 'TCP',
            address: '*:3306',
            state: 'LISTEN',
          },
          {
            command: 'Code',
            pid: 6620,
            user: 'developer',
            protocol: 'TCP',
            address: '127.0.0.1:5173',
            state: 'LISTEN',
          },
          {
            command: 'cloudflar',
            pid: 7011,
            user: 'developer',
            protocol: 'TCP',
            address: '127.0.0.1:54321',
            state: 'LISTEN',
          },
          {
            command: 'ControlCe',
            pid: 700,
            user: 'developer',
            protocol: 'TCP',
            address: '*:7000',
            state: 'LISTEN',
          },
          {
            command: 'sharingd',
            pid: 756,
            user: 'developer',
            protocol: 'TCP',
            address: '*:50806',
            state: 'LISTEN',
          },
          {
            command: 'rapportd',
            pid: 778,
            user: 'developer',
            protocol: 'UDP',
            address: '*:3722',
            state: '',
          },
          {
            command: 'identitys',
            pid: 695,
            user: 'developer',
            protocol: 'UDP',
            address: '*:*',
            state: '',
          },
        ],
      },
      terminal_env_info: {
        platform: 'darwin',
        release: '24.1.0',
        arch: 'arm64',
        hostname,
        user: { username: 'developer', uid: 501, gid: 20, homedir: DEMO_HOME, shell: '/bin/zsh' },
        memory: { totalBytes: 17179869184, freeBytes: 8053063680 },
        cpus: 10,
        cpuModel: 'Apple M2 Pro',
        loadAvg: [1.86, 2.14, 1.97],
        uptimeSeconds: 5 * 3600 + 32 * 60,
        process: { pid: 4821, nodeVersion: DEMO_NODE, cwd: DEMO_PROJECT },
      },
      fs_disk_usage: {
        path: DEMO_PROJECT,
        partition: {
          totalBytes: 500107862016,
          freeBytes: 209876543488,
          availableBytes: 209876543488,
          usedPercent: 58,
        },
        directorySummary: {
          fileCount: 126,
          dirCount: 24,
          totalSizeBytes: 54525952,
          truncated: false,
        },
      },
      git_status: {
        repoPath: DEMO_PROJECT,
        branch: 'main...origin/main',
        clean: false,
        changeCount: 3,
        changes: [
          { status: 'M', path: 'src/tools/services.ts' },
          { status: 'M', path: 'web/src/views/OpsView.tsx' },
          { status: '??', path: 'docs/screenshots/ops-services.webp' },
        ],
      },
      '/api/daemon/status': {
        daemon: {
          supported: true,
          label: 'com.local-system-mcp.server',
          installed: true,
          running: true,
          pid: 4821,
          plistPath: `${DEMO_HOME}/Library/LaunchAgents/com.local-system-mcp.server.plist`,
          configPath: `${DEMO_HOME}/.local-system-mcp/mcp-config.json`,
          stdoutLog: `${DEMO_HOME}/.local-system-mcp/logs/daemon.stdout.log`,
          stderrLog: `${DEMO_HOME}/.local-system-mcp/logs/daemon.stderr.log`,
        },
      },
      '/api/audit': makeAuditEntries(),
    },
    logSnapshot: makeLogEntries([
      [
        'info',
        'http',
        'Streamable HTTP listening on http://127.0.0.1:3000/mcp | SSE at http://127.0.0.1:3000/sse (accessMode=full, stateless=false)',
      ],
      ['info', 'ui', 'Web Console available at http://127.0.0.1:3000/'],
      [
        'info',
        'config',
        'Config reloaded from ~/.local-system-mcp/mcp-config.json (accessMode=full)',
      ],
      ['info', 'tool', 'mcp:fs_outline 完成 (4ms)'],
      ['info', 'tool', 'mcp:git_status 完成 (38ms)'],
      ['info', 'terminal', `[3f9c2a1e] 执行: npm run typecheck (cwd=${DEMO_PROJECT})`],
      ['info', 'terminal', '[3f9c2a1e] 结束 code=0 duration=4830ms'],
      ['info', 'tool', 'ui:services_list_ports 完成 (46ms)'],
      [
        'warn',
        'tool',
        'mcp:fs_read_file 失败 (2ms): Error: File exceeds maxReadBytes (10485760 bytes).',
      ],
      ['info', 'tool', 'mcp:mysql_query 完成 (18ms)'],
    ]),
    terminal: {
      cwd: DEMO_PROJECT,
      exitCode: 0,
      durationMs: 72,
      output: DEMO_TERMINAL_OUTPUT,
    },
  };
}
/* ------------------------------------------------------------------ */
/* Privacy shim (injected before any page script)                      */
/* ------------------------------------------------------------------ */
function buildShim(redactMap, theme, mockMap, logSnapshot, terminalDemo) {
  // String.raw 让下方正则中的反斜杠按字面量进入页面脚本，避免双层转义
  return String.raw`
(() => {
  const MAP = ${JSON.stringify(redactMap)};
  const MOCK = ${JSON.stringify(mockMap)};
  const THEME = ${JSON.stringify(theme)};
  const LOG_SNAPSHOT = ${JSON.stringify(logSnapshot)};
  const TERMINAL_DEMO = ${JSON.stringify(terminalDemo)};

  const redact = (s) => MAP.reduce((acc, [from, to]) => acc.split(from).join(to), s);
  const unredact = (s) => MAP.reduce((acc, [from, to]) => acc.split(to).join(from), s);
  const redactable = (ct) => Boolean(ct) && (ct.includes('json') || ct.startsWith('text/'));
  // host:port 形式的映射同时修正 JSON 中的数值型 "port" 字段（如 config.http.port）
  const PORT_MAP = MAP.map(([from, to]) => {
    const a = /^(.*):(\d+)$/.exec(from);
    const b = /^(.*):(\d+)$/.exec(to);
    return a && b && a[2] !== b[2] ? [a[2], b[2]] : null;
  }).filter(Boolean);
  const redactPorts = (text) =>
    PORT_MAP.reduce(
      (acc, [a, b]) => acc.replace(new RegExp('"port"\\s*:\\s*' + a + '\\b', 'g'), '"port":' + b),
      text,
    );
  // SSE 帧：event 与 data 行之间只隔一个换行，帧尾以空行（两个换行）结束
  const sseFrame = (event, data) => 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';

  // 演示数据：工具名映射到 /api/tools/<name>（替换 data）；以 / 开头的 key 直接匹配路径（替换整个响应）
  const resolveMock = (url) => {
    const u = new URL(url, location.origin);
    const tool = /^\/api\/tools\/([^/?#]+)/.exec(u.pathname);
    const key = tool ? tool[1] : u.pathname;
    return Object.prototype.hasOwnProperty.call(MOCK, key) ? [key, Boolean(tool)] : null;
  };

  // 合成终端流：不请求服务端，按 start → chunk×N → end 回放演示输出（仍走真实的 SSE 消费与 xterm 渲染）
  const syntheticTerminal = (init) => {
    let body = {};
    try { body = JSON.parse((init && init.body) || '{}'); } catch {}
    const runId = 'demo-run';
    const text = TERMINAL_DEMO.output;
    const size = Math.max(200, Math.ceil(text.length / 5));
    const pieces = [];
    for (let i = 0; i < text.length; i += size) pieces.push(text.slice(i, i + size));
    const encoder = new TextEncoder();
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const stream = new ReadableStream({
      async start(controller) {
        const meta = { runId, command: body.command || '', cwd: TERMINAL_DEMO.cwd };
        controller.enqueue(
          encoder.encode(sseFrame('start', { ...meta, startedAt: new Date().toISOString() })),
        );
        for (const piece of pieces) {
          await sleep(140);
          controller.enqueue(encoder.encode(sseFrame('chunk', { runId, stream: 'stdout', text: piece })));
        }
        await sleep(140);
        controller.enqueue(
          encoder.encode(
            sseFrame('end', {
              ...meta,
              exitCode: TERMINAL_DEMO.exitCode,
              signal: null,
              stdout: text,
              stderr: '',
              timedOut: false,
              truncated: false,
              durationMs: TERMINAL_DEMO.durationMs,
            }),
          ),
        );
        controller.close();
      },
    });
    return Promise.resolve(
      new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      }),
    );
  };

  // 流式文本（SSE）处理：可替换运行日志首帧 snapshot；末尾若刚好是敏感词前缀则先扣留，待下一块补齐
  const streamRedactor = (url) => {
    let carry = '';
    let pending = '';
    let replaceSnapshot = Array.isArray(LOG_SNAPSHOT) && /\/api\/logs\/stream/.test(url);
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    return new TransformStream({
      transform(chunk, controller) {
        let text = carry + decoder.decode(chunk, { stream: true });
        carry = '';
        if (replaceSnapshot) {
          pending += text;
          text = '';
          const idx = pending.indexOf('\n\n');
          if (idx === -1) return;
          replaceSnapshot = false;
          text = pending.slice(idx + 2);
          pending = '';
          controller.enqueue(encoder.encode(sseFrame('snapshot', { entries: LOG_SNAPSHOT })));
        }
        outer: for (const [from] of MAP) {
          for (let k = from.length - 1; k > 0; k -= 1) {
            if (text.endsWith(from.slice(0, k))) {
              carry = text.slice(-k);
              text = text.slice(0, -k);
              break outer;
            }
          }
        }
        controller.enqueue(encoder.encode(redact(text)));
      },
      flush(controller) {
        if (carry) controller.enqueue(encoder.encode(redact(carry)));
      },
    });
  };

  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    if (init && typeof init.body === 'string') init = { ...init, body: unredact(init.body) };
    const url = input instanceof Request ? input.url : String(input);
    if (TERMINAL_DEMO && /\/api\/terminal\/stream/.test(url)) return syntheticTerminal(init);
    const res = await nativeFetch(input, init);
    const ct = res.headers.get('content-type') || '';
    const headers = new Headers(res.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    if (ct.includes('text/event-stream') && res.body) {
      return new Response(res.body.pipeThrough(streamRedactor(url)), {
        status: res.status,
        statusText: res.statusText,
        headers,
      });
    }
    if (!redactable(ct)) return res;
    let text = redact(await res.text());
    if (ct.includes('json')) {
      text = redactPorts(text);
      const hit = resolveMock(url);
      if (hit) {
        const [key, isTool] = hit;
        try {
          if (isTool) {
            const payload = JSON.parse(text);
            if (payload && payload.ok) {
              payload.data = MOCK[key];
              text = JSON.stringify(payload);
            }
          } else {
            text = JSON.stringify({ ok: true, ...MOCK[key] });
          }
        } catch {}
      }
    }
    return new Response(text, { status: res.status, statusText: res.statusText, headers });
  };

  if (THEME) {
    try { localStorage.setItem('color-scheme', THEME); } catch {}
  }
})();
`;
}
/* ------------------------------------------------------------------ */
/* Page helpers                                                        */
/* ------------------------------------------------------------------ */
const PAGE_HELPERS = String.raw`
function norm(s) { return (s || '').replace(/\s+/g, ' ').trim(); }
window.__shot = {
  clickNav: (title) => {
    const btn = document.querySelector('aside nav[aria-label="主导航"] button[title="' + title + '"]');
    if (!btn) return false;
    btn.click();
    return true;
  },
  clickText: (selector, text) => {
    const el = [...document.querySelectorAll(selector)].find((e) => norm(e.textContent).startsWith(text));
    if (!el) return false;
    el.click();
    return true;
  },
  clickRow: (name) => {
    const el = [...document.querySelectorAll('main table tbody tr td button')].find(
      (e) => norm(e.textContent) === name,
    );
    if (!el) return false;
    el.click();
    return true;
  },
  setInput: (selector, value) => {
    const el = document.querySelector(selector);
    if (!el) return false;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  },
  submit: (selector) => {
    const form = document.querySelector(selector);
    if (!form) return false;
    form.requestSubmit();
    return true;
  },
  fontsReady: () => document.fonts.ready.then(() => true),
};
`;

async function evalJs(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    const detail = res.exceptionDetails.exception?.description ?? res.exceptionDetails.text;
    throw new Error(`页面脚本执行失败: ${detail}`);
  }
  return res.result.value;
}

function createNetworkIdleTracker(cdp) {
  let inFlight = 0;
  const failedIds = new Set();
  const isStream = (url) => /\/(logs|terminal)\/stream/.test(url);
  cdp.on('Network.requestWillBeSent', (p) => {
    if (!isStream(p.request.url)) inFlight += 1;
  });
  const done = (p) => {
    if (!failedIds.has(p.requestId)) {
      failedIds.add(p.requestId);
      inFlight = Math.max(0, inFlight - 1);
    }
  };
  cdp.on('Network.loadingFinished', done);
  cdp.on('Network.loadingFailed', done);
  return async (quietMs = 600, timeout = 20000) => {
    const startedAt = Date.now();
    let quietSince = 0;
    for (;;) {
      if (inFlight === 0) {
        if (!quietSince) quietSince = Date.now();
        if (Date.now() - quietSince >= quietMs) return;
      } else quietSince = 0;
      if (Date.now() - startedAt > timeout) return;
      await sleep(100);
    }
  };
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */
const NAV = {
  overview: '系统总览',
  files: '文件管理',
  terminal: '流式终端',
  ops: '运维服务',
  logs: '日志审计',
  config: '软件配置',
  settings: '接入设置',
};

const step = {
  /** 点击分段标签（SegmentedTabs）按钮 */
  tab: (label) => async (ctx) => {
    const ok = await evalJs(
      ctx.cdp,
      `window.__shot.clickText('main button', ${JSON.stringify(label)})`,
    );
    if (!ok) throw new Error(`找不到分段标签: ${label}`);
    await ctx.networkIdle();
  },
  /** 点击文件列表中的某一行（目录则进入，文件则打开编辑器） */
  row: (name) => async (ctx) => {
    const ok = await evalJs(ctx.cdp, `window.__shot.clickRow(${JSON.stringify(name)})`);
    if (!ok) throw new Error(`找不到文件行: ${name}`);
    await ctx.networkIdle();
  },
  /** 在流式终端中执行一条命令并等待输出结束 */
  command: (cmd) => async (ctx) => {
    const ok = await evalJs(
      ctx.cdp,
      `window.__shot.setInput('main form input[type="text"]', ${JSON.stringify(cmd)})`,
    );
    if (!ok) throw new Error('找不到终端命令输入框');
    await evalJs(ctx.cdp, `window.__shot.submit('main form')`);
    await waitFor(
      () =>
        evalJs(
          ctx.cdp,
          `Boolean(document.querySelector('main form button[type="submit"]')) && !document.querySelector('main form button[type="submit"]').disabled`,
        ),
      { label: '终端命令执行完成' },
    );
    await ctx.networkIdle(400);
    await sleep(500);
  },
  /** 按文本点击任意元素 */
  click: (selector, text) => async (ctx) => {
    const ok = await evalJs(
      ctx.cdp,
      `window.__shot.clickText(${JSON.stringify(selector)}, ${JSON.stringify(text ?? '')})`,
    );
    if (!ok) throw new Error(`找不到可点击元素: ${selector} ${text ?? ''}`);
    await ctx.networkIdle();
  },
  wait: (ms) => async () => sleep(ms),
  /** 打开移动端抽屉导航 */
  menu: () => async (ctx) => {
    await evalJs(ctx.cdp, `document.querySelector('button[aria-label="切换导航栏"]').click()`);
    await sleep(350);
  },
};

const SCENARIOS = [
  { name: 'overview', nav: NAV.overview, settle: 1800 },
  { name: 'files', nav: NAV.files },
  {
    name: 'files-editor',
    nav: NAV.files,
    steps: [step.row('src'), step.row('server.ts'), step.click('button', '提取代码骨架')],
    settle: 700,
  },
  {
    name: 'terminal',
    nav: NAV.terminal,
    steps: [step.command('git status -sb && ls -la && node -v')],
    settle: 600,
  },
  { name: 'ops-services', nav: NAV.ops, settle: 1500 },
  {
    name: 'ops-git',
    nav: NAV.ops,
    steps: [step.tab('Git 快捷管理'), step.click('main button', '状态 (Status)')],
    settle: 900,
  },
  { name: 'ops-mysql', nav: NAV.ops, steps: [step.tab('MySQL 数据库')], settle: 600 },
  { name: 'logs-live', nav: NAV.logs, settle: 900 },
  { name: 'logs-audit', nav: NAV.logs, steps: [step.tab('操作审计记录')], settle: 700 },
  { name: 'config-mysql', nav: NAV.config, settle: 600 },
  { name: 'config-runtime', nav: NAV.config, steps: [step.tab('终端 / 文件 / 审计')], settle: 600 },
  { name: 'settings-cloud', nav: NAV.settings, settle: 900 },
  {
    name: 'settings-tools',
    nav: NAV.settings,
    steps: [step.tab('协议自检与工具调试'), step.click('main button', '执行工具')],
    settle: 700,
  },
];

const DARK_SCENARIOS = new Set(['overview', 'files', 'terminal', 'logs-live', 'settings-tools']);
const MOBILE_SCENARIOS = [
  { name: 'mobile-overview', nav: NAV.overview, settle: 1800 },
  { name: 'mobile-nav', nav: NAV.overview, steps: [step.menu()], settle: 500 },
];

/* ------------------------------------------------------------------ */
/* Capture                                                             */
/* ------------------------------------------------------------------ */
async function setViewport(cdp, { width, height, scale, mobile = false }) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: scale,
    mobile,
    screenWidth: width,
    screenHeight: height,
  });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
}

async function screenshot(cdp, opts, name) {
  const shot = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
    fromSurface: true,
  });
  if (opts.png) {
    fs.writeFileSync(path.join(opts.out, `${name}.png`), Buffer.from(shot.data, 'base64'));
  }
  // 利用页面内 Canvas 把 2x/3x 原图等比缩小到目标宽度并编码为 WebP
  const webp = await evalJs(
    cdp,
    `(async () => {
      const img = new Image();
      img.src = 'data:image/png;base64,${shot.data}';
      await img.decode();
      const ratio = Math.min(1, ${opts.width} / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * ratio);
      canvas.height = Math.round(img.height * ratio);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/webp', ${opts.quality}).split(',')[1];
    })()`,
  );
  const file = path.join(opts.out, `${name}.webp`);
  fs.writeFileSync(file, Buffer.from(webp, 'base64'));
  return { file, bytes: fs.statSync(file).size };
}

async function runScenario(cdp, opts, ctx, scenario) {
  process.stdout.write(`  · ${scenario.name}${ctx.suffix} …`);
  await cdp.send('Page.navigate', { url: `${opts.baseUrl}/` });
  await cdp.waitForEvent('Page.loadEventFired', 15000);
  await ctx.networkIdle();
  const navSelector = `aside nav[aria-label="主导航"] button[title="${scenario.nav}"]`;
  await waitFor(
    () => evalJs(cdp, `Boolean(document.querySelector(${JSON.stringify(navSelector)}))`),
    {
      label: '控制台侧边栏',
    },
  );
  const clicked = await evalJs(cdp, `window.__shot.clickNav(${JSON.stringify(scenario.nav)})`);
  if (!clicked) throw new Error(`找不到导航项: ${scenario.nav}`);
  await ctx.networkIdle();
  for (const run of scenario.steps ?? []) await run(ctx);
  await ctx.networkIdle(400);
  await sleep(scenario.settle ?? 600);
  await evalJs(cdp, 'window.__shot.fontsReady()');

  // 隐私守卫：截图前检查页面可见文本与 HTML 中是否仍残留真实用户名 / 主机名
  const visibleText = await evalJs(cdp, 'document.body.innerText');
  const html = await evalJs(cdp, 'document.documentElement.outerHTML');
  const leaks = ctx.redactMap.filter(([from]) => visibleText.includes(from) || html.includes(from));
  if (leaks.length) {
    ctx.leaks.push(`${scenario.name}${ctx.suffix}: ${leaks.map(([from]) => from).join(', ')}`);
    console.warn(`\n  ⚠ 检测到未脱敏内容: ${leaks.map(([from]) => from).join(', ')}`);
  }

  const result = await screenshot(cdp, opts, `${scenario.name}${ctx.suffix}`);
  if (opts.dumpText) {
    fs.writeFileSync(path.join(opts.out, `${scenario.name}${ctx.suffix}.txt`), visibleText);
  }
  const shown = result.file.startsWith(REPO_ROOT)
    ? path.relative(REPO_ROOT, result.file)
    : result.file;
  console.log(`${(result.bytes / 1024).toFixed(0).padStart(4)} KB  ${shown}`);
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const chrome = detectChrome(opts.chrome);
  if (!chrome) throw new Error('未找到 Chrome / Edge / Chromium，请使用 --chrome 指定路径');

  fs.mkdirSync(opts.out, { recursive: true });

  // 默认脱敏：本机用户名、主机名与项目目录结构（可用 --redact 覆盖或追加）
  const redactMap = [...opts.redact];
  const userName = os.userInfo().username;
  const hostName = os.hostname();
  if (userName && !redactMap.some(([from]) => from === userName)) {
    redactMap.push([userName, 'developer']);
  }
  const hostAlias =
    redactMap.find(([from]) => from === hostName)?.[1] ??
    (hostName ? ['dev-machine', ...hostName.split('.').slice(1)].join('.') : 'dev-machine.local');
  if (hostName && !redactMap.some(([from]) => from === hostName)) {
    redactMap.push([hostName, hostAlias]);
  }
  // 控制台处处会显示项目根目录，默认映射为中性的 ~/Projects/<仓库目录名>
  if (!redactMap.some(([from]) => from === REPO_ROOT)) {
    redactMap.push([REPO_ROOT, `${DEMO_HOME}/Projects/${path.basename(REPO_ROOT)}`]);
  }
  // 先替换更长的词，避免用户名是主机名子串时被提前拆分
  redactMap.sort((a, b) => b[0].length - a[0].length);

  // 演示数据：环境相关面板（服务 / 端口 / 主机指标 / 磁盘 / 守护 / 审计 / 日志 / 终端输出 / Git 状态）全部替换
  const demo = opts.noMock ? null : buildDemoDatasets(hostAlias);
  const mockMap = {};
  if (demo) Object.assign(mockMap, demo.json);
  for (const [key, file] of opts.mock) {
    mockMap[key] = JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  const logSnapshot = demo ? demo.logSnapshot : null;
  const terminalDemo = demo ? demo.terminal : null;

  const port = await freePort();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'geminidesk-shots-'));
  const browser = spawn(
    chrome,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      '--remote-allow-origins=*',
      `--user-data-dir=${profileDir}`,
      `--window-size=${opts.width},${opts.height}`,
      '--force-device-scale-factor=1',
      '--force-color-profile=srgb',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--disable-crash-reporter',
      `--crash-dumps-dir=${profileDir}`,
      '--mute-audio',
      '--use-mock-keychain',
      '--lang=zh-CN',
      // 容器 / 受限沙箱环境中 Chrome 的 GPU 与网络子进程会反复崩溃，必须关闭浏览器沙箱与 GPU
      '--no-sandbox',
      '--disable-gpu',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let browserLog = '';
  browser.stderr.on('data', (chunk) => {
    browserLog += chunk.toString();
  });

  console.log(
    [
      `浏览器: ${chrome}`,
      `控制台: ${opts.baseUrl}`,
      `输出目录: ${opts.out}`,
      `脱敏映射: ${redactMap.map(([from]) => from).join(', ')} → 中性占位符`,
      '',
    ].join('\n'),
  );

  try {
    const cdp = await connectCdp(port);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

    const themes = opts.theme === 'both' ? ['light', 'dark'] : [opts.theme];
    const leaks = [];
    let shimId = null;
    for (const theme of themes) {
      if (shimId !== null) {
        await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: shimId });
      }
      const { identifier } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source:
          buildShim(redactMap, theme === 'dark' ? 'dark' : '', mockMap, logSnapshot, terminalDemo) +
          PAGE_HELPERS,
      });
      shimId = identifier;
      await setViewport(cdp, opts);
      const networkIdle = createNetworkIdleTracker(cdp);
      const suffix = theme === 'dark' ? '-dark' : '';
      console.log(
        `\n[${theme === 'dark' ? '深色' : '浅色'}主题 · 桌面 ${opts.width}×${opts.height} @${opts.scale}x]`,
      );
      for (const scenario of SCENARIOS) {
        if (opts.only && !opts.only.has(scenario.name)) continue;
        if (theme === 'dark' && !DARK_SCENARIOS.has(scenario.name)) continue;
        await runScenario(cdp, opts, { cdp, networkIdle, suffix, redactMap, leaks }, scenario);
      }
    }

    if (!opts.only || [...opts.only].some((n) => n.startsWith('mobile-'))) {
      // 移动端默认使用浅色主题（与 README 画廊保持一致）
      if (themes.includes('light')) {
        await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: shimId });
        const { identifier } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
          source: buildShim(redactMap, 'light', mockMap, logSnapshot, terminalDemo) + PAGE_HELPERS,
        });
        shimId = identifier;
      }
      const mobileOpts = { ...opts, width: 390, height: 844, scale: 3 };
      await setViewport(cdp, mobileOpts);
      const networkIdle = createNetworkIdleTracker(cdp);
      console.log('\n[移动端 390×844 @3x]');
      for (const scenario of MOBILE_SCENARIOS) {
        if (opts.only && !opts.only.has(scenario.name)) continue;
        await runScenario(
          cdp,
          mobileOpts,
          { cdp, networkIdle, suffix: '', redactMap, leaks },
          scenario,
        );
      }
    }

    await cdp.send('Browser.close').catch(() => {});
    if (leaks.length) {
      throw new Error(`以下截图残留未脱敏内容，请检查:\n  ${leaks.join('\n  ')}`);
    }
  } catch (err) {
    if (browserLog.trim()) {
      console.warn(`\n[chrome] ${browserLog.trim().split('\n').slice(-4).join('\n')}`);
    }
    throw err;
  } finally {
    browser.kill('SIGTERM');
    await new Promise((resolve) => {
      if (browser.exitCode !== null || browser.signalCode !== null) return resolve();
      browser.once('exit', resolve);
      setTimeout(resolve, 3000);
    });
    fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

main().catch((err) => {
  console.error(`\n✖ ${err.message}`);
  process.exit(1);
});
