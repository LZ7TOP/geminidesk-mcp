import { createHash } from 'node:crypto';
import { createReadStream, constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveExecutable, type ConfigStore } from '../config.js';
import { artifactStore, getMimeTypeForFile, isImageMimeType } from '../utils/artifactStore.js';
import { extractCodeOutline } from '../utils/codeOutline.js';
import { runProcess } from '../utils/exec.js';
import {
  assertFeatureEnabled,
  assertSafeDeleteTarget,
  formatErrorResult,
  formatJsonResult,
  resolveAuthorizedPath,
} from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

const DEFAULT_EXCLUDE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.cache',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  '.turbo',
]);

let cachedRgPath: string | null = null;
async function resolveRipgrepPath(): Promise<string | null> {
  if (cachedRgPath !== null) return cachedRgPath || null;
  const rgBin = resolveExecutable('rg');
  try {
    const res = await runProcess(rgBin, ['--version'], {
      timeoutMs: 2000,
      maxOutputBytes: 4096,
    });
    cachedRgPath = res.exitCode === 0 ? rgBin : '';
  } catch {
    cachedRgPath = '';
  }
  return cachedRgPath || null;
}

function formatModeOctal(mode: number): string {
  return `0${(mode & 0o777).toString(8).padStart(3, '0')}`;
}

function formatModeSymbolic(mode: number): string {
  const bits = [0o400, 0o200, 0o100, 0o040, 0o020, 0o010, 0o004, 0o002, 0o001];
  const chars = ['r', 'w', 'x', 'r', 'w', 'x', 'r', 'w', 'x'];
  return bits.map((bit, idx) => ((mode & bit) !== 0 ? chars[idx] : '-')).join('');
}

function getEntryType(stat: {
  isDirectory(): boolean;
  isFile(): boolean;
  isSymbolicLink(): boolean;
}): 'directory' | 'file' | 'symlink' | 'other' {
  if (stat.isSymbolicLink()) return 'symlink';
  if (stat.isDirectory()) return 'directory';
  if (stat.isFile()) return 'file';
  return 'other';
}

function parseOctalMode(modeStr: string): number {
  const trimmed = modeStr.trim();
  if (!/^[0-7]{3,4}$/.test(trimmed)) {
    throw new Error(
      `Invalid octal permission mode "${modeStr}". Expected format like "755" or "0644".`,
    );
  }
  return Number.parseInt(trimmed, 8);
}

async function checkAccessFlag(targetPath: string, flag: number): Promise<boolean> {
  try {
    await fs.access(targetPath, flag);
    return true;
  } catch {
    return false;
  }
}

function formatLinesWithNumbers(lines: string[], startLineNumber: number): string {
  const maxNumWidth = String(startLineNumber + lines.length - 1).length;
  return lines
    .map((line, idx) => `${String(startLineNumber + idx).padStart(maxNumWidth, ' ')} | ${line}`)
    .join('\n');
}

function normalizeExtensions(extensions?: string[]): Set<string> | null {
  if (!extensions || extensions.length === 0) return null;
  return new Set(
    extensions
      .map((ext) => ext.trim().toLowerCase())
      .filter(Boolean)
      .map((ext) => (ext.startsWith('.') ? ext : `.${ext}`)),
  );
}

async function collectFilesParallel(
  rootDir: string,
  options: {
    includeHidden: boolean;
    excludeSet: Set<string>;
    extSet: Set<string> | null;
    maxScanFiles?: number;
  },
): Promise<string[]> {
  const files: string[] = [];
  const queue: string[] = [rootDir];
  const maxFiles = options.maxScanFiles ?? 25_000;

  while (queue.length > 0 && files.length < maxFiles) {
    const batch = queue.splice(0, 16);
    const results = await Promise.all(
      batch.map(async (dir) => {
        const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
        return { dir, entries };
      }),
    );

    for (const { dir, entries } of results) {
      for (const entry of entries) {
        if (!options.includeHidden && entry.name.startsWith('.')) continue;
        if (entry.isDirectory()) {
          if (!options.excludeSet.has(entry.name)) {
            queue.push(path.join(dir, entry.name));
          }
        } else if (entry.isFile()) {
          if (options.extSet && !options.extSet.has(path.extname(entry.name).toLowerCase())) {
            continue;
          }
          files.push(path.join(dir, entry.name));
          if (files.length >= maxFiles) break;
        }
      }
      if (files.length >= maxFiles) break;
    }
  }

  return files;
}

interface ListedEntry {
  name: string;
  path: string;
  type: 'directory' | 'file' | 'symlink' | 'other';
  size: number;
  modeOctal: string;
  modeSymbolic: string;
  modifiedAt: string;
}

async function collectDirectoryEntries(
  dirPath: string,
  options: {
    recursive: boolean;
    maxDepth: number;
    includeHidden: boolean;
    maxEntries: number;
  },
  currentDepth = 0,
  results: ListedEntry[] = [],
): Promise<{ entries: ListedEntry[]; truncated: boolean }> {
  if (results.length >= options.maxEntries) {
    return { entries: results, truncated: true };
  }

  const dirents = await fs.readdir(dirPath, { withFileTypes: true });
  for (const dirent of dirents) {
    if (!options.includeHidden && dirent.name.startsWith('.')) {
      continue;
    }

    const fullPath = path.join(dirPath, dirent.name);
    try {
      const stat = await fs.lstat(fullPath);
      results.push({
        name: dirent.name,
        path: fullPath,
        type: getEntryType(stat),
        size: stat.size,
        modeOctal: formatModeOctal(stat.mode),
        modeSymbolic: formatModeSymbolic(stat.mode),
        modifiedAt: stat.mtime.toISOString(),
      });
    } catch {
      continue;
    }

    if (results.length >= options.maxEntries) {
      return { entries: results, truncated: true };
    }

    if (options.recursive && dirent.isDirectory() && currentDepth + 1 < options.maxDepth) {
      const sub = await collectDirectoryEntries(fullPath, options, currentDepth + 1, results);
      if (sub.truncated) {
        return sub;
      }
    }
  }

  return { entries: results, truncated: false };
}

export function registerFilesystemTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  registry.register(
    server,
    {
      name: 'fs_list_directory',
      title: 'List Directory',
      description: '读取并列出指定目录中的文件夹与文件列表，包含大小、类型和权限信息。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        path: z.string().describe('目标目录路径（支持绝对路径、相对路径或 ~）'),
        recursive: z.boolean().optional().default(false).describe('是否递归列出子目录'),
        maxDepth: z.number().int().min(1).max(10).optional().default(2).describe('递归最大深度'),
        includeHidden: z
          .boolean()
          .optional()
          .default(false)
          .describe('是否包含以 . 开头的隐藏文件'),
        maxEntries: z
          .number()
          .int()
          .min(1)
          .max(2000)
          .optional()
          .default(300)
          .describe('最大返回条目数'),
      },
    },
    async ({ path: inputPath, recursive, maxDepth, includeHidden, maxEntries }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const stat = await fs.stat(targetPath);
        if (!stat.isDirectory()) {
          throw new Error(`Path is not a directory: ${targetPath}`);
        }
        const { entries, truncated } = await collectDirectoryEntries(targetPath, {
          recursive,
          maxDepth,
          includeHidden,
          maxEntries,
        });
        return formatJsonResult({
          directory: targetPath,
          totalReturned: entries.length,
          truncated,
          entries,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_tree',
      title: 'Get Directory Tree',
      description:
        '快速生成项目目录树视图（自动跳过 node_modules、.git、dist 等构建目录），方便 AI 一键把握代码结构。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        path: z.string().describe('目标根目录路径'),
        maxDepth: z.number().int().min(1).max(8).optional().default(4).describe('最大展开深度'),
        includeHidden: z.boolean().optional().default(false).describe('是否包含隐藏文件'),
        excludeDirs: z.array(z.string()).optional().describe('额外排除的目录名'),
        maxNodes: z.number().int().min(10).max(3000).optional().default(500).describe('最大节点数'),
      },
    },
    async ({ path: inputPath, maxDepth, includeHidden, excludeDirs, maxNodes }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const rootDir = await resolveAuthorizedPath(inputPath, config);
        const stat = await fs.stat(rootDir);
        if (!stat.isDirectory()) {
          throw new Error(`Path is not a directory: ${rootDir}`);
        }

        const excludeSet = new Set([...DEFAULT_EXCLUDE_DIRS, ...(excludeDirs ?? [])]);
        const lines: string[] = [rootDir];
        let count = 0;
        let truncated = false;

        const walk = async (dir: string, prefix: string, depth: number): Promise<void> => {
          if (depth >= maxDepth || count >= maxNodes) {
            if (count >= maxNodes) truncated = true;
            return;
          }
          const dirents = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
          const visible = dirents
            .filter(
              (d) =>
                (includeHidden || !d.name.startsWith('.')) &&
                !(d.isDirectory() && excludeSet.has(d.name)),
            )
            .sort((a, b) => {
              if (a.isDirectory() && !b.isDirectory()) return -1;
              if (!a.isDirectory() && b.isDirectory()) return 1;
              return a.name.localeCompare(b.name);
            });

          for (let i = 0; i < visible.length; i += 1) {
            if (count >= maxNodes) {
              truncated = true;
              break;
            }
            const entry = visible[i];
            const isLast = i === visible.length - 1;
            const connector = isLast ? '└── ' : '├── ';
            const suffix = entry.isDirectory() ? '/' : '';
            lines.push(`${prefix}${connector}${entry.name}${suffix}`);
            count += 1;

            if (entry.isDirectory()) {
              const nextPrefix = `${prefix}${isLast ? '    ' : '│   '}`;
              await walk(path.join(dir, entry.name), nextPrefix, depth + 1);
            }
          }
        };

        await walk(rootDir, '', 0);
        return formatJsonResult({
          directory: rootDir,
          nodeCount: count,
          truncated,
          tree: lines.join('\n'),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_get_info',
      title: 'Get File or Directory Info & Permissions',
      description:
        '获取文件或文件夹的详细元数据、系统权限（八进制/符号权限）、uid/gid 以及当前进程的可读/可写/可执行权限状态。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        path: z.string().describe('目标文件或文件夹路径'),
      },
    },
    async ({ path: inputPath }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const lstat = await fs.lstat(targetPath);
        const isSymlink = lstat.isSymbolicLink();
        const stat = isSymlink ? await fs.stat(targetPath).catch(() => lstat) : lstat;

        const [readable, writable, executable] = await Promise.all([
          checkAccessFlag(targetPath, fsConstants.R_OK),
          checkAccessFlag(targetPath, fsConstants.W_OK),
          checkAccessFlag(targetPath, fsConstants.X_OK),
        ]);

        const symlinkTarget = isSymlink
          ? await fs.readlink(targetPath).catch(() => undefined)
          : undefined;

        return formatJsonResult({
          path: targetPath,
          type: getEntryType(lstat),
          isSymbolicLink: isSymlink,
          symlinkTarget,
          size: stat.size,
          permissions: {
            modeOctal: formatModeOctal(stat.mode),
            modeSymbolic: formatModeSymbolic(stat.mode),
            uid: stat.uid,
            gid: stat.gid,
            currentProcessAccess: {
              readable,
              writable,
              executable,
            },
          },
          createdAt: stat.birthtime.toISOString(),
          modifiedAt: stat.mtime.toISOString(),
          accessedAt: stat.atime.toISOString(),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_read_file',
      title: 'Read File',
      description:
        '读取文件内容，支持按行分段读取、附加精确行号（withLineNumbers=true）或 base64 读取。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        path: z.string().describe('目标文件路径'),
        encoding: z.enum(['utf8', 'base64']).optional().default('utf8').describe('读取编码'),
        startLine: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('起始行号（1-based，仅 utf8 模式有效）'),
        endLine: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('结束行号（1-based，仅 utf8 模式有效）'),
        withLineNumbers: z
          .boolean()
          .optional()
          .default(false)
          .describe('是否在每行前附带精确 1-based 行号（AI 看代码推荐开启）'),
      },
    },
    async ({ path: inputPath, encoding, startLine, endLine, withLineNumbers }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const stat = await fs.stat(targetPath);
        if (!stat.isFile()) {
          throw new Error(`Path is not a regular file: ${targetPath}`);
        }
        if (stat.size > config.filesystem.maxReadBytes) {
          throw new Error(
            `File size (${stat.size} bytes) exceeds configured maxReadBytes (${config.filesystem.maxReadBytes} bytes). Use fs_read_tail or fs_read_lines.`,
          );
        }

        const buffer = await fs.readFile(targetPath);
        if (encoding === 'base64') {
          return formatJsonResult({
            path: targetPath,
            encoding: 'base64',
            size: stat.size,
            content: buffer.toString('base64'),
          });
        }

        const text = buffer.toString('utf8');
        const lines = text.split(/\r?\n/);
        const start = Math.max(1, startLine ?? 1);
        const end = Math.min(lines.length, endLine ?? lines.length);
        const sliced = start <= end ? lines.slice(start - 1, end) : [];

        return formatJsonResult({
          path: targetPath,
          encoding: 'utf8',
          size: stat.size,
          totalLines: lines.length,
          startLine: start,
          endLine: end,
          content: withLineNumbers ? formatLinesWithNumbers(sliced, start) : sliced.join('\n'),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_read_lines',
      title: 'Read Code Lines with Exact Line Numbers',
      description:
        '专为 AI 设计的精确代码行读取工具：始终返回总行数、起止行号及带行号的代码内容，支持超大文件按行切片。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        path: z.string().describe('目标代码文件路径'),
        startLine: z.number().int().min(1).optional().default(1).describe('起始行号（1-based）'),
        endLine: z.number().int().min(1).optional().default(200).describe('结束行号（1-based）'),
      },
    },
    async ({ path: inputPath, startLine, endLine }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const stat = await fs.stat(targetPath);
        if (!stat.isFile()) {
          throw new Error(`Path is not a regular file: ${targetPath}`);
        }
        if (stat.size > config.filesystem.maxReadBytes) {
          throw new Error(
            `File size (${stat.size} bytes) exceeds maxReadBytes (${config.filesystem.maxReadBytes} bytes).`,
          );
        }

        const lines = (await fs.readFile(targetPath, 'utf8')).split(/\r?\n/);
        const start = Math.max(1, startLine);
        const end = Math.min(lines.length, Math.max(start, endLine));
        const sliced = start <= end ? lines.slice(start - 1, end) : [];

        return formatJsonResult({
          path: targetPath,
          totalLines: lines.length,
          startLine: start,
          endLine: end,
          content: formatLinesWithNumbers(sliced, start),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_batch_read',
      title: 'Batch Read Multiple Files or Line Ranges',
      description: '在单次调用中并发读取多个文件或指定行区间，显著减少 AI 多次读写往返开销。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        items: z
          .array(
            z.object({
              path: z.string().describe('文件路径'),
              startLine: z.number().int().min(1).optional().describe('可选起始行号'),
              endLine: z.number().int().min(1).optional().describe('可选结束行号'),
              withLineNumbers: z.boolean().optional().default(true).describe('是否附带行号'),
            }),
          )
          .min(1)
          .max(30)
          .describe('要批量读取的文件清单（最多 30 个）'),
      },
    },
    async ({ items }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');

        const results = await Promise.all(
          items.map(async (item) => {
            try {
              const targetPath = await resolveAuthorizedPath(item.path, config);
              const stat = await fs.stat(targetPath);
              if (!stat.isFile()) {
                return { path: targetPath, ok: false, error: 'Not a regular file' };
              }
              if (stat.size > config.filesystem.maxReadBytes) {
                return {
                  path: targetPath,
                  ok: false,
                  error: `File exceeds maxReadBytes (${stat.size} > ${config.filesystem.maxReadBytes})`,
                };
              }
              const lines = (await fs.readFile(targetPath, 'utf8')).split(/\r?\n/);
              const start = Math.max(1, item.startLine ?? 1);
              const end = Math.min(lines.length, item.endLine ?? lines.length);
              const sliced = start <= end ? lines.slice(start - 1, end) : [];

              return {
                path: targetPath,
                ok: true,
                totalLines: lines.length,
                startLine: start,
                endLine: end,
                content: item.withLineNumbers
                  ? formatLinesWithNumbers(sliced, start)
                  : sliced.join('\n'),
              };
            } catch (err) {
              return {
                path: item.path,
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              };
            }
          }),
        );

        return formatJsonResult({
          count: results.length,
          results,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_outline',
      title: 'Extract Code Symbols & Line Ranges',
      description:
        '快速提取代码文件的类、函数、接口、类型、Markdown 标题等符号骨架及精确 [startLine, endLine] 行号范围，省去盲读全文。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        path: z.string().describe('目标代码或文档文件路径'),
        filter: z.string().optional().describe('可选按符号名关键字过滤'),
      },
    },
    async ({ path: inputPath, filter }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const stat = await fs.stat(targetPath);
        if (!stat.isFile()) {
          throw new Error(`Path is not a regular file: ${targetPath}`);
        }
        if (stat.size > config.filesystem.maxReadBytes) {
          throw new Error(`File exceeds maxReadBytes (${stat.size} bytes).`);
        }

        const content = await fs.readFile(targetPath, 'utf8');
        const outline = extractCodeOutline(targetPath, content);
        const symbols = filter
          ? outline.symbols.filter((s) => s.name.toLowerCase().includes(filter.toLowerCase()))
          : outline.symbols;

        return formatJsonResult({
          path: targetPath,
          language: outline.language,
          totalLines: outline.totalLines,
          symbolCount: symbols.length,
          symbols,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_read_tail',
      title: 'Read File Tail Lines',
      description: '读取文件末尾指定行数（适合查看大日志文件，避免超过读取上限）。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        path: z.string().describe('目标文件路径'),
        lines: z.number().int().min(1).max(2000).optional().default(100).describe('读取末尾行数'),
      },
    },
    async ({ path: inputPath, lines }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const stat = await fs.stat(targetPath);
        if (!stat.isFile()) {
          throw new Error(`Path is not a regular file: ${targetPath}`);
        }

        const readSize = Math.min(stat.size, config.filesystem.maxReadBytes);
        const startOffset = Math.max(0, stat.size - readSize);
        const fh = await fs.open(targetPath, 'r');
        try {
          const buf = Buffer.alloc(readSize);
          await fh.read(buf, 0, readSize, startOffset);
          const allLines = buf.toString('utf8').split(/\r?\n/);
          const tailLines = allLines.slice(-lines);
          return formatJsonResult({
            path: targetPath,
            fileSize: stat.size,
            sampledBytes: readSize,
            returnedLines: tailLines.length,
            content: tailLines.join('\n'),
          });
        } finally {
          await fh.close();
        }
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_write_file',
      title: 'Write or Create File',
      description: '创建新文件，或覆盖/追加修改已有文件内容。',
      category: 'filesystem',
      auditCategory: 'write',
      inputSchema: {
        path: z.string().describe('目标文件路径'),
        content: z.string().describe('写入的文件内容'),
        encoding: z.enum(['utf8', 'base64']).optional().default('utf8').describe('内容编码'),
        append: z.boolean().optional().default(false).describe('是否追加到文件末尾（默认覆盖）'),
        createDirs: z.boolean().optional().default(true).describe('父目录不存在时是否自动创建'),
        mode: z.string().optional().describe('可选文件权限（八进制字符串，如 "644" 或 "755"）'),
      },
    },
    async ({ path: inputPath, content, encoding, append, createDirs, mode }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.write, 'filesystem.write');
        const targetPath = await resolveAuthorizedPath(inputPath, config);

        const data =
          encoding === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
        if (data.length > config.filesystem.maxWriteBytes) {
          throw new Error(
            `Payload size (${data.length} bytes) exceeds configured maxWriteBytes (${config.filesystem.maxWriteBytes} bytes).`,
          );
        }

        if (createDirs) {
          await fs.mkdir(path.dirname(targetPath), { recursive: true });
        }

        if (append) {
          await fs.appendFile(targetPath, data);
        } else {
          await fs.writeFile(targetPath, data);
        }

        if (mode !== undefined && mode.trim().length > 0) {
          assertFeatureEnabled(config.filesystem.chmod, 'filesystem.chmod');
          await fs.chmod(targetPath, parseOctalMode(mode));
        }

        const stat = await fs.stat(targetPath);
        return formatJsonResult({
          success: true,
          path: targetPath,
          action: append ? 'appended' : 'written',
          size: stat.size,
          modeOctal: formatModeOctal(stat.mode),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_edit_file',
      title: 'Edit File',
      description: '对已有文本文件执行精确字符串替换修改。',
      category: 'filesystem',
      auditCategory: 'write',
      inputSchema: {
        path: z.string().describe('目标文件路径'),
        target: z.string().min(1).describe('需要被替换的原文片段'),
        replacement: z.string().describe('替换后的新内容'),
        replaceAll: z.boolean().optional().default(false).describe('是否替换全部匹配项'),
      },
    },
    async ({ path: inputPath, target, replacement, replaceAll }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.write, 'filesystem.write');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const original = await fs.readFile(targetPath, 'utf8');

        if (!original.includes(target)) {
          throw new Error(`Target snippet not found in file: ${targetPath}`);
        }

        let occurrences = 0;
        let updated: string;
        if (replaceAll) {
          const parts = original.split(target);
          occurrences = parts.length - 1;
          updated = parts.join(replacement);
        } else {
          occurrences = 1;
          updated = original.replace(target, replacement);
        }

        await fs.writeFile(targetPath, updated, 'utf8');
        return formatJsonResult({
          success: true,
          path: targetPath,
          replacements: occurrences,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_patch_lines',
      title: 'Patch File by Exact Line Range',
      description:
        '按精确 1-based 起止行号替换或删除代码行（可配合 fs_read_lines / fs_outline 使用）。',
      category: 'filesystem',
      auditCategory: 'write',
      inputSchema: {
        path: z.string().describe('目标文件路径'),
        startLine: z.number().int().min(1).describe('起始行号（1-based，含）'),
        endLine: z.number().int().min(1).describe('结束行号（1-based，含）'),
        newContent: z.string().describe('替换后的新文本（传空字符串则删除该区间行）'),
      },
    },
    async ({ path: inputPath, startLine, endLine, newContent }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.write, 'filesystem.write');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const original = await fs.readFile(targetPath, 'utf8');
        const eol = original.includes('\r\n') ? '\r\n' : '\n';
        const lines = original.split(/\r?\n/);

        if (startLine > lines.length + 1) {
          throw new Error(`startLine (${startLine}) exceeds totalLines (${lines.length}).`);
        }
        if (endLine < startLine - 1) {
          throw new Error(`endLine (${endLine}) cannot be less than startLine - 1.`);
        }

        const clampedEnd = Math.min(endLine, lines.length);
        const deleteCount = clampedEnd >= startLine ? clampedEnd - startLine + 1 : 0;
        const replacementLines = newContent === '' ? [] : newContent.split(/\r?\n/);
        lines.splice(startLine - 1, deleteCount, ...replacementLines);

        await fs.writeFile(targetPath, lines.join(eol), 'utf8');
        return formatJsonResult({
          success: true,
          path: targetPath,
          replacedLines: deleteCount,
          insertedLines: replacementLines.length,
          totalLines: lines.length,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_multi_edit',
      title: 'Apply Multiple Edits to File',
      description: '单次原子调用对同一个文件应用多处字符串替换修改，减少工具调用次数。',
      category: 'filesystem',
      auditCategory: 'write',
      inputSchema: {
        path: z.string().describe('目标文件路径'),
        edits: z
          .array(
            z.object({
              target: z.string().min(1).describe('待替换文本'),
              replacement: z.string().describe('替换为'),
              replaceAll: z.boolean().optional().default(false).describe('是否全部替换'),
            }),
          )
          .min(1)
          .max(50)
          .describe('替换项列表'),
      },
    },
    async ({ path: inputPath, edits }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.write, 'filesystem.write');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        let content = await fs.readFile(targetPath, 'utf8');
        let totalReplacements = 0;

        for (let i = 0; i < edits.length; i += 1) {
          const edit = edits[i];
          if (!content.includes(edit.target)) {
            throw new Error(
              `Edit #${i + 1} target not found in ${targetPath}. No changes written.`,
            );
          }
          if (edit.replaceAll) {
            const parts = content.split(edit.target);
            totalReplacements += parts.length - 1;
            content = parts.join(edit.replacement);
          } else {
            totalReplacements += 1;
            content = content.replace(edit.target, edit.replacement);
          }
        }

        await fs.writeFile(targetPath, content, 'utf8');
        return formatJsonResult({
          success: true,
          path: targetPath,
          editsApplied: edits.length,
          totalReplacements,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_create_directory',
      title: 'Create Directory',
      description: '创建文件夹，默认支持递归创建多级父目录，可选指定权限。',
      category: 'filesystem',
      auditCategory: 'write',
      inputSchema: {
        path: z.string().describe('要创建的文件夹路径'),
        recursive: z.boolean().optional().default(true).describe('是否递归创建父目录'),
        mode: z.string().optional().describe('可选文件夹权限（八进制字符串，如 "755"）'),
      },
    },
    async ({ path: inputPath, recursive, mode }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.write, 'filesystem.write');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const parsedMode =
          mode !== undefined && mode.trim().length > 0 ? parseOctalMode(mode) : undefined;
        await fs.mkdir(targetPath, { recursive, mode: parsedMode });
        const stat = await fs.stat(targetPath);

        return formatJsonResult({
          success: true,
          path: targetPath,
          modeOctal: formatModeOctal(stat.mode),
          modeSymbolic: formatModeSymbolic(stat.mode),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_copy',
      title: 'Copy File or Directory',
      description: '复制文件或递归复制整个文件夹到目标路径。',
      category: 'filesystem',
      auditCategory: 'write',
      inputSchema: {
        source: z.string().describe('源路径'),
        destination: z.string().describe('目标路径'),
        overwrite: z.boolean().optional().default(false).describe('目标已存在时是否覆盖'),
      },
    },
    async ({ source, destination, overwrite }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        assertFeatureEnabled(config.filesystem.write, 'filesystem.write');
        const srcPath = await resolveAuthorizedPath(source, config);
        const dstPath = await resolveAuthorizedPath(destination, config);

        await fs.mkdir(path.dirname(dstPath), { recursive: true });
        await fs.cp(srcPath, dstPath, {
          recursive: true,
          force: overwrite,
          errorOnExist: !overwrite,
        });

        return formatJsonResult({
          success: true,
          source: srcPath,
          destination: dstPath,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_move_or_rename',
      title: 'Move or Rename File/Directory',
      description: '移动或重命名文件及文件夹。',
      category: 'filesystem',
      auditCategory: 'write',
      inputSchema: {
        source: z.string().describe('源路径'),
        destination: z.string().describe('目标路径'),
        overwrite: z.boolean().optional().default(false).describe('目标已存在时是否覆盖'),
      },
    },
    async ({ source, destination, overwrite }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.write, 'filesystem.write');
        const srcPath = await resolveAuthorizedPath(source, config);
        const dstPath = await resolveAuthorizedPath(destination, config);

        const dstExists = await fs
          .lstat(dstPath)
          .then(() => true)
          .catch(() => false);

        if (dstExists && !overwrite) {
          throw new Error(`Destination already exists: ${dstPath}`);
        }
        if (dstExists && overwrite) {
          assertFeatureEnabled(config.filesystem.delete, 'filesystem.delete');
          assertSafeDeleteTarget(dstPath);
          await fs.rm(dstPath, { recursive: true, force: true });
        }

        await fs.mkdir(path.dirname(dstPath), { recursive: true });
        await fs.rename(srcPath, dstPath);

        return formatJsonResult({
          success: true,
          source: srcPath,
          destination: dstPath,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_delete',
      title: 'Delete File or Directory',
      description: '删除指定文件或文件夹（删除非空文件夹需设置 recursive=true）。',
      category: 'filesystem',
      auditCategory: 'delete',
      inputSchema: {
        path: z.string().describe('要删除的文件或文件夹路径'),
        recursive: z
          .boolean()
          .optional()
          .default(false)
          .describe('删除文件夹时是否递归删除内部全部内容'),
        force: z.boolean().optional().default(false).describe('路径不存在时是否忽略报错'),
      },
    },
    async ({ path: inputPath, recursive, force }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.delete, 'filesystem.delete');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        assertSafeDeleteTarget(targetPath);

        const lstat = await fs.lstat(targetPath).catch((err) => {
          if (force && (err as NodeJS.ErrnoException).code === 'ENOENT') {
            return null;
          }
          throw err;
        });

        if (!lstat) {
          return formatJsonResult({
            success: true,
            path: targetPath,
            deleted: false,
            reason: 'Path did not exist (ignored via force=true)',
          });
        }

        if (lstat.isDirectory() && !recursive) {
          const children = await fs.readdir(targetPath);
          if (children.length > 0) {
            throw new Error(
              `Directory is not empty: ${targetPath}. Set recursive=true to delete it and all its contents.`,
            );
          }
          await fs.rmdir(targetPath);
        } else {
          await fs.rm(targetPath, { recursive, force });
        }

        return formatJsonResult({
          success: true,
          path: targetPath,
          deleted: true,
          type: getEntryType(lstat),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_chmod',
      title: 'Change File or Directory Permissions',
      description: '修改文件或文件夹的系统权限（如 755、644），可选递归修改目录内容权限。',
      category: 'filesystem',
      auditCategory: 'write',
      inputSchema: {
        path: z.string().describe('目标文件或文件夹路径'),
        mode: z.string().describe('八进制权限字符串，如 "755"、"644"、"0700"'),
        recursive: z.boolean().optional().default(false).describe('如果是文件夹，是否递归应用权限'),
      },
    },
    async ({ path: inputPath, mode, recursive }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.chmod, 'filesystem.chmod');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const numericMode = parseOctalMode(mode);

        let updatedCount = 0;
        const applyChmod = async (currentPath: string): Promise<void> => {
          await fs.chmod(currentPath, numericMode);
          updatedCount += 1;
          if (!recursive) return;

          const stat = await fs.lstat(currentPath);
          if (stat.isDirectory()) {
            const entries = await fs.readdir(currentPath);
            for (const entry of entries) {
              await applyChmod(path.join(currentPath, entry));
            }
          }
        };

        await applyChmod(targetPath);
        const stat = await fs.stat(targetPath);

        return formatJsonResult({
          success: true,
          path: targetPath,
          modeOctal: formatModeOctal(stat.mode),
          modeSymbolic: formatModeSymbolic(stat.mode),
          updatedCount,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_chown',
      title: 'Change File or Directory Owner (uid/gid)',
      description: '修改文件或文件夹的所有者 UID 和所属组 GID（需系统权限允许）。',
      category: 'filesystem',
      auditCategory: 'write',
      inputSchema: {
        path: z.string().describe('目标文件或文件夹路径'),
        uid: z.number().int().min(0).describe('目标用户 UID'),
        gid: z.number().int().min(0).describe('目标用户组 GID'),
        recursive: z.boolean().optional().default(false).describe('如果是文件夹，是否递归修改'),
      },
    },
    async ({ path: inputPath, uid, gid, recursive }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.chown, 'filesystem.chown');
        const targetPath = await resolveAuthorizedPath(inputPath, config);

        let updatedCount = 0;
        const applyChown = async (currentPath: string): Promise<void> => {
          await fs.chown(currentPath, uid, gid);
          updatedCount += 1;
          if (!recursive) return;

          const stat = await fs.lstat(currentPath);
          if (stat.isDirectory()) {
            const entries = await fs.readdir(currentPath);
            for (const entry of entries) {
              await applyChown(path.join(currentPath, entry));
            }
          }
        };

        await applyChown(targetPath);
        return formatJsonResult({
          success: true,
          path: targetPath,
          uid,
          gid,
          updatedCount,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_search',
      title: 'Search Files and Directories by Name',
      description:
        '高速并发按名称关键字或通配符（* 和 ?）搜索文件与文件夹，默认自动忽略 node_modules/dist/.git 等构建目录。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        directory: z.string().describe('搜索起始目录'),
        pattern: z.string().min(1).describe('名称匹配关键字或通配符（如 "*.ts" 或 "config"）'),
        extensions: z.array(z.string()).optional().describe('可选文件扩展名过滤，如 ["ts", "tsx"]'),
        excludeDirs: z.array(z.string()).optional().describe('额外排除的目录名'),
        includeHidden: z.boolean().optional().default(false).describe('是否包含隐藏文件'),
        maxResults: z
          .number()
          .int()
          .min(1)
          .max(1000)
          .optional()
          .default(150)
          .describe('最大返回结果数'),
      },
    },
    async ({ directory, pattern, extensions, excludeDirs, includeHidden, maxResults }) => {
      const startedAt = Date.now();
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const rootDir = await resolveAuthorizedPath(directory, config);
        const stat = await fs.stat(rootDir);
        if (!stat.isDirectory()) {
          throw new Error(`Search root is not a directory: ${rootDir}`);
        }

        const hasGlob = pattern.includes('*') || pattern.includes('?');
        const regex = hasGlob
          ? new RegExp(
              `^${pattern
                .replace(/[.+^${}()|[\]\\]/g, '\\$&')
                .replace(/\*/g, '.*')
                .replace(/\?/g, '.')}$`,
              'i',
            )
          : null;
        const lowerNeedle = pattern.toLowerCase();
        const excludeSet = new Set([...DEFAULT_EXCLUDE_DIRS, ...(excludeDirs ?? [])]);
        const extSet = normalizeExtensions(extensions);

        const matches: Array<{ name: string; path: string; type: string }> = [];
        const queue: string[] = [rootDir];

        while (queue.length > 0 && matches.length < maxResults) {
          const batch = queue.splice(0, 16);
          const batchResults = await Promise.all(
            batch.map(async (dir) => ({
              dir,
              entries: await fs.readdir(dir, { withFileTypes: true }).catch(() => []),
            })),
          );

          for (const { dir, entries } of batchResults) {
            for (const entry of entries) {
              if (matches.length >= maxResults) break;
              if (!includeHidden && entry.name.startsWith('.')) continue;

              const isDir = entry.isDirectory();
              if (isDir && excludeSet.has(entry.name)) continue;

              const fullPath = path.join(dir, entry.name);
              const isMatch = regex
                ? regex.test(entry.name)
                : entry.name.toLowerCase().includes(lowerNeedle);

              if (isMatch) {
                if (isDir || !extSet || extSet.has(path.extname(entry.name).toLowerCase())) {
                  matches.push({
                    name: entry.name,
                    path: fullPath,
                    type: isDir ? 'directory' : entry.isSymbolicLink() ? 'symlink' : 'file',
                  });
                }
              }

              if (isDir) {
                queue.push(fullPath);
              }
            }
            if (matches.length >= maxResults) break;
          }
        }

        return formatJsonResult({
          directory: rootDir,
          pattern,
          totalMatches: matches.length,
          truncated: matches.length >= maxResults,
          durationMs: Date.now() - startedAt,
          matches,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_search_content',
      title: 'Fast Code & Content Search',
      description:
        '高速搜索目录内代码与文本内容（优先使用 ripgrep 加速，自动回退并发遍历），返回精确文件、行号、列号与上下文行。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        directory: z.string().describe('搜索起始目录'),
        query: z.string().min(1).describe('搜索文本或正则表达式'),
        isRegex: z.boolean().optional().default(false).describe('是否按正则表达式匹配'),
        caseSensitive: z.boolean().optional().default(false).describe('是否区分大小写'),
        extensions: z.array(z.string()).optional().describe('可选扩展名过滤，如 ["ts", "js"]'),
        excludeDirs: z.array(z.string()).optional().describe('额外排除的目录名'),
        contextLines: z
          .number()
          .int()
          .min(0)
          .max(5)
          .optional()
          .default(0)
          .describe('每条匹配附带的上下文行数'),
        includeHidden: z.boolean().optional().default(false).describe('是否包含隐藏目录与文件'),
        maxResults: z
          .number()
          .int()
          .min(1)
          .max(500)
          .optional()
          .default(100)
          .describe('最大返回匹配条数'),
      },
    },
    async ({
      directory,
      query,
      isRegex,
      caseSensitive,
      extensions,
      excludeDirs,
      contextLines,
      includeHidden,
      maxResults,
    }) => {
      const startedAt = Date.now();
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const rootDir = await resolveAuthorizedPath(directory, config);
        const stat = await fs.stat(rootDir);
        if (!stat.isDirectory()) {
          throw new Error(`Search root is not a directory: ${rootDir}`);
        }

        const excludeSet = new Set([...DEFAULT_EXCLUDE_DIRS, ...(excludeDirs ?? [])]);
        const extSet = normalizeExtensions(extensions);

        // Fast native ripgrep path when available
        const rgBin = await resolveRipgrepPath();
        if (rgBin) {
          const rgArgs = ['--json', '--line-number', '--column'];
          if (!isRegex) rgArgs.push('--fixed-strings');
          if (!caseSensitive) rgArgs.push('--ignore-case');
          if (includeHidden) rgArgs.push('--hidden');
          if (contextLines > 0) rgArgs.push('-C', String(contextLines));
          for (const dir of excludeSet) {
            rgArgs.push('--glob', `!**/${dir}/**`);
          }
          if (extSet) {
            for (const ext of extSet) {
              rgArgs.push('--glob', `*${ext}`);
            }
          }
          rgArgs.push('--', query, rootDir);

          const rgRes = await runProcess(rgBin, rgArgs, {
            timeoutMs: 15_000,
            maxOutputBytes: 4 * 1024 * 1024,
          });

          const matches: Array<{
            path: string;
            line: number;
            column: number;
            text: string;
          }> = [];

          for (const rawLine of rgRes.stdout.split(/\r?\n/)) {
            if (!rawLine.trim()) continue;
            try {
              const evt = JSON.parse(rawLine) as {
                type: string;
                data?: {
                  path?: { text?: string };
                  line_number?: number;
                  lines?: { text?: string };
                  submatches?: Array<{ start?: number }>;
                };
              };
              if (evt.type === 'match' && evt.data?.path?.text && evt.data.line_number) {
                const rawText = (evt.data.lines?.text ?? '').replace(/\r?\n$/, '');
                matches.push({
                  path: evt.data.path.text,
                  line: evt.data.line_number,
                  column: (evt.data.submatches?.[0]?.start ?? 0) + 1,
                  text: rawText.length > 260 ? `${rawText.slice(0, 260)}...` : rawText,
                });
                if (matches.length >= maxResults) break;
              }
            } catch {
              continue;
            }
          }

          return formatJsonResult({
            directory: rootDir,
            query,
            engine: 'ripgrep',
            totalMatches: matches.length,
            truncated: matches.length >= maxResults,
            durationMs: Date.now() - startedAt,
            matches,
          });
        }

        // Parallel JS fallback path
        const regex = isRegex ? new RegExp(query, caseSensitive ? '' : 'i') : null;
        const needle = caseSensitive ? query : query.toLowerCase();
        const maxFileBytes = Math.min(config.filesystem.maxReadBytes, 2 * 1024 * 1024);

        const candidateFiles = await collectFilesParallel(rootDir, {
          includeHidden,
          excludeSet,
          extSet,
          maxScanFiles: 25_000,
        });

        const matches: Array<{
          path: string;
          line: number;
          column: number;
          text: string;
          contextBefore?: string[];
          contextAfter?: string[];
        }> = [];

        const CONCURRENCY = 16;
        for (
          let i = 0;
          i < candidateFiles.length && matches.length < maxResults;
          i += CONCURRENCY
        ) {
          const chunk = candidateFiles.slice(i, i + CONCURRENCY);
          const fileMatches = await Promise.all(
            chunk.map(async (fullPath) => {
              const fstat = await fs.stat(fullPath).catch(() => null);
              if (!fstat || fstat.size > maxFileBytes) return [];
              const buf = await fs.readFile(fullPath).catch(() => null);
              if (!buf || buf.includes(0)) return [];

              const text = buf.toString('utf8');
              if (!regex && !caseSensitive && !text.toLowerCase().includes(needle)) return [];
              if (!regex && caseSensitive && !text.includes(needle)) return [];

              const lines = text.split(/\r?\n/);
              const localHits: typeof matches = [];
              for (let idx = 0; idx < lines.length; idx += 1) {
                const lineText = lines[idx];
                let col = -1;
                if (regex) {
                  const m = regex.exec(lineText);
                  if (m) col = m.index + 1;
                } else {
                  const haystack = caseSensitive ? lineText : lineText.toLowerCase();
                  const pos = haystack.indexOf(needle);
                  if (pos >= 0) col = pos + 1;
                }

                if (col > 0) {
                  const item: (typeof matches)[number] = {
                    path: fullPath,
                    line: idx + 1,
                    column: col,
                    text: lineText.length > 260 ? `${lineText.slice(0, 260)}...` : lineText,
                  };
                  if (contextLines > 0) {
                    item.contextBefore = lines.slice(Math.max(0, idx - contextLines), idx);
                    item.contextAfter = lines.slice(idx + 1, idx + 1 + contextLines);
                  }
                  localHits.push(item);
                }
              }
              return localHits;
            }),
          );

          for (const list of fileMatches) {
            for (const hit of list) {
              matches.push(hit);
              if (matches.length >= maxResults) break;
            }
            if (matches.length >= maxResults) break;
          }
        }

        return formatJsonResult({
          directory: rootDir,
          query,
          engine: 'parallel-js',
          scannedFiles: candidateFiles.length,
          totalMatches: matches.length,
          truncated: matches.length >= maxResults,
          durationMs: Date.now() - startedAt,
          matches,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_disk_usage',
      title: 'Get Disk & Directory Usage',
      description: '查看指定路径所在分区的磁盘容量与目录占用统计（文件数、文件夹数、总字节数）。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        path: z.string().describe('目标文件或目录路径'),
        maxFiles: z
          .number()
          .int()
          .min(100)
          .max(50000)
          .optional()
          .default(10000)
          .describe('统计目录时的最大扫描文件数'),
      },
    },
    async ({ path: inputPath, maxFiles }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const targetPath = await resolveAuthorizedPath(inputPath, config);

        const fsStats = await fs.statfs(targetPath);
        const totalBytes = fsStats.bsize * fsStats.blocks;
        const freeBytes = fsStats.bsize * fsStats.bfree;
        const availableBytes = fsStats.bsize * fsStats.bavail;

        let fileCount = 0;
        let dirCount = 0;
        let usedBytes = 0;
        let truncated = false;

        const targetStat = await fs.lstat(targetPath);
        if (targetStat.isFile()) {
          fileCount = 1;
          usedBytes = targetStat.size;
        } else if (targetStat.isDirectory()) {
          const walk = async (dir: string): Promise<void> => {
            if (fileCount + dirCount >= maxFiles) {
              truncated = true;
              return;
            }
            const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
            for (const entry of entries) {
              if (fileCount + dirCount >= maxFiles) {
                truncated = true;
                return;
              }
              const full = path.join(dir, entry.name);
              const s = await fs.lstat(full).catch(() => null);
              if (!s) continue;
              if (s.isDirectory()) {
                dirCount += 1;
                await walk(full);
              } else {
                fileCount += 1;
                usedBytes += s.size;
              }
            }
          };
          await walk(targetPath);
        }

        return formatJsonResult({
          path: targetPath,
          partition: {
            totalBytes,
            freeBytes,
            availableBytes,
            usedPercent:
              totalBytes > 0
                ? Number((((totalBytes - availableBytes) / totalBytes) * 100).toFixed(2))
                : 0,
          },
          directorySummary: {
            fileCount,
            dirCount,
            totalSizeBytes: usedBytes,
            truncated,
          },
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_archive',
      title: 'Compress or Extract Archive (zip / tar.gz)',
      description:
        '跨平台压缩打包多个文件/目录为 .zip，或解压 .zip / .tar.gz / .tgz 归档文件到目标目录。',
      category: 'filesystem',
      auditCategory: 'write',
      inputSchema: {
        action: z.enum(['zip', 'unzip']).describe('操作类型：zip 压缩或 unzip 解压'),
        paths: z.array(z.string()).optional().describe('zip 压缩时要打包的路径列表'),
        sourcePath: z.string().optional().describe('unzip 解压时的压缩包路径'),
        outputPath: z.string().min(1).describe('zip 输出文件路径或 unzip 目标解压目录'),
      },
    },
    async ({ action, paths, sourcePath, outputPath }) => {
      try {
        const config = configStore.get();
        if (action === 'zip') {
          assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
          assertFeatureEnabled(config.filesystem.write, 'filesystem.write');
          if (!paths || paths.length === 0) {
            throw new Error('paths is required when action="zip".');
          }
          const resolvedInputs = await Promise.all(
            paths.map((p) => resolveAuthorizedPath(p, config)),
          );
          const resolvedOut = await resolveAuthorizedPath(outputPath, config);
          await fs.mkdir(path.dirname(resolvedOut), { recursive: true });
          const commonParent = path.dirname(resolvedInputs[0]);
          const relativeNames = resolvedInputs.map(
            (p) => path.relative(commonParent, p) || path.basename(p),
          );
          const resProc =
            process.platform === 'win32'
              ? await runProcess(
                  'powershell.exe',
                  [
                    '-NoProfile',
                    '-NonInteractive',
                    '-Command',
                    `Compress-Archive -LiteralPath @(${resolvedInputs.map((p) => `'${p.replace(/'/g, "''")}'`).join(',')}) -DestinationPath '${resolvedOut.replace(/'/g, "''")}' -Force`,
                  ],
                  { timeoutMs: 120_000, maxOutputBytes: 256 * 1024 },
                )
              : await runProcess('zip', ['-r', resolvedOut, ...relativeNames], {
                  cwd: commonParent,
                  timeoutMs: 120_000,
                  maxOutputBytes: 256 * 1024,
                });
          if (resProc.exitCode !== 0) {
            throw new Error(resProc.stderr.trim() || `zip failed (${resProc.exitCode})`);
          }
          const stat = await fs.stat(resolvedOut);
          return formatJsonResult({
            success: true,
            action: 'zip',
            outputPath: resolvedOut,
            inputCount: resolvedInputs.length,
            sizeBytes: stat.size,
          });
        }

        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        assertFeatureEnabled(config.filesystem.write, 'filesystem.write');
        if (!sourcePath) {
          throw new Error('sourcePath is required when action="unzip".');
        }
        const src = await resolveAuthorizedPath(sourcePath, config);
        const dst = await resolveAuthorizedPath(outputPath, config);
        await fs.mkdir(dst, { recursive: true });
        const lowerSrc = src.toLowerCase();
        const resProc =
          lowerSrc.endsWith('.tar.gz') || lowerSrc.endsWith('.tgz')
            ? await runProcess('tar', ['-xzf', src, '-C', dst], {
                timeoutMs: 120_000,
                maxOutputBytes: 256 * 1024,
              })
            : process.platform === 'win32'
              ? await runProcess(
                  'powershell.exe',
                  [
                    '-NoProfile',
                    '-NonInteractive',
                    '-Command',
                    `Expand-Archive -LiteralPath '${src.replace(/'/g, "''")}' -DestinationPath '${dst.replace(/'/g, "''")}' -Force`,
                  ],
                  { timeoutMs: 120_000, maxOutputBytes: 256 * 1024 },
                )
              : await runProcess('unzip', ['-o', src, '-d', dst], {
                  timeoutMs: 120_000,
                  maxOutputBytes: 256 * 1024,
                });
        if (resProc.exitCode !== 0) {
          throw new Error(resProc.stderr.trim() || `extract failed (${resProc.exitCode})`);
        }
        return formatJsonResult({
          success: true,
          action: 'unzip',
          sourcePath: src,
          outputPath: dst,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_hash_file',
      title: 'Compute File Hash / Checksum',
      description: '流式计算文件校验和（支持 sha256、md5、sha1），适用于大文件完整性校验。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        path: z.string().min(1).describe('目标文件路径'),
        algorithm: z
          .enum(['sha256', 'md5', 'sha1'])
          .optional()
          .default('sha256')
          .describe('哈希算法'),
      },
    },
    async ({ path: inputPath, algorithm }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const stat = await fs.stat(targetPath);
        if (!stat.isFile()) {
          throw new Error(`Path is not a regular file: ${targetPath}`);
        }
        const hash = await new Promise<string>((resolve, reject) => {
          const h = createHash(algorithm);
          const stream = createReadStream(targetPath);
          stream.on('data', (chunk) => h.update(chunk));
          stream.on('end', () => resolve(h.digest('hex')));
          stream.on('error', reject);
        });
        return formatJsonResult({
          path: targetPath,
          algorithm,
          sizeBytes: stat.size,
          hash,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_read_image',
      title: 'Read Local Image & Share Link',
      description:
        '读取本机图片文件，同时返回 MCP 原生图像内容块（image）与可直接查看/下载的临时 HTTP/HTTPS 访问链接。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        path: z.string().min(1).describe('图片文件路径'),
        includeBase64: z
          .boolean()
          .optional()
          .default(true)
          .describe('是否在 MCP 返回中附带原生 image 内容块'),
        ttlMinutes: z
          .number()
          .int()
          .min(1)
          .max(240)
          .optional()
          .default(30)
          .describe('临时访问链接有效期（分钟，默认 30）'),
      },
    },
    async ({ path: inputPath, includeBase64, ttlMinutes }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const stat = await fs.stat(targetPath);
        if (!stat.isFile()) {
          throw new Error(`Path is not a regular file: ${targetPath}`);
        }
        if (stat.size > config.filesystem.maxReadBytes) {
          throw new Error(
            `Image size (${stat.size} bytes) exceeds filesystem.maxReadBytes (${config.filesystem.maxReadBytes}).`,
          );
        }

        const mimeType = getMimeTypeForFile(targetPath);
        if (!isImageMimeType(mimeType)) {
          throw new Error(
            `File does not appear to be a supported image (${mimeType}): ${targetPath}`,
          );
        }

        const buf = await fs.readFile(targetPath);
        const artifact = await artifactStore.registerFile(targetPath, {
          mimeType,
          disposition: 'inline',
          ttlMinutes,
        });

        const payload = {
          path: targetPath,
          fileName: artifact.fileName,
          mimeType,
          bytes: stat.size,
          localUrl: artifact.localUrl,
          publicUrl: artifact.publicUrl,
          url: artifact.url,
          downloadUrl: artifact.downloadUrl,
          expiresAt: artifact.expiresAt,
          markdownImage: artifact.markdownImage,
        };

        if (!includeBase64) {
          return formatJsonResult(payload);
        }
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(payload, null, 2),
            },
            {
              type: 'image',
              data: buf.toString('base64'),
              mimeType,
            },
          ],
        };
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'fs_share_file',
      title: 'Generate Temporary File Download/Preview Link',
      description:
        '为任意已授权本地文件生成带签名 Token 的临时 HTTP/HTTPS 预览与下载链接，便于网页端 AI 客户端或用户直接打开下载本地文件。',
      category: 'filesystem',
      auditCategory: 'read',
      inputSchema: {
        path: z.string().min(1).describe('要生成下载/预览链接的本地文件路径'),
        disposition: z
          .enum(['inline', 'attachment'])
          .optional()
          .describe('浏览器打开方式：inline（在线预览）或 attachment（强制下载）'),
        ttlMinutes: z
          .number()
          .int()
          .min(1)
          .max(240)
          .optional()
          .default(30)
          .describe('链接有效期（分钟，默认 30，最长 240）'),
      },
    },
    async ({ path: inputPath, disposition, ttlMinutes }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.filesystem.read, 'filesystem.read');
        const targetPath = await resolveAuthorizedPath(inputPath, config);
        const artifact = await artifactStore.registerFile(targetPath, {
          disposition,
          ttlMinutes,
        });
        return formatJsonResult({
          path: targetPath,
          fileName: artifact.fileName,
          mimeType: artifact.mimeType,
          bytes: artifact.bytes,
          expiresAt: artifact.expiresAt,
          localUrl: artifact.localUrl,
          publicUrl: artifact.publicUrl,
          url: artifact.url,
          downloadUrl: artifact.downloadUrl,
          markdownLink: artifact.markdownLink,
          ...(artifact.markdownImage ? { markdownImage: artifact.markdownImage } : {}),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
