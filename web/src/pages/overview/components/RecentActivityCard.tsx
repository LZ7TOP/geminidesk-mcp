import React from 'react';
import { FileCode2 } from 'lucide-react';
import type { AuditEntry, RuntimeLogEntry, ViewKey } from '../../../types';
import { Badge, btnGhost, Card } from '../../../components/ui';

export interface RecentActivityCardProps {
  liveLogs: RuntimeLogEntry[];
  recentAudit: AuditEntry[];
  onJumpView: (view: ViewKey) => void;
  onSelectAudit: (entry: AuditEntry) => void;
}

export function RecentActivityCard({
  liveLogs,
  recentAudit,
  onJumpView,
  onSelectAudit,
}: RecentActivityCardProps) {
  return (
    <Card className="p-4 lg:col-span-5 flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
          <FileCode2 className="h-4 w-4 text-indigo-500" />
          <span>实时运行日志预览</span>
        </h3>
        <button type="button" onClick={() => onJumpView('logs')} className={btnGhost}>
          <span>全部日志 ({liveLogs.length})</span>
        </button>
      </div>

      <div className="h-44 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
        {liveLogs.length === 0 ? (
          <div className="text-slate-500">等待服务输出日志...</div>
        ) : (
          liveLogs.slice(-12).map((entry) => (
            <div
              key={entry.id}
              className={
                entry.level === 'error'
                  ? 'text-rose-400'
                  : entry.level === 'warn'
                    ? 'text-amber-300'
                    : 'text-slate-300'
              }
            >
              {entry.line}
            </div>
          ))
        )}
      </div>

      {recentAudit.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span>近期审计：</span>
          {recentAudit.slice(0, 3).map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => onSelectAudit(a)}
              title="点击查看审计详情"
              className="rounded-full transition hover:opacity-85 active:scale-95 cursor-pointer"
            >
              <Badge tone={a.success ? 'neutral' : 'err'}>{a.action}</Badge>
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}
