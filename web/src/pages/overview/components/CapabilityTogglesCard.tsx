import React from 'react';
import {
  ArrowUpRight,
  Bot,
  Database,
  FolderOpen,
  GitBranch,
  Globe,
  Layers,
  Server,
  Terminal,
} from 'lucide-react';
import type { SanitizedConfig, ViewKey } from '../../../types';
import { Badge, btnGhost, Card } from '../../../components/ui';

export type ToggleableCapability =
  'terminal' | 'services' | 'git' | 'mysql' | 'apps' | 'antigravity' | 'browser';

export interface CapabilityTogglesCardProps {
  config: SanitizedConfig | null;
  onJumpView: (view: ViewKey) => void;
  onToggleCapability: (key: ToggleableCapability) => void;
}

export function CapabilityTogglesCard({
  config,
  onJumpView,
  onToggleCapability,
}: CapabilityTogglesCardProps) {
  const items: Array<{
    key: ToggleableCapability;
    title: string;
    enabled: boolean;
    icon: React.ComponentType<{ className?: string }>;
    jump: ViewKey;
  }> = [
    {
      key: 'terminal',
      title: '流式终端执行',
      enabled: config?.terminal.enabled ?? false,
      icon: Terminal,
      jump: 'terminal',
    },
    {
      key: 'services',
      title: '系统服务与端口',
      enabled: config?.services.enabled ?? false,
      icon: Server,
      jump: 'ops',
    },
    {
      key: 'git',
      title: 'Git 快捷管理',
      enabled: config?.git.enabled ?? false,
      icon: GitBranch,
      jump: 'ops',
    },
    {
      key: 'mysql',
      title: 'MySQL 数据库',
      enabled: config?.mysql.enabled ?? false,
      icon: Database,
      jump: 'ops',
    },
    {
      key: 'apps',
      title: '常用软件预设',
      enabled: config?.apps.enabled ?? false,
      icon: Layers,
      jump: 'ops',
    },
    {
      key: 'antigravity',
      title: 'Antigravity 模型协同',
      enabled: config?.antigravity?.enabled ?? false,
      icon: Bot,
      jump: 'antigravity',
    },
    {
      key: 'browser',
      title: '浏览器控制与巡检',
      enabled: config?.browser?.enabled ?? true,
      icon: Globe,
      jump: 'ops',
    },
  ];

  return (
    <Card className="p-4 lg:col-span-7 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          核心能力开关与工作区直达（点击开关实时生效）
        </h3>
        <button type="button" onClick={() => onJumpView('files')} className={btnGhost}>
          <span>进入工作区</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.key}
              className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 px-3 py-2.5"
            >
              <button
                type="button"
                onClick={() => onJumpView(item.jump)}
                className="flex items-center gap-2.5 text-left min-w-0 hover:text-indigo-500"
              >
                <Icon className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                  {item.title}
                </span>
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={item.enabled}
                onClick={() => onToggleCapability(item.key)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  item.enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    item.enabled ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => onJumpView('files')}
          className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 px-3 py-2.5 text-left hover:border-indigo-400/50 cursor-pointer"
        >
          <span className="flex items-center gap-2.5 text-xs font-medium text-slate-800 dark:text-slate-200">
            <FolderOpen className="h-4 w-4 text-indigo-500" />
            <span>双栏文件与代码行号检索</span>
          </span>
          <Badge tone="ok">就绪</Badge>
        </button>
      </div>
    </Card>
  );
}
