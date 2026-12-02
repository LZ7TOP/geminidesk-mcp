import React from 'react';
import { Plus, Terminal as TermIcon, X } from 'lucide-react';
import { Badge, btnGhost } from '../../../components/ui';
import type { TermTab } from '../types';

export interface TerminalTabBarProps {
  tabs: TermTab[];
  activeTab: TermTab;
  isRunning: boolean;
  onSelectTab: (id: number) => void;
  onCloseTab: (id: number) => void;
  onCreateTab: () => void;
}

export function TerminalTabBar({
  tabs,
  activeTab,
  isRunning,
  onSelectTab,
  onCloseTab,
  onCreateTab,
}: TerminalTabBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {tabs.map((tab) => {
          const active = tab.id === activeTab.id;
          return (
            <div
              key={tab.id}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-medium ${
                active
                  ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className="inline-flex items-center gap-1.5 cursor-pointer"
              >
                <TermIcon className="h-3.5 w-3.5" />
                <span>{tab.title}</span>
                {tab.runId && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                )}
              </button>
              {tabs.length > 1 && (
                <button
                  type="button"
                  onClick={() => onCloseTab(tab.id)}
                  aria-label={`关闭 ${tab.title}`}
                  className="rounded p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
        <button type="button" onClick={onCreateTab} className={btnGhost}>
          <Plus className="h-3.5 w-3.5" />
          <span>新建标签</span>
        </button>
      </div>
      <Badge tone={isRunning ? 'ok' : 'neutral'}>{activeTab.meta}</Badge>
    </div>
  );
}
