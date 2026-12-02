import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ConfigStore } from '../config.js';
import { runProcess } from '../utils/exec.js';
import {
  assertFeatureEnabled,
  formatErrorResult,
  formatJsonResult,
  resolveAuthorizedPath,
} from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

async function execGit(configStore: ConfigStore, repoPath: string | undefined, args: string[]) {
  const config = configStore.get();
  assertFeatureEnabled(config.git.enabled, 'git');
  const cwd = await resolveAuthorizedPath(repoPath ?? config.git.defaultRepoPath, config);
  const res = await runProcess(config.git.binaryPath, args, {
    cwd,
    timeoutMs: config.terminal.timeoutMs,
    maxOutputBytes: config.terminal.maxOutputBytes,
  });
  return { cwd, res };
}

export function registerGitTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  registry.register(
    server,
    {
      name: 'git_status',
      title: 'Git Repository Status',
      description: '查看 Git 仓库当前分支、远端同步状态以及暂存/未暂存/未跟踪文件列表。',
      category: 'git',
      auditCategory: 'read',
      inputSchema: {
        repoPath: z.string().optional().describe('Git 仓库路径，留空使用默认仓库路径'),
      },
    },
    async ({ repoPath }) => {
      try {
        const { cwd, res } = await execGit(configStore, repoPath, [
          'status',
          '--porcelain=v1',
          '-b',
        ]);
        if (res.exitCode !== 0) {
          throw new Error(res.stderr.trim() || `git status failed (${res.exitCode})`);
        }
        const lines = res.stdout.split(/\r?\n/).filter(Boolean);
        let branch = '';
        const changes: Array<{ status: string; path: string }> = [];

        for (const line of lines) {
          if (line.startsWith('## ')) {
            branch = line.slice(3).trim();
          } else if (line.length >= 4) {
            changes.push({
              status: line.slice(0, 2).trim() || line.slice(0, 2),
              path: line.slice(3).trim(),
            });
          }
        }

        return formatJsonResult({
          repoPath: cwd,
          branch,
          clean: changes.length === 0,
          changeCount: changes.length,
          changes,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'git_log',
      title: 'Git Commit History',
      description: '查看 Git 仓库近期提交日志（哈希、作者、时间、提交信息）。',
      category: 'git',
      auditCategory: 'read',
      inputSchema: {
        repoPath: z.string().optional().describe('Git 仓库路径'),
        limit: z.number().int().min(1).max(200).optional().default(20).describe('返回提交条数'),
      },
    },
    async ({ repoPath, limit }) => {
      try {
        const { cwd, res } = await execGit(configStore, repoPath, [
          'log',
          '-n',
          String(limit),
          '--pretty=format:%H%x1f%h%x1f%an%x1f%ad%x1f%s',
          '--date=iso',
        ]);
        if (res.exitCode !== 0) {
          throw new Error(res.stderr.trim() || `git log failed (${res.exitCode})`);
        }

        const commits = res.stdout
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => {
            const [hash, shortHash, author, date, subject] = line.split('\x1f');
            return { hash, shortHash, author, date, subject };
          });

        return formatJsonResult({
          repoPath: cwd,
          count: commits.length,
          commits,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'git_diff',
      title: 'Git Diff Viewer',
      description: '查看 Git 工作区或暂存区的代码变更内容。',
      category: 'git',
      auditCategory: 'read',
      inputSchema: {
        repoPath: z.string().optional().describe('Git 仓库路径'),
        staged: z.boolean().optional().default(false).describe('是否查看已暂存变更 (--cached)'),
        file: z.string().optional().describe('可选仅查看指定文件的 diff'),
      },
    },
    async ({ repoPath, staged, file }) => {
      try {
        const args = ['diff'];
        if (staged) args.push('--cached');
        if (file) args.push('--', file);
        const { cwd, res } = await execGit(configStore, repoPath, args);
        if (res.exitCode !== 0) {
          throw new Error(res.stderr.trim() || `git diff failed (${res.exitCode})`);
        }
        return formatJsonResult({
          repoPath: cwd,
          staged,
          file: file ?? null,
          diff: res.stdout || '(无差异)',
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'git_branch',
      title: 'Git Branch Operations',
      description: '列出、创建、切换或删除 Git 分支。',
      category: 'git',
      auditCategory: 'write',
      inputSchema: {
        repoPath: z.string().optional().describe('Git 仓库路径'),
        action: z
          .enum(['list', 'create', 'checkout', 'delete'])
          .default('list')
          .describe('分支操作类型'),
        name: z.string().optional().describe('分支名称（create/checkout/delete 时必填）'),
      },
    },
    async ({ repoPath, action, name }) => {
      try {
        if (action === 'list') {
          const { cwd, res } = await execGit(configStore, repoPath, ['branch', '-a']);
          if (res.exitCode !== 0) {
            throw new Error(res.stderr.trim() || 'git branch failed');
          }
          const branches = res.stdout
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .map((l) => ({
              current: l.startsWith('* '),
              name: l.replace(/^\*\s+/, ''),
            }));
          return formatJsonResult({ repoPath: cwd, branches });
        }

        if (!name || !name.trim()) {
          throw new Error(`Branch name is required for action "${action}".`);
        }

        const args =
          action === 'create'
            ? ['checkout', '-b', name.trim()]
            : action === 'checkout'
              ? ['checkout', name.trim()]
              : ['branch', '-d', name.trim()];

        const { cwd, res } = await execGit(configStore, repoPath, args);
        if (res.exitCode !== 0) {
          throw new Error(res.stderr.trim() || res.stdout.trim() || `git ${action} failed`);
        }

        return formatJsonResult({
          success: true,
          repoPath: cwd,
          action,
          branch: name.trim(),
          output: res.stdout.trim() || res.stderr.trim(),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'git_commit',
      title: 'Git Stage & Commit',
      description: '暂存指定文件或全部更改并提交 Git Commit。',
      category: 'git',
      auditCategory: 'write',
      inputSchema: {
        repoPath: z.string().optional().describe('Git 仓库路径'),
        message: z.string().min(1).describe('Commit 提交说明'),
        addAll: z.boolean().optional().default(true).describe('是否自动 git add -A 暂存全部改动'),
        files: z.array(z.string()).optional().describe('仅暂存指定文件列表（设置后忽略 addAll）'),
      },
    },
    async ({ repoPath, message, addAll, files }) => {
      try {
        if (files && files.length > 0) {
          const addRes = await execGit(configStore, repoPath, ['add', '--', ...files]);
          if (addRes.res.exitCode !== 0) {
            throw new Error(addRes.res.stderr.trim() || 'git add failed');
          }
        } else if (addAll) {
          const addRes = await execGit(configStore, repoPath, ['add', '-A']);
          if (addRes.res.exitCode !== 0) {
            throw new Error(addRes.res.stderr.trim() || 'git add -A failed');
          }
        }

        const { cwd, res } = await execGit(configStore, repoPath, ['commit', '-m', message]);
        if (res.exitCode !== 0) {
          throw new Error(res.stderr.trim() || res.stdout.trim() || 'git commit failed');
        }

        return formatJsonResult({
          success: true,
          repoPath: cwd,
          message,
          output: res.stdout.trim(),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'git_sync',
      title: 'Git Pull / Push / Fetch',
      description: '执行 Git 远端同步操作（pull、push 或 fetch）。',
      category: 'git',
      auditCategory: 'control',
      inputSchema: {
        repoPath: z.string().optional().describe('Git 仓库路径'),
        action: z.enum(['pull', 'push', 'fetch']).describe('同步动作'),
        remote: z.string().optional().describe('远端名称（如 origin）'),
        branch: z.string().optional().describe('分支名称'),
      },
    },
    async ({ repoPath, action, remote, branch }) => {
      try {
        const args: string[] = [action];
        if (remote) args.push(remote);
        if (branch) args.push(branch);

        const { cwd, res } = await execGit(configStore, repoPath, args);
        if (res.exitCode !== 0) {
          throw new Error(res.stderr.trim() || res.stdout.trim() || `git ${action} failed`);
        }

        return formatJsonResult({
          success: true,
          repoPath: cwd,
          action,
          output: [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n') || 'Done',
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'git_stash',
      title: 'Git Stash Operations',
      description: '查看、暂存（push）、弹出（pop）、应用（apply）或丢弃（drop）Git Stash 记录。',
      category: 'git',
      auditCategory: 'write',
      inputSchema: {
        repoPath: z.string().optional().describe('Git 仓库路径'),
        action: z
          .enum(['list', 'push', 'pop', 'apply', 'drop'])
          .optional()
          .default('list')
          .describe('Stash 操作类型'),
        message: z.string().optional().describe('push 时的备注信息'),
        index: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('pop/apply/drop 时的 stash@{index} 编号'),
        includeUntracked: z
          .boolean()
          .optional()
          .default(false)
          .describe('push 时是否包含未跟踪文件 (-u)'),
      },
    },
    async ({ repoPath, action, message, index, includeUntracked }) => {
      try {
        const args = ['stash', action];
        if (action === 'push') {
          if (includeUntracked) args.push('-u');
          if (message && message.trim()) args.push('-m', message.trim());
        } else if (action !== 'list' && index !== undefined) {
          args.push(`stash@{${index}}`);
        }

        const { cwd, res } = await execGit(configStore, repoPath, args);
        if (res.exitCode !== 0) {
          throw new Error(res.stderr.trim() || res.stdout.trim() || `git stash ${action} failed`);
        }
        const output = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n');
        return formatJsonResult({
          success: true,
          repoPath: cwd,
          action,
          ...(action === 'list'
            ? {
                entries: output ? output.split(/\r?\n/).filter(Boolean) : [],
              }
            : { output: output || 'Done' }),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
