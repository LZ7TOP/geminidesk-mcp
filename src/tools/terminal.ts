import os from 'node:os';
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
          },
          memory: {
            totalBytes: os.totalmem(),
            freeBytes: os.freemem(),
          },
          cpus: cpus.length,
          cpuModel: cpus[0]?.model ?? 'unknown',
          loadAvg: os.loadavg(),
          uptimeSeconds: os.uptime(),
          process: {
            pid: process.pid,
            nodeVersion: process.version,
            cwd: process.cwd(),
            shellEnv: process.env.SHELL ?? null,
            pathEnv: process.env.PATH ?? null,
          },
          policy: configStore.getSanitized(),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
