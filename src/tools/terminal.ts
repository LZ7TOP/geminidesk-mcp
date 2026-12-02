import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ConfigStore } from '../config.js';
import { runShellCommand } from '../utils/exec.js';
import {
  assertCommandAllowed,
  assertFeatureEnabled,
  formatErrorResult,
  formatJsonResult,
  resolveAuthorizedPath,
} from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

const execFileAsync = promisify(execFile);

let cachedSpecialFolders: { desktop: string; documents: string; downloads: string } | null = null;
async function getSpecialFolders(): Promise<{
  desktop: string;
  documents: string;
  downloads: string;
}> {
  if (cachedSpecialFolders) return cachedSpecialFolders;
  const home = os.homedir();
  const fallback = {
    desktop: path.join(home, 'Desktop'),
    documents: path.join(home, 'Documents'),
    downloads: path.join(home, 'Downloads'),
  };
  if (process.platform === 'win32') {
    try {
      const ps =
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; @{ desktop = [Environment]::GetFolderPath("Desktop"); documents = [Environment]::GetFolderPath("MyDocuments") } | ConvertTo-Json -Compress';
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', ps],
        { timeout: 3000 },
      );
      const parsed = JSON.parse(stdout.trim()) as { desktop?: string; documents?: string };
      cachedSpecialFolders = {
        desktop: parsed.desktop || fallback.desktop,
        documents: parsed.documents || fallback.documents,
        downloads: fallback.downloads,
      };
      return cachedSpecialFolders;
    } catch {
      // ignore and fall back
    }
  }
  cachedSpecialFolders = fallback;
  return cachedSpecialFolders;
}

/**
 * 估算「可立即分配」的内存：macOS 的 os.freemem() 只统计完全空闲页，忽略了可回收的
 * inactive / speculative 页，会导致控制台常年显示 95%+ 占用；Linux 同理需要读取 MemAvailable。
 */
async function getAvailableMemoryBytes(): Promise<number> {
  const fallback = os.freemem();
  try {
    if (process.platform === 'darwin') {
      const { stdout } = await execFileAsync('/usr/bin/vm_stat', [], { timeout: 1500 });
      const pageSize = Number(/page size of (\d+) bytes/.exec(stdout)?.[1] ?? 0);
      const pages = (label: string) =>
        Number(new RegExp(`Pages ${label}:[^\\d]*(\\d+)`).exec(stdout)?.[1] ?? 0);
      const reclaimable = pages('free') + pages('inactive') + pages('speculative');
      if (pageSize > 0 && reclaimable > 0) return reclaimable * pageSize;
    } else if (process.platform === 'linux') {
      const meminfo = await fs.readFile('/proc/meminfo', 'utf8');
      const availableKb = Number(/MemAvailable:\s*(\d+)/.exec(meminfo)?.[1] ?? 0);
      if (availableKb > 0) return availableKb * 1024;
    }
  } catch {
    // 读取失败时回退到 os.freemem()
  }
  return fallback;
}

async function sampleCpuUsagePercent(): Promise<number> {
  const snapshot = () => {
    const cpus = os.cpus();
    let idle = 0;
    let total = 0;
    for (const c of cpus) {
      idle += c.times.idle;
      total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
    }
    return { idle, total };
  };
  const a = snapshot();
  await new Promise((r) => setTimeout(r, 100));
  const b = snapshot();
  const totalDiff = b.total - a.total;
  const idleDiff = b.idle - a.idle;
  if (totalDiff <= 0) return 0;
  return Number(Math.max(0, Math.min(100, ((totalDiff - idleDiff) / totalDiff) * 100)).toFixed(1));
}

export function registerTerminalTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  registry.register(
    server,
    {
      name: 'terminal_exec',
      title: 'Execute Terminal Command',
      description: '在本地电脑终端中执行 Shell 命令，返回标准输出、标准错误、退出码与执行耗时。',
      category: 'terminal',
      auditCategory: 'exec',
      inputSchema: {
        command: z.string().min(1).describe('要执行的终端命令'),
        cwd: z.string().optional().describe('命令执行工作目录，默认使用配置中的 defaultCwd'),
        shell: z
          .string()
          .optional()
          .describe('指定 Shell 可执行文件路径，如 /bin/zsh 或 /bin/bash'),
        timeoutMs: z
          .number()
          .int()
          .min(100)
          .max(300_000)
          .optional()
          .describe('超时时间（毫秒），默认读取服务配置'),
        env: z.record(z.string()).optional().describe('附加环境变量键值对'),
      },
    },
    async ({ command, cwd, shell, timeoutMs, env }) => {
      try {
        const config = configStore.get();
        assertCommandAllowed(command, config);

        const targetCwd = await resolveAuthorizedPath(cwd ?? config.terminal.defaultCwd, config);

        const effectiveTimeout = Math.min(timeoutMs ?? config.terminal.timeoutMs, 300_000);

        const result = await runShellCommand(command, {
          cwd: targetCwd,
          shellPath: shell,
          env,
          timeoutMs: effectiveTimeout,
          maxOutputBytes: config.terminal.maxOutputBytes,
        });

        return formatJsonResult({
          command,
          cwd: targetCwd,
          ...result,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'terminal_env_info',
      title: 'Get Terminal & System Environment',
      description:
        '获取本机操作系统、CPU/内存、当前用户、默认 Shell、工作目录及当前 MCP 权限策略信息。',
      category: 'terminal',
      auditCategory: 'read',
      inputSchema: {},
    },
    async () => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.terminal.enabled, 'terminal');
        const user = os.userInfo();
        const cpus = os.cpus();
        const [freeBytes, cpuUsagePercent, specialFolders] = await Promise.all([
          getAvailableMemoryBytes(),
          sampleCpuUsagePercent(),
          getSpecialFolders(),
        ]);
        return formatJsonResult({
          platform: process.platform,
          release: os.release(),
          arch: os.arch(),
          hostname: os.hostname(),
          user: {
            username: user.username,
            uid: user.uid,
            gid: user.gid,
            homedir: user.homedir,
            shell: user.shell,
            specialFolders,
          },
          memory: {
            totalBytes: os.totalmem(),
            freeBytes,
          },
          cpus: cpus.length,
          cpuModel: cpus[0]?.model ?? 'unknown',
          cpuUsagePercent,
          loadAvg: os.loadavg(),
          uptimeSeconds: os.uptime(),
          process: {
            pid: process.pid,
            nodeVersion: process.version,
            cwd: process.cwd(),
            shellEnv: process.env.SHELL ?? process.env.ComSpec ?? null,
            pathEnv: process.env.PATH ?? process.env.Path ?? null,
          },
          policy: configStore.getSanitized(),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
