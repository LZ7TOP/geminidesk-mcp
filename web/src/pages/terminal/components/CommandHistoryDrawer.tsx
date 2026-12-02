import React from 'react';
import { History } from 'lucide-react';
import { Card } from '../../../components/ui';
import styles from '../TerminalPage.module.css';
import type { QuickCommand } from '../types';

export interface CommandHistoryDrawerProps {
  quickCommands: QuickCommand[];
  history: string[];
  onPickCommand: (cmd: string) => void;
}

export function CommandHistoryDrawer({
  quickCommands,
  history,
  onPickCommand,
}: CommandHistoryDrawerProps) {
  return (
    <Card className={`p-4 lg:col-span-3 flex flex-col gap-4 ${styles.terminalHeight}`}>
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-slate-900 dark:text-white">常用指令</h3>
        <div className="flex flex-wrap gap-1.5">
          {quickCommands.map((q) => (
            <button
              key={q.label}
              type="button"
              onClick={() => onPickCommand(q.cmd)}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-[11px] hover:border-indigo-400 cursor-pointer"
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-auto space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
          <History className="h-3.5 w-3.5 text-slate-400" />
          <span>执行历史</span>
        </div>
        {history.length === 0 ? (
          <p className="text-xs text-slate-400">暂无记录</p>
        ) : (
          <ul className="space-y-1">
            {history.map((h) => (
              <li key={h}>
                <button
                  type="button"
                  onClick={() => onPickCommand(h)}
                  className="w-full truncate rounded-lg px-2 py-1.5 text-left font-mono text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  title={h}
                >
                  $ {h}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
