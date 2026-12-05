import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileExistsSync, resolveExecutable } from '../config.js';
import { runProcess } from './exec.js';

export type TunnelMode = 'quick' | 'token' | 'ngrok' | 'tailscale';

export interface TunnelStatus {
  provider: 'cloudflared' | 'ngrok' | 'tailscale' | 'none';
  cloudflaredInstalled: boolean;
  cloudflaredPath: string | null;
  ngrokInstalled: boolean;
  tailscaleInstalled: boolean;
  running: boolean;
  connected: boolean;
  detached: boolean;
  mode: TunnelMode | null;
  publicUrl: string | null;
  pid: number | null;
  startedAt: string | null;
  recentLogs: string[];
  lastError: string | null;
}

interface PersistedTunnelState {
  pid: number | null;
  mode: TunnelMode;
  publicUrl: string | null;
  localPort: number;
  startedAt: string;
  logFile: string;
}

const LOG_DIR = path.join(os.homedir(), '.local-system-mcp', 'logs');
const STATE_FILE = path.join(LOG_DIR, 'tunnel-state.json');
const DETACHED_LOG_FILE = path.join(LOG_DIR, 'tunnel-daemon.log');

function isPidAlive(pid: number | null): boolean {
  if (!pid || !Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readTailLines(filePath: string, maxLines = 60): string[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const content = fs.readFileSync(filePath, 'utf8');
    return content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(-maxLines);
  } catch {
    return [];
  }
}

function extractCloudflareUrl(text: string): string | null {
  const m = text.match(/https:\/\/([a-zA-Z0-9-]+)\.trycloudflare\.com/);
  if (m && !['api', 'www'].includes(m[1].toLowerCase())) {
    return m[0];
  }
  return null;
}

function extractNgrokUrl(text: string): string | null {
  const m = text.match(/url=(https:\/\/[^\s"']+)/);
  if (m) return m[1];
  const m2 = text.match(/https:\/\/[a-zA-Z0-9.-]+\.ngrok(?:-free)?\.(?:app|io|dev)/);
  return m2 ? m2[0] : null;
}

export interface StartTunnelOptions {
  localPort: number;
  localHost?: string;
  mode: TunnelMode;
  cloudflareToken?: string;
  ngrokAuthToken?: string;
  ngrokDomain?: string;
  keepAliveOnRestart?: boolean;
  publicHealthUrl?: string;
  forceRestart?: boolean;
}

export class TunnelManager {
  private child: ChildProcess | null = null;
  private detachedPid: number | null = null;
  private mode: TunnelMode | null = null;
  private publicUrl: string | null = null;
  private connected = false;
  private startedAt: string | null = null;
  private recentLogs: string[] = [];
  private lastError: string | null = null;
  private lastStartOptions: StartTunnelOptions | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private watchdogBusy = false;
  private consecutiveHealthFailures = 0;
  private lastWatchdogTickAt = Date.now();
  private onWatchdogEvent?: (level: 'info' | 'warn', message: string) => void;

  setLogger(cb: (level: 'info' | 'warn', message: string) => void): void {
    this.onWatchdogEvent = cb;
  }

  private emitLog(level: 'info' | 'warn', message: string): void {
    this.onWatchdogEvent?.(level, message);
  }

  private normalizeHealthBaseUrl(raw?: string | null): string | null {
    const trimmed = raw?.trim().replace(/\/+$/, '');
    if (!trimmed || !/^https?:\/\//i.test(trimmed)) return null;
    try {
      return new URL(trimmed).origin;
    } catch {
      return null;
    }
  }

  async verifyTunnelAlive(
    rawPublicUrl?: string | null,
  ): Promise<{ alive: boolean; reason?: string }> {
    const base = this.normalizeHealthBaseUrl(rawPublicUrl || this.publicUrl);
    if (this.mode === 'quick' || this.mode === 'token') {
      try {
        const readyRes = await fetch('http://127.0.0.1:20241/ready', {
          signal: AbortSignal.timeout(2500),
        });
        if (!readyRes.ok) {
          return { alive: false, reason: `cloudflared /ready returned ${readyRes.status}` };
        }
      } catch {
        // Ignore if metrics port is unavailable or non-default; rely on public URL check below
      }
    }

    if (!base) return { alive: true };
    try {
      const res = await fetch(`${base}/health`, {
        signal: AbortSignal.timeout(6500),
      });
      if (res.status === 530 || res.status === 502 || res.status === 503 || res.status === 504) {
        return { alive: false, reason: `Public health check returned HTTP ${res.status}` };
      }
      return { alive: res.ok, reason: res.ok ? undefined : `HTTP ${res.status}` };
    } catch (err) {
      return {
        alive: false,
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  startWatchdog(): void {
    if (this.watchdogTimer) return;
    this.lastWatchdogTickAt = Date.now();
    this.watchdogTimer = setInterval(() => {
      void this.runWatchdogTick();
    }, 25_000);
    this.watchdogTimer.unref?.();
  }

  stopWatchdog(): void {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    this.consecutiveHealthFailures = 0;
  }

  private async runWatchdogTick(): Promise<void> {
    if (this.watchdogBusy || !this.lastStartOptions) return;
    this.watchdogBusy = true;
    const now = Date.now();
    const sleptAcrossWake = now - this.lastWatchdogTickAt > 45_000;
    this.lastWatchdogTickAt = now;

    try {
      if (sleptAcrossWake) {
        // Give macOS Wi-Fi / proxy a moment to settle after waking from sleep
        await new Promise((r) => setTimeout(r, 3000));
      }

      const opts = this.lastStartOptions;
      if (!opts) return;
      const status = this.getStatus();

      if (!status.running) {
        this.consecutiveHealthFailures = 0;
        this.emitLog('warn', `检测到隧道进程 (${opts.mode}) 已退出，正在自动拉起…`);
        await this.startTunnel({ ...opts, forceRestart: true });
        return;
      }

      const probeUrl = opts.publicHealthUrl || status.publicUrl;
      const check = await this.verifyTunnelAlive(probeUrl);
      if (check.alive) {
        this.consecutiveHealthFailures = 0;
        return;
      }

      this.consecutiveHealthFailures += 1;
      const isDefinitiveEdgeDrop = Boolean(check.reason?.includes('HTTP 530'));
      if (sleptAcrossWake || isDefinitiveEdgeDrop || this.consecutiveHealthFailures >= 2) {
        this.consecutiveHealthFailures = 0;
        this.emitLog(
          'warn',
          `隧道健康探活失败 (${check.reason || 'unreachable'})，正在自动重建连接以消除 Error 1033…`,
        );
        await this.startTunnel({ ...opts, forceRestart: true });
      }
    } catch (err) {
      this.emitLog(
        'warn',
        `隧道自动保活检查异常: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.watchdogBusy = false;
    }
  }

  private saveState(localPort: number): void {
    try {
      fs.mkdirSync(LOG_DIR, { recursive: true });
      if (!this.mode) return;
      const state: PersistedTunnelState = {
        pid: this.detachedPid ?? this.child?.pid ?? null,
        mode: this.mode,
        publicUrl: this.publicUrl,
        localPort,
        startedAt: this.startedAt ?? new Date().toISOString(),
        logFile: DETACHED_LOG_FILE,
      };
      fs.writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    } catch {
      // non-blocking
    }
  }

  private clearState(): void {
    try {
      if (fs.existsSync(STATE_FILE)) {
        fs.unlinkSync(STATE_FILE);
      }
    } catch {
      // ignore
    }
  }

  private readState(): PersistedTunnelState | null {
    try {
      if (!fs.existsSync(STATE_FILE)) return null;
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as PersistedTunnelState;
    } catch {
      return null;
    }
  }

  private pushLog(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    this.recentLogs.push(trimmed);
    if (this.recentLogs.length > 80) {
      this.recentLogs.shift();
    }
    const cfUrl = extractCloudflareUrl(trimmed);
    if (cfUrl) this.publicUrl = cfUrl;
    const ngUrl = extractNgrokUrl(trimmed);
    if (ngUrl) {
      this.publicUrl = ngUrl;
      this.connected = true;
    }
    if (trimmed.includes('Registered tunnel connection')) {
      this.connected = true;
      this.lastError = null;
    } else if (
      trimmed.includes('Lost connection with the edge') ||
      trimmed.includes('Connection terminated')
    ) {
      this.connected = false;
    }
    if (trimmed.includes('status 429')) {
      this.lastError =
        'Cloudflare 临时域名请求过于频繁 (HTTP 429)，请等待 1-2 分钟后重试或改用 ngrok / Tailscale / Zero Trust 固定隧道。';
    } else if (
      /provision.*failed|dial tcp|i\/o timeout/i.test(trimmed) ||
      (/ERR\s+failed/i.test(trimmed) && !/context canceled/i.test(trimmed))
    ) {
      this.lastError = trimmed;
    }
  }

  private findWinGetPackageExe(packagePrefix: string, exeName: string): string[] {
    if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return [];
    const packagesDir = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
    const results: string[] = [];
    try {
      for (const dir of fs.readdirSync(packagesDir)) {
        if (!dir.startsWith(packagePrefix)) continue;
        const direct = path.join(packagesDir, dir, exeName);
        if (fileExistsSync(direct)) results.push(direct);
      }
    } catch {
      // ignore missing WinGet Packages dir
    }
    return results;
  }

  getToolPaths() {
    const isWin = process.platform === 'win32';
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const cf = resolveExecutable(
      'cloudflared',
      isWin
        ? [
            path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe'),
            'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
            'C:\\Program Files\\cloudflared\\cloudflared.exe',
            ...this.findWinGetPackageExe('Cloudflare.cloudflared', 'cloudflared.exe'),
          ]
        : ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared'],
    );
    const ngrok = resolveExecutable(
      'ngrok',
      isWin
        ? [
            path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'ngrok.exe'),
            path.join(localAppData, 'ngrok', 'ngrok.exe'),
          ]
        : ['/opt/homebrew/bin/ngrok', '/usr/local/bin/ngrok'],
    );
    const tailscale = resolveExecutable(
      'tailscale',
      isWin
        ? ['C:\\Program Files\\Tailscale\\tailscale.exe']
        : [
            '/opt/homebrew/bin/tailscale',
            '/usr/local/bin/tailscale',
            '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
          ],
    );
    return {
      cloudflaredPath: path.isAbsolute(cf) ? cf : null,
      ngrokPath: path.isAbsolute(ngrok) ? ngrok : null,
      tailscalePath: path.isAbsolute(tailscale) ? tailscale : null,
    };
  }

  private getProviderName(): TunnelStatus['provider'] {
    if (this.mode === 'quick' || this.mode === 'token') return 'cloudflared';
    if (this.mode === 'ngrok') return 'ngrok';
    if (this.mode === 'tailscale') return 'tailscale';
    return 'none';
  }

  /**
   * 尝试接管上一次 MCP 重启前保留在后台的常驻隧道进程（不杀进程、不更换公网地址）
   */
  async restoreDetachedIfAlive(
    localPort: number,
    restoreOptions?: StartTunnelOptions,
  ): Promise<TunnelStatus | null> {
    const state = this.readState();
    if (!state || state.localPort !== localPort) {
      return null;
    }

    if (state.mode === 'tailscale') {
      const tsUrl = await this.probeTailscaleFunnelUrl();
      if (tsUrl) {
        this.mode = 'tailscale';
        this.publicUrl = tsUrl;
        this.connected = true;
        this.detachedPid = null;
        this.startedAt = state.startedAt;
        this.lastError = null;
        if (restoreOptions) {
          this.lastStartOptions = restoreOptions;
          this.startWatchdog();
        }
        return this.getStatus();
      }
      this.clearState();
      return null;
    }

    if (state.pid && isPidAlive(state.pid)) {
      this.mode = state.mode;
      this.detachedPid = state.pid;
      this.startedAt = state.startedAt;
      this.recentLogs = readTailLines(state.logFile || DETACHED_LOG_FILE, 60);
      this.publicUrl = state.publicUrl;
      if (!this.publicUrl && this.mode === 'quick') {
        for (const l of this.recentLogs) {
          const u = extractCloudflareUrl(l);
          if (u) this.publicUrl = u;
        }
      }
      if (!this.publicUrl && this.mode === 'ngrok') {
        this.publicUrl = await this.probeNgrokApiUrl();
      }
      this.connected = Boolean(
        this.publicUrl ||
        this.mode === 'token' ||
        this.recentLogs.some((l) => l.includes('Registered tunnel connection')),
      );
      this.lastError = null;

      // Verify the adopted detached tunnel isn't a stale zombie (e.g. Error 1033)
      const probeTarget = restoreOptions?.publicHealthUrl || this.publicUrl;
      if (probeTarget) {
        const health = await this.verifyTunnelAlive(probeTarget);
        if (!health.alive) {
          this.emitLog(
            'warn',
            `接管的隧道进程处于僵尸断连状态 (${health.reason || 'unreachable'})，将立即重建…`,
          );
          await this.stop();
          return null;
        }
      }

      if (restoreOptions) {
        this.lastStartOptions = restoreOptions;
        this.startWatchdog();
      }
      return this.getStatus();
    }

    this.clearState();
    return null;
  }

  getStatus(): TunnelStatus {
    const tools = this.getToolPaths();
    let running = false;
    let pid: number | null = null;
    let detached = false;

    if (this.mode === 'tailscale' && this.connected) {
      running = true;
      detached = true;
    } else if (this.child && !this.child.killed) {
      running = true;
      pid = this.child.pid ?? null;
    } else if (this.detachedPid && isPidAlive(this.detachedPid)) {
      running = true;
      pid = this.detachedPid;
      detached = true;
      this.recentLogs = readTailLines(DETACHED_LOG_FILE, 50);
    } else if (this.detachedPid) {
      // detached process died
      this.detachedPid = null;
      this.connected = false;
      this.publicUrl = null;
      this.mode = null;
      this.clearState();
    }

    return {
      provider: running ? this.getProviderName() : 'none',
      cloudflaredInstalled: Boolean(tools.cloudflaredPath),
      cloudflaredPath: tools.cloudflaredPath,
      ngrokInstalled: Boolean(tools.ngrokPath),
      tailscaleInstalled: Boolean(tools.tailscalePath),
      running,
      connected: running && this.connected,
      detached,
      mode: running ? this.mode : null,
      publicUrl: running ? this.publicUrl : null,
      pid,
      startedAt: running ? this.startedAt : null,
      recentLogs: [...this.recentLogs],
      lastError: this.lastError,
    };
  }

  async installCloudflared(): Promise<{ ok: boolean; output: string }> {
    if (process.platform === 'win32') {
      const wingetPath = resolveExecutable('winget');
      if (!path.isAbsolute(wingetPath)) {
        throw new Error(
          'winget is not available. Please install cloudflared manually from Cloudflare downloads.',
        );
      }
      const res = await runProcess(
        wingetPath,
        [
          'install',
          '--id',
          'Cloudflare.cloudflared',
          '-e',
          '--silent',
          '--disable-interactivity',
          '--accept-source-agreements',
          '--accept-package-agreements',
        ],
        { timeoutMs: 180_000, maxOutputBytes: 512 * 1024 },
      );
      const installedNow = Boolean(this.getToolPaths().cloudflaredPath);
      if (res.exitCode !== 0 && !installedNow) {
        throw new Error(
          res.stderr.trim() || res.stdout.trim() || `winget install failed (${res.exitCode})`,
        );
      }
      return {
        ok: true,
        output:
          [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n') ||
          'cloudflared is installed.',
      };
    }

    const brewPath = resolveExecutable('brew', ['/opt/homebrew/bin/brew', '/usr/local/bin/brew']);
    if (!path.isAbsolute(brewPath)) {
      throw new Error(
        'Homebrew is not installed. Install cloudflared manually from Cloudflare downloads.',
      );
    }
    const res = await runProcess(brewPath, ['install', 'cloudflared'], {
      timeoutMs: 180_000,
      maxOutputBytes: 512 * 1024,
    });
    if (res.exitCode !== 0) {
      throw new Error(
        res.stderr.trim() || res.stdout.trim() || `brew install failed (${res.exitCode})`,
      );
    }
    return {
      ok: true,
      output: [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n'),
    };
  }

  private async probeNgrokApiUrl(): Promise<string | null> {
    try {
      const res = await fetch('http://127.0.0.1:4040/api/tunnels', {
        signal: AbortSignal.timeout(2000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        tunnels?: Array<{ public_url?: string; proto?: string }>;
      };
      const httpsTunnel = data.tunnels?.find((t) => t.public_url?.startsWith('https://'));
      return httpsTunnel?.public_url || data.tunnels?.[0]?.public_url || null;
    } catch {
      return null;
    }
  }

  private async probeTailscaleFunnelUrl(): Promise<string | null> {
    const tools = this.getToolPaths();
    if (!tools.tailscalePath) return null;
    try {
      const res = await runProcess(tools.tailscalePath, ['status', '--json'], {
        timeoutMs: 6000,
        maxOutputBytes: 256 * 1024,
      });
      if (res.exitCode !== 0 || !res.stdout.trim()) return null;
      const json = JSON.parse(res.stdout) as { Self?: { DNSName?: string } };
      const dns = (json.Self?.DNSName || '').replace(/\.$/, '');
      if (!dns) return null;
      return `https://${dns}`;
    } catch {
      return null;
    }
  }

  private spawnDetachedProcess(binPath: string, args: string[]): number {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    // Truncate previous daemon log so we parse fresh URL & connection state
    fs.writeFileSync(DETACHED_LOG_FILE, '', 'utf8');
    const outFd = fs.openSync(DETACHED_LOG_FILE, 'a');
    const proc = spawn(binPath, args, {
      detached: true,
      stdio: ['ignore', outFd, outFd],
      windowsHide: true,
    });
    proc.unref();
    fs.closeSync(outFd);
    if (!proc.pid) {
      throw new Error(`无法启动独立隧道进程: ${binPath}`);
    }
    return proc.pid;
  }

  /**
   * 统一隧道启动入口：支持 cloudflared (quick/token)、ngrok (静态域名)、tailscale (Funnel)
   * 开启 keepAliveOnRestart 时以独立常驻进程运行，重启 MCP 服务不更换地址。
   */
  async startTunnel(options: StartTunnelOptions): Promise<TunnelStatus> {
    this.lastStartOptions = { ...options, forceRestart: false };
    this.startWatchdog();

    // 如果已有同模式常驻隧道存活，先做真实端到端探活，健康才复用，僵尸进程立即重建
    const current = this.getStatus();
    if (
      !options.forceRestart &&
      current.running &&
      current.mode === options.mode &&
      (current.publicUrl || current.mode === 'token')
    ) {
      const check = await this.verifyTunnelAlive(options.publicHealthUrl || current.publicUrl);
      if (check.alive) {
        return current;
      }
      this.emitLog(
        'warn',
        `现有隧道进程 (${current.pid ?? 'detached'}) 探活失败 (${check.reason || 'unreachable'})，正在自动重启…`,
      );
    }

    if (options.mode === 'ngrok') {
      return this.startNgrok({
        localPort: options.localPort,
        localHost: options.localHost,
        authToken: options.ngrokAuthToken,
        domain: options.ngrokDomain,
        keepAliveOnRestart: options.keepAliveOnRestart ?? true,
      });
    }

    if (options.mode === 'tailscale') {
      return this.startTailscaleFunnel(options.localPort);
    }

    return this.startCloudflared({
      localPort: options.localPort,
      localHost: options.localHost,
      mode: options.mode,
      token: options.cloudflareToken,
      keepAliveOnRestart: options.keepAliveOnRestart ?? true,
      publicHealthUrl: options.publicHealthUrl,
    });
  }

  async startNgrok(options: {
    localPort: number;
    localHost?: string;
    authToken?: string;
    domain?: string;
    keepAliveOnRestart?: boolean;
  }): Promise<TunnelStatus> {
    const tools = this.getToolPaths();
    if (!tools.ngrokPath) {
      throw new Error(
        '未检测到 ngrok。请先安装（macOS: brew install ngrok / Windows: winget install Ngrok.Ngrok）后重试。',
      );
    }

    await this.stop();
    const host = options.localHost === '0.0.0.0' ? '127.0.0.1' : (options.localHost ?? '127.0.0.1');
    const args = ['http', `${host}:${options.localPort}`, '--log=stdout'];
    const cleanDomain = (options.domain || '')
      .trim()
      .replace(/^https?:\/\//, '')
      .replace(/\/+$/, '');
    if (cleanDomain) {
      args.push(`--domain=${cleanDomain}`);
    }
    if (options.authToken && options.authToken.trim()) {
      args.push(`--authtoken=${options.authToken.trim()}`);
    }

    this.mode = 'ngrok';
    this.publicUrl = cleanDomain ? `https://${cleanDomain}` : null;
    this.connected = false;
    this.startedAt = new Date().toISOString();
    this.recentLogs = [];
    this.lastError = null;

    const pid = this.spawnDetachedProcess(tools.ngrokPath, args);
    this.detachedPid = pid;

    const deadline = Date.now() + 18_000;
    while (Date.now() < deadline && isPidAlive(pid)) {
      const apiUrl = await this.probeNgrokApiUrl();
      if (apiUrl) {
        this.publicUrl = apiUrl;
        this.connected = true;
        break;
      }
      this.recentLogs = readTailLines(DETACHED_LOG_FILE, 50);
      for (const l of this.recentLogs) {
        const u = extractNgrokUrl(l);
        if (u) {
          this.publicUrl = u;
          this.connected = true;
        }
        if (/ERR_NGROK|authentication failed|invalid authtoken/i.test(l)) {
          this.lastError = l;
        }
      }
      if (this.connected || this.lastError) break;
      await new Promise((r) => setTimeout(r, 400));
    }

    if (!isPidAlive(pid)) {
      this.recentLogs = readTailLines(DETACHED_LOG_FILE, 50);
      this.lastError =
        this.lastError ||
        this.recentLogs[this.recentLogs.length - 1] ||
        'ngrok 进程异常退出，请检查 Authtoken 与静态域名配置。';
      this.detachedPid = null;
      this.mode = null;
      this.connected = false;
      return this.getStatus();
    }

    if (options.keepAliveOnRestart !== false) {
      this.saveState(options.localPort);
    }
    return this.getStatus();
  }

  async startTailscaleFunnel(localPort: number): Promise<TunnelStatus> {
    const tools = this.getToolPaths();
    if (!tools.tailscalePath) {
      throw new Error('未检测到 Tailscale CLI。请先安装并登录 Tailscale，开启 Funnel 后重试。');
    }

    await this.stop();
    const res = await runProcess(tools.tailscalePath, ['funnel', '--bg', String(localPort)], {
      timeoutMs: 25_000,
      maxOutputBytes: 128 * 1024,
    });
    const combined = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n');
    this.recentLogs = combined.split(/\r?\n/).slice(-50);

    if (res.exitCode !== 0) {
      this.lastError = combined || `tailscale funnel 执行失败 (exitCode=${res.exitCode})`;
      throw new Error(this.lastError);
    }

    const url = await this.probeTailscaleFunnelUrl();
    if (!url) {
      this.lastError =
        'Tailscale Funnel 已启动，但未能读取到 *.ts.net 域名，请确认已登录 Tailscale。';
      throw new Error(this.lastError);
    }

    this.mode = 'tailscale';
    this.publicUrl = url;
    this.connected = true;
    this.detachedPid = null;
    this.startedAt = new Date().toISOString();
    this.lastError = null;
    this.saveState(localPort);
    return this.getStatus();
  }

  async startCloudflared(options: {
    localPort: number;
    localHost?: string;
    mode: 'quick' | 'token';
    token?: string;
    keepAliveOnRestart?: boolean;
    publicHealthUrl?: string;
  }): Promise<TunnelStatus> {
    const tools = this.getToolPaths();
    if (!tools.cloudflaredPath) {
      throw new Error(
        'cloudflared is not installed. Click "安装 cloudflared" or run "brew install cloudflared".',
      );
    }

    const host = options.localHost === '0.0.0.0' ? '127.0.0.1' : (options.localHost ?? '127.0.0.1');
    const args =
      options.mode === 'token'
        ? [
            'tunnel',
            '--no-autoupdate',
            '--protocol',
            'http2',
            '--edge-ip-version',
            '4',
            'run',
            '--token',
            options.token ?? '',
          ]
        : [
            'tunnel',
            '--no-autoupdate',
            '--protocol',
            'http2',
            '--edge-ip-version',
            '4',
            '--url',
            `http://${host}:${options.localPort}`,
          ];

    if (options.mode === 'token' && (!options.token || !options.token.trim())) {
      throw new Error('Cloudflare Tunnel Token is required for mode="token".');
    }

    const useDetached = options.keepAliveOnRestart !== false;

    const spawnOnce = async (): Promise<TunnelStatus> => {
      await this.stop();
      this.mode = options.mode;
      this.publicUrl =
        options.mode === 'token' ? this.normalizeHealthBaseUrl(options.publicHealthUrl) : null;
      this.connected = false;
      this.startedAt = new Date().toISOString();
      this.recentLogs = [];
      this.lastError = null;

      if (useDetached) {
        const pid = this.spawnDetachedProcess(tools.cloudflaredPath!, args);
        this.detachedPid = pid;

        const deadline = Date.now() + (options.mode === 'quick' ? 25_000 : 20_000);
        while (Date.now() < deadline && isPidAlive(pid)) {
          const lines = readTailLines(DETACHED_LOG_FILE, 80);
          this.recentLogs = [];
          for (const l of lines) this.pushLog(l);
          const ready =
            options.mode === 'quick' ? Boolean(this.publicUrl && this.connected) : this.connected;
          const errText = this.lastError as string | null;
          if (ready || errText?.includes('429')) break;
          await new Promise((r) => setTimeout(r, 300));
        }

        if (isPidAlive(pid)) {
          this.saveState(options.localPort);
        }
        return this.getStatus();
      }

      const proc = spawn(tools.cloudflaredPath!, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      this.child = proc;

      const handleData = (chunk: Buffer) => {
        for (const line of chunk.toString('utf8').split(/\r?\n/)) {
          this.pushLog(line);
        }
      };

      proc.stdout?.on('data', handleData);
      proc.stderr?.on('data', handleData);
      proc.on('error', (err) => {
        this.lastError = err.message;
      });
      proc.on('exit', (code, signal) => {
        if (this.child === proc) {
          this.child = null;
          this.connected = false;
          if (code !== 0 && code !== null && !this.lastError) {
            this.lastError = `cloudflared exited with code ${code} (${signal ?? 'none'})`;
          }
        }
      });

      const deadline = Date.now() + (options.mode === 'quick' ? 25_000 : 20_000);
      while (
        Date.now() < deadline &&
        !(options.mode === 'quick' ? this.publicUrl && this.connected : this.connected) &&
        this.child === proc
      ) {
        await new Promise((r) => setTimeout(r, 250));
      }

      return this.getStatus();
    };

    const first = await spawnOnce();
    const isRateLimited = Boolean(first.lastError?.includes('429'));
    if (options.mode === 'quick' && !first.running && !isRateLimited) {
      await new Promise((r) => setTimeout(r, 1500));
      return spawnOnce();
    }
    return first;
  }

  /**
   * 仅在 Node 进程退出时脱离隧道（不杀常驻进程、保留 tunnel-state.json 以便新进程秒接管）
   */
  detach(): void {
    this.stopWatchdog();
    this.child = null;
  }

  async stop(): Promise<TunnelStatus> {
    this.lastStartOptions = null;
    this.stopWatchdog();
    if (this.mode === 'tailscale') {
      const tools = this.getToolPaths();
      if (tools.tailscalePath) {
        await runProcess(tools.tailscalePath, ['funnel', '--https=443', 'off'], {
          timeoutMs: 8000,
          maxOutputBytes: 32 * 1024,
        }).catch(() => null);
      }
    }

    if (this.detachedPid && isPidAlive(this.detachedPid)) {
      const pid = this.detachedPid;
      if (process.platform === 'win32') {
        await runProcess('taskkill', ['/PID', String(pid), '/T', '/F'], {
          timeoutMs: 5000,
          maxOutputBytes: 16 * 1024,
        }).catch(() => {
          try {
            process.kill(pid);
          } catch {
            // ignore
          }
        });
      } else {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {
          // ignore
        }
        const deadline = Date.now() + 2000;
        while (Date.now() < deadline && isPidAlive(pid)) {
          await new Promise((r) => setTimeout(r, 100));
        }
        if (isPidAlive(pid)) {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {
            // ignore
          }
        }
      }
      this.detachedPid = null;
    }

    if (this.child) {
      const proc = this.child;
      this.child = null;
      if (process.platform === 'win32' && proc.pid) {
        await runProcess('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
          timeoutMs: 5000,
          maxOutputBytes: 16 * 1024,
        }).catch(() => {
          proc.kill();
        });
      } else {
        proc.kill('SIGTERM');
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            proc.kill('SIGKILL');
            resolve();
          }, 2000);
          proc.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
    }

    this.clearState();
    this.mode = null;
    this.publicUrl = null;
    this.connected = false;
    this.startedAt = null;
    return this.getStatus();
  }
}
