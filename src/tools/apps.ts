import fs from 'node:fs/promises';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveExecutable, type ConfigStore } from '../config.js';
import { runProcess, runShellCommand } from '../utils/exec.js';
import {
  assertCommandAllowed,
  assertFeatureEnabled,
  formatErrorResult,
  formatJsonResult,
  resolveAuthorizedPath,
} from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';
import { resolveAgyExecutable } from './antigravity.js';

const CLI_PROBES: Array<{
  name: string;
  versionArgs: string[];
  fallbacks?: string[];
}> = [
  { name: 'git', versionArgs: ['--version'], fallbacks: ['/usr/bin/git', '/opt/homebrew/bin/git'] },
  {
    name: 'mysql',
    versionArgs: ['--version'],
    fallbacks: ['/usr/local/mysql/bin/mysql', '/opt/homebrew/bin/mysql'],
  },
  { name: 'mysqldump', versionArgs: ['--version'], fallbacks: ['/usr/local/mysql/bin/mysqldump'] },
  { name: 'redis-cli', versionArgs: ['--version'], fallbacks: ['/opt/homebrew/bin/redis-cli'] },
  { name: 'docker', versionArgs: ['--version'], fallbacks: ['/usr/local/bin/docker'] },
  ...(process.platform === 'win32'
    ? []
    : [{ name: 'brew', versionArgs: ['--version'], fallbacks: ['/opt/homebrew/bin/brew'] }]),
  { name: 'node', versionArgs: ['-v'] },
  { name: 'npm', versionArgs: ['-v'] },
  { name: process.platform === 'win32' ? 'python' : 'python3', versionArgs: ['--version'] },
  { name: 'psql', versionArgs: ['--version'] },
  { name: 'nginx', versionArgs: ['-v'] },
  { name: 'pm2', versionArgs: ['-v'] },
  { name: 'rg', versionArgs: ['--version'] },
  { name: 'cloudflared', versionArgs: ['--version'] },
  { name: 'agy', versionArgs: ['--version'] },
  ...(process.platform === 'win32'
    ? [
        { name: 'winget', versionArgs: ['--version'] },
        { name: 'pwsh', versionArgs: ['--version'] },
      ]
    : []),
];

export function registerAppTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  registry.register(
    server,
    {
      name: 'apps_detect_installed',
      title: 'Detect Installed CLI Tools & Desktop Apps',
      description:
        '自动探测本机已安装的常用开发工具（Git/MySQL/Redis/Docker/Homebrew/Node/Python 等）及其路径和版本，以及 macOS 桌面软件列表。',
      category: 'apps',
      auditCategory: 'read',
      inputSchema: {
        includeMacApps: z
          .boolean()
          .optional()
          .default(true)
          .describe('是否同时列出 /Applications 桌面应用'),
      },
    },
    async ({ includeMacApps }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.apps.enabled, 'apps');

        const tools = await Promise.all(
          CLI_PROBES.map(async (probe) => {
            const resolved =
              probe.name === 'agy'
                ? resolveAgyExecutable('agy')
                : resolveExecutable(probe.name, probe.fallbacks ?? []);
            try {
              const res = await runProcess(resolved, probe.versionArgs, {
                timeoutMs: 3000,
                maxOutputBytes: 4096,
              });
              const versionText = (res.stdout || res.stderr).trim().split(/\r?\n/)[0] || '';
              return {
                name: probe.name,
                installed: res.exitCode === 0,
                path: resolved,
                version: versionText,
              };
            } catch {
              return {
                name: probe.name,
                installed: false,
                path: null,
                version: null,
              };
            }
          }),
        );

        let desktopApps: string[] = [];
        if (includeMacApps && process.platform === 'darwin') {
          const entries = await fs.readdir('/Applications').catch(() => []);
          desktopApps = entries
            .filter((name) => name.endsWith('.app'))
            .map((name) => name.replace(/\.app$/, ''))
            .sort((a, b) => a.localeCompare(b));
        } else if (includeMacApps && process.platform === 'win32') {
          const startMenuDirs = [
            process.env.ProgramData
              ? path.join(process.env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
              : '',
            process.env.APPDATA
              ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
              : '',
          ].filter(Boolean);
          const found = new Set<string>();
          for (const dir of startMenuDirs) {
            const entries = await fs.readdir(dir).catch(() => []);
            for (const entry of entries) {
              if (entry.endsWith('.lnk')) {
                found.add(entry.replace(/\.lnk$/i, ''));
              } else if (!entry.startsWith('.')) {
                found.add(entry);
              }
            }
          }
          desktopApps = Array.from(found).sort((a, b) => a.localeCompare(b));
        }

        return formatJsonResult({
          cliTools: tools,
          desktopApps,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'apps_list_presets',
      title: 'List Software Shortcut Presets',
      description:
        '查看当前配置的所有软件快捷操作预设（Redis/Docker/Homebrew/Node/Python/macOS/自定义）。',
      category: 'apps',
      auditCategory: 'read',
      inputSchema: {
        category: z.string().optional().describe('可选按分类过滤'),
      },
    },
    async ({ category }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.apps.enabled, 'apps');
        const presets = category
          ? config.apps.presets.filter((p) => p.category.toLowerCase() === category.toLowerCase())
          : config.apps.presets;
        return formatJsonResult({
          total: presets.length,
          presets,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'apps_run_preset',
      title: 'Run Software Shortcut Preset',
      description: '按预设 ID 或名称一键运行已配置的软件快捷操作命令。',
      category: 'apps',
      auditCategory: 'exec',
      inputSchema: {
        id: z.string().min(1).describe('快捷操作预设 ID 或名称'),
        cwd: z.string().optional().describe('可选覆盖执行目录'),
      },
    },
    async ({ id, cwd }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.apps.enabled, 'apps');
        const preset = config.apps.presets.find(
          (p) => p.id === id || p.name.toLowerCase() === id.toLowerCase(),
        );
        if (!preset) {
          throw new Error(`App shortcut preset "${id}" not found.`);
        }

        assertCommandAllowed(preset.command, config);
        const effectiveCwd = await resolveAuthorizedPath(
          cwd ?? preset.cwd ?? config.terminal.defaultCwd,
          config,
        );

        // On POSIX, include common binary paths so Homebrew/MySQL CLIs work even in restricted GUI PATH
        let execEnv: Record<string, string> | undefined;
        if (process.platform !== 'win32') {
          const extraPath = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/local/mysql/bin'].join(
            path.delimiter,
          );
          const mergedPath = process.env.PATH
            ? `${process.env.PATH}${path.delimiter}${extraPath}`
            : extraPath;
          execEnv = { PATH: mergedPath };
        }

        const res = await runShellCommand(preset.command, {
          cwd: effectiveCwd,
          env: execEnv,
          timeoutMs: config.terminal.timeoutMs,
          maxOutputBytes: config.terminal.maxOutputBytes,
        });

        return formatJsonResult({
          preset: { id: preset.id, name: preset.name, category: preset.category },
          cwd: effectiveCwd,
          ...res,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'apps_save_preset',
      title: 'Create, Update, or Delete App Shortcut Preset',
      description: '新增、修改或删除软件快捷操作预设，可选保存到 mcp-config.json。',
      category: 'apps',
      auditCategory: 'write',
      inputSchema: {
        action: z
          .enum(['upsert', 'delete'])
          .default('upsert')
          .describe('操作类型：upsert 或 delete'),
        id: z.string().min(1).describe('预设唯一 ID（如 redis-flush）'),
        name: z.string().optional().describe('展示名称（upsert 时必填）'),
        category: z
          .string()
          .optional()
          .default('自定义')
          .describe('所属分类（如 Redis/Docker/自定义）'),
        description: z.string().optional().default('').describe('功能说明'),
        command: z.string().optional().describe('执行的终端命令（upsert 时必填）'),
        cwd: z.string().optional().describe('可选固定工作目录'),
        saveToFile: z.boolean().optional().default(true).describe('是否同步保存到 mcp-config.json'),
      },
    },
    async ({ action, id, name, category, description, command, cwd, saveToFile }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.apps.enabled, 'apps');

        const current = [...config.apps.presets];
        if (action === 'delete') {
          const next = current.filter((p) => p.id !== id);
          configStore.update({ apps: { presets: next } });
          const savedPath = saveToFile ? configStore.saveToFile() : undefined;
          return formatJsonResult({
            success: true,
            action: 'delete',
            id,
            total: next.length,
            savedPath,
          });
        }

        if (!name || !command) {
          throw new Error('Both "name" and "command" are required when action="upsert".');
        }

        const entry = {
          id: id.trim(),
          name: name.trim(),
          category: (category ?? '自定义').trim() || '自定义',
          description: (description ?? '').trim(),
          command: command.trim(),
          cwd: cwd?.trim() || undefined,
        };

        const idx = current.findIndex((p) => p.id === entry.id);
        if (idx >= 0) {
          current[idx] = entry;
        } else {
          current.push(entry);
        }

        configStore.update({ apps: { presets: current } });
        const savedPath = saveToFile ? configStore.saveToFile() : undefined;

        return formatJsonResult({
          success: true,
          action: idx >= 0 ? 'updated' : 'created',
          preset: entry,
          total: current.length,
          savedPath,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
