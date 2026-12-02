import React, { useEffect, useState } from 'react';
import { GitBranch } from 'lucide-react';
import { callTool } from '../../../lib/api';
import type { SanitizedConfig } from '../../../types';
import { btnPrimary, btnSecondary, Card, inputCls } from '../../../components/ui';

export interface GitOpsTabProps {
  config: SanitizedConfig | null;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function GitOpsTab({ config, notify }: GitOpsTabProps) {
  const [repoPath, setRepoPath] = useState(config?.git?.defaultRepoPath || '');
  const [gitOutput, setGitOutput] = useState('点击“检查状态”查看 Git 仓库情况。');
  const [commitMsg, setCommitMsg] = useState('');

  useEffect(() => {
    if (config?.git?.defaultRepoPath) {
      setRepoPath((prev) => prev || config.git.defaultRepoPath || '');
    }
  }, [config?.git?.defaultRepoPath]);

  const runGitAction = async (tool: string, extra: Record<string, unknown> = {}) => {
    try {
      const res = await callTool<Record<string, unknown>>(tool, {
        repoPath: repoPath.trim() || undefined,
        ...extra,
      });
      setGitOutput(JSON.stringify(res, null, 2));
      notify(`${tool} 完成`, 'ok');
    } catch (err) {
      const msg = (err as Error).message;
      setGitOutput(`[错误] ${msg}`);
      notify(msg, 'err');
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Card className="p-4 lg:col-span-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <GitBranch className="h-4 w-4 text-indigo-500" />
          <span>Git 仓库操作</span>
        </div>
        <label className="block space-y-1 text-xs">
          <span className="text-slate-500">仓库目录路径</span>
          <input
            type="text"
            value={repoPath}
            onChange={(e) => setRepoPath(e.target.value)}
            placeholder="例如 ~/projects/my-repo"
            className={`${inputCls} font-mono`}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void runGitAction('git_status')}
            className={btnPrimary}
          >
            状态 (Status)
          </button>
          <button
            type="button"
            onClick={() => void runGitAction('git_diff')}
            className={btnSecondary}
          >
            查看 Diff
          </button>
          <button
            type="button"
            onClick={() => void runGitAction('git_log', { limit: 15 })}
            className={btnSecondary}
          >
            提交历史
          </button>
          <button
            type="button"
            onClick={() => void runGitAction('git_sync', { action: 'pull' })}
            className={btnSecondary}
          >
            Pull 拉取
          </button>
        </div>
        <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
          <input
            type="text"
            value={commitMsg}
            onChange={(e) => setCommitMsg(e.target.value)}
            placeholder="输入提交信息（Commit Message）"
            className={inputCls}
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!commitMsg.trim()}
              onClick={() =>
                void runGitAction('git_commit', { message: commitMsg.trim(), addAll: true })
              }
              className={btnPrimary}
            >
              暂存并提交 (git add -A & commit)
            </button>
            <button
              type="button"
              onClick={() => void runGitAction('git_sync', { action: 'push' })}
              className={btnSecondary}
            >
              Push 推送
            </button>
          </div>
        </div>
      </Card>

      <Card className="p-4 lg:col-span-7">
        <h3 className="mb-2 text-xs font-semibold">Git 输出结果</h3>
        <pre className="h-96 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200 whitespace-pre-wrap">
          {gitOutput}
        </pre>
      </Card>
    </div>
  );
}
