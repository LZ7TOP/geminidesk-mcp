import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { resolveExecutable } from '../config.js';
import { runProcess } from './exec.js';

export type TunnelMode = 'quick' | 'token';

export interface TunnelStatus {
  cloudflaredInstalled: boolean;
  cloudflaredPath: string | null;
  ngrokInstalled: boolean;
  tailscaleInstalled: boolean;
  running: boolean;
  connected: boolean;
  mode: TunnelMode | null;
  publicUrl: string | null;
  pid: number | null;
  startedAt: string | null;
  recentLogs: string[];
  lastError: string | null;
}

export class TunnelManager {
  private child: ChildProcess | null = null;
  private mode: TunnelMode | null = null;
  private publicUrl: string | null = null;
  private connected = false;
  private startedAt: string | null = null;
  private recentLogs: string[] = [];
  private lastError: string | null = null;

  private pushLog(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    this.recentLogs.push(trimmed);
    if (this.recentLogs.length > 80) {
      this.recentLogs.shift();
    }
    const urlMatch = trimmed.match(/https:\/\/([a-zA-Z0-9-]+)\.trycloudflare\.com/);
    if (urlMatch && !['api', 'www'].includes(urlMatch[1].toLowerCase())) {
      this.publicUrl = urlMatch[0];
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
        'Cloudflare 临时域名请求过于频繁 (HTTP 429)，请等待 1-2 分钟后重试或改用 Zero Trust 固定隧道 Token。';
    } else if (
      /provision.*failed|dial tcp|i\/o timeout/i.test(trimmed) ||
      (/ERR\s+failed/i.test(trimmed) && !/context canceled/i.test(trimmed))
    ) {
      this.lastError = trimmed;
    }
  }

  getToolPaths() {
    const isWin = process.platform === 'win32';
    const cf = resolveExecutable(
      'cloudflared',
      isWin
        ? [
            'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
            'C:\\Program Files\\cloudflared\\cloudflared.exe',
          ]
        : ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared'],
    );
    const ngrok = resolveExecutable(
      'ngrok',
      isWin ? [] : ['/opt/homebrew/bin/ngrok', '/usr/local/bin/ngrok'],
    );
    const tailscale = resolveExecutable(
      'tailscale',
      isWin
        ? ['C:\\Program Files\\Tailscale\\tailscale.exe']
        : ['/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale'],
    );
    return {
      cloudflaredPath: path.isAbsolute(cf) ? cf : null,
      ngrokPath: path.isAbsolute(ngrok) ? ngrok : null,
      tailscalePath: path.isAbsolute(tailscale) ? tailscale : null,
    };
  }

  getStatus(): TunnelStatus {
    const tools = this.getToolPaths();
    return {
      cloudflaredInstalled: Boolean(tools.cloudflaredPath),
      cloudflaredPath: tools.cloudflaredPath,
      ngrokInstalled: Boolean(tools.ngrokPath),
      tailscaleInstalled: Boolean(tools.tailscalePath),
      running: Boolean(this.child && !this.child.killed),
      connected: Boolean(this.child && !this.child.killed && this.connected),
      mode: this.mode,
      publicUrl: this.publicUrl,
      pid: this.child?.pid ?? null,
      startedAt: this.startedAt,
      recentLogs: [...this.recentLogs],
      lastError: this.lastError,
    };
  }

  async installCloudflared(): Promise<{ ok: boolean; output: string }> {
    if (process.platform === 'win32') {
      const wingetPath = resolveExecutable('winget');
      if (!path.isAbsolute(wingetPath)) {
        throw new Error(
          'winget is not available. Please install cloudflared manually via "winget install --id Cloudflare.cloudflared" or from Cloudflare downloads.',
        );
      }
      const res = await runProcess(
        wingetPath,
        [
          'install',
          '--id',
          'Cloudflare.cloudflared',
          '-e',
          '--accept-source-agreements',
          '--accept-package-agreements',
        ],
        {
          timeoutMs: 180_000,
          maxOutputBytes: 512 * 1024,
        },
      );
      if (res.exitCode !== 0) {
        throw new Error(
          res.stderr.trim() || res.stdout.trim() || `winget install failed (${res.exitCode})`,
        );
      }
      return {
        ok: true,
        output: [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n'),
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

  async startCloudflared(options: {
    localPort: number;
    localHost?: string;
    mode: TunnelMode;
    token?: string;
  }): Promise<TunnelStatus> {
    const tools = this.getToolPaths();
    if (!tools.cloudflaredPath) {
      throw new Error(
        'cloudflared is not installed. Click "安装 cloudflared" or run "brew install cloudflared".',
      );
    }

    const host = options.localHost === '0.0.0.0' ? '127.0.0.1' : (options.localHost ?? '127.0.0.1');
    // Use HTTP/2 over IPv4 TCP instead of QUIC/UDP so tunnels connect reliably behind VPNs/proxies/firewalls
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

    const spawnOnce = async (): Promise<TunnelStatus> => {
      await this.stop();
      this.mode = options.mode;
      this.publicUrl = null;
      this.connected = false;
      this.startedAt = new Date().toISOString();
      this.recentLogs = [];
      this.lastError = null;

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

      // Wait up to 25s for both the *.trycloudflare.com URL AND edge registration ("Registered tunnel connection")
      if (options.mode === 'quick') {
        const deadline = Date.now() + 25000;
        while (
          Date.now() < deadline &&
          !(this.publicUrl && this.connected) &&
          this.child === proc
        ) {
          await new Promise((r) => setTimeout(r, 250));
        }
      } else {
        const deadline = Date.now() + 20000;
        while (Date.now() < deadline && !this.connected && this.child === proc) {
          await new Promise((r) => setTimeout(r, 250));
        }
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

  async stop(): Promise<TunnelStatus> {
    if (this.child) {
      const proc = this.child;
      this.child = null;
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
    this.mode = null;
    this.publicUrl = null;
    this.connected = false;
    this.startedAt = null;
    return this.getStatus();
  }
}
