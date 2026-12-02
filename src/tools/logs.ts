import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ConfigStore } from '../config.js';
import {
  assertFeatureEnabled,
  assertSafeDeleteTarget,
  formatErrorResult,
  formatJsonResult,
  resolveAuthorizedPath,
} from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

const LOG_EXTENSIONS = new Set(['.log', '.out', '.err', '.jsonl']);

function isLogFileName(name: string): boolean {
  const lower = name.toLowerCase();
  if (LOG_EXTENSIONS.has(path.extname(lower))) return true;
  return /\.log(\.\d+|\.gz|\.old|\.bak)?$/i.test(lower);
}

export interface LogFileInfo {
  name: string;
  path: string;
  sizeBytes: number;
  modifiedAt: string;
  ageDays: number;
}

export async function scanLogFiles(
  directories: string[],
  options: { maxDepth?: number; maxFiles?: number; minSizeBytes?: number },
): Promise<{ files: LogFileInfo[]; totalBytes: number; truncated: boolean }> {
  const maxDepth = options.maxDepth ?? 3;
  const maxFiles = options.maxFiles ?? 300;
  const minSizeBytes = options.minSizeBytes ?? 0;
  const files: LogFileInfo[] = [];
  let totalBytes = 0;
  let truncated = false;
  const now = Date.now();

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (files.length >= maxFiles) {
      truncated = true;
      return;
    }
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (files.length >= maxFiles) {
        truncated = true;
        return;
      }
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory() && depth < maxDepth) {
        await walk(fullPath, depth + 1);
      } else if (entry.isFile() && isLogFileName(entry.name)) {
        const stat = await fs.stat(fullPath).catch(() => null);
        if (!stat || stat.size < minSizeBytes) continue;
        totalBytes += stat.size;
        files.push({
          name: entry.name,
          path: fullPath,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          ageDays: Number(((now - stat.mtimeMs) / 86_400_000).toFixed(2)),
        });
      }
    }
  };

  for (const dir of directories) {
    await walk(dir, 0);
  }

  files.sort((a, b) => b.sizeBytes - a.sizeBytes);
  return { files, totalBytes, truncated };
}

export function registerLogTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  registry.register(
    server,
    {
      name: 'logs_list_files',
      title: 'Scan & List Log Files',
      description:
        '扫描指定目录或默认日志目录（含 MCP 审计日志目录与 ~/Library/Logs）中的日志文件，按大小降序展示以便清理。',
      category: 'system',
      auditCategory: 'read',
      inputSchema: {
        directory: z
          .string()
          .optional()
          .describe('要扫描的目录，留空则扫描 MCP 审计日志目录与 ~/Library/Logs'),
        maxDepth: z.number().int().min(0).max(8).optional().default(3).describe('最大扫描目录深度'),
        minSizeBytes: z.number().int().min(0).optional().default(0).describe('最小文件字节过滤'),
        maxFiles: z
          .number()
          .int()
          .min(1)
          .max(1000)
          .optional()
          .default(300)
          .describe('最大返回文件数'),
      },
    },
    async ({ directory, maxDepth, minSizeBytes, maxFiles }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');

        const defaultLogDirs =
          process.platform === 'win32'
            ? [path.dirname(config.audit.logFilePath), os.tmpdir()]
            : process.platform === 'darwin'
              ? [path.dirname(config.audit.logFilePath), path.join(os.homedir(), 'Library', 'Logs')]
              : [path.dirname(config.audit.logFilePath), '/var/log'];

        const rawDirs = directory ? [directory] : defaultLogDirs;

        const authorizedDirs: string[] = [];
        for (const d of rawDirs) {
          try {
            const resolved = await resolveAuthorizedPath(d, config);
            const st = await fs.stat(resolved).catch(() => null);
            if (st?.isDirectory()) authorizedDirs.push(resolved);
          } catch {
            if (directory) throw new Error(`Cannot access directory: ${d}`);
          }
        }

        const result = await scanLogFiles(authorizedDirs, {
          maxDepth,
          minSizeBytes,
          maxFiles,
        });

        return formatJsonResult({
          scannedDirectories: authorizedDirs,
          totalFiles: result.files.length,
          totalBytes: result.totalBytes,
          truncated: result.truncated,
          files: result.files,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'logs_cleanup',
      title: 'Clean Up or Truncate Log Files',
      description:
        '批量删除或截断清空指定的日志文件，或清理指定目录中超过 retentionDays 天的过期日志。',
      category: 'system',
      auditCategory: 'delete',
      inputSchema: {
        paths: z.array(z.string()).optional().describe('要清理的具体日志文件路径列表'),
        directory: z.string().optional().describe('按过期天数批量清理时的目录路径'),
        olderThanDays: z
          .number()
          .min(0)
          .optional()
          .describe('配合 directory 使用，清理超过指定天数的日志文件'),
        truncateOnly: z
          .boolean()
          .optional()
          .default(false)
          .describe('为 true 时仅清空文件内容（0 字节）而不删除文件本身'),
      },
    },
    async ({ paths, directory, olderThanDays, truncateOnly }) => {
      try {
        const config = configStore.get();
        if (truncateOnly) {
          assertFeatureEnabled(config.filesystem.write, 'filesystem.write');
        } else {
          assertFeatureEnabled(config.filesystem.delete, 'filesystem.delete');
        }

        const targets = new Set<string>();

        if (paths && paths.length > 0) {
          for (const p of paths) {
            const resolved = await resolveAuthorizedPath(p, config);
            assertSafeDeleteTarget(resolved);
            targets.add(resolved);
          }
        }

        if (directory) {
          const resolvedDir = await resolveAuthorizedPath(directory, config);
          const scanned = await scanLogFiles([resolvedDir], { maxDepth: 4, maxFiles: 1000 });
          const minAge = olderThanDays ?? 0;
          for (const item of scanned.files) {
            if (item.ageDays >= minAge) {
              targets.add(item.path);
            }
          }
        }

        if (targets.size === 0) {
          return formatJsonResult({
            success: true,
            processedCount: 0,
            freedBytes: 0,
            mode: truncateOnly ? 'truncate' : 'delete',
            details: [],
          });
        }

        let freedBytes = 0;
        const details: Array<{ path: string; action: string; freedBytes: number }> = [];

        for (const target of targets) {
          const stat = await fs.stat(target).catch(() => null);
          if (!stat || !stat.isFile()) continue;

          if (truncateOnly) {
            await fs.truncate(target, 0);
            freedBytes += stat.size;
            details.push({ path: target, action: 'truncated', freedBytes: stat.size });
          } else {
            await fs.rm(target, { force: true });
            freedBytes += stat.size;
            details.push({ path: target, action: 'deleted', freedBytes: stat.size });
          }
        }

        return formatJsonResult({
          success: true,
          processedCount: details.length,
          freedBytes,
          mode: truncateOnly ? 'truncate' : 'delete',
          details,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
