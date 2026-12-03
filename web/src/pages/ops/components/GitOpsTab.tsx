import React, { useEffect, useState } from 'react';
import { GitBranch } from 'lucide-react';
import { callTool } from '../../../lib/api';
import type { SanitizedConfig } from '../../../types';
import { btnPrimary, btnSecondary, Card, FormInput, IconTile } from '../../../components/ui';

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
      <Card className="p-5 lg:col-span-5 space-y-3.5">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-[var(--text-main)]">
          <IconTile tone="amber" size="sm" variant="solid">
            <GitBranch className="h-3.5 w-3.5" />
          </IconTile>
          <span>Git 仓库操作</span>
        </div>
        <FormInput
          kind="text"
          mono
          label="仓库目录路径"
          value={repoPath}
          onValueChange={setRepoPath}
          placeholder="例如 ~/projects/my-repo"
        />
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
        <div className="border-t border-[var(--border-subtle)] pt-3.5 space-y-2.5">
          <FormInput
            kind="text"
            label="提交信息"
            value={commitMsg}
            onValueChange={setCommitMsg}
            placeholder="输入提交信息（Commit Message）"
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
