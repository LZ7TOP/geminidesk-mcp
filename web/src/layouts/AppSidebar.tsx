import React from 'react';
import { Command, KeyRound } from 'lucide-react';
import type { EnvInfo, SanitizedConfig, ViewKey } from '../types';
import { Badge, BrandLogo, btnSecondary } from '../components/ui';
import { NAV_ITEMS } from './nav';

export interface AppSidebarProps {
  view: ViewKey;
  collapsed: boolean;
  config: SanitizedConfig | null;
  envInfo: EnvInfo | null;
  onSelectView: (view: ViewKey) => void;
  onOpenAuth: () => void;
  onOpenCmdk: () => void;
}

export function AppSidebar({
  view,
  collapsed,
  config,
  envInfo,
  onSelectView,
  onOpenAuth,
  onOpenCmdk,
}: AppSidebarProps) {
  return (
    <aside
      className={`hidden md:flex flex-col border-r border-slate-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-900/95 backdrop-blur-md transition-all duration-200 ${
        collapsed ? 'w-[72px]' : 'w-60'
      }`}
    >
      <div className="flex items-center gap-3 px-4 py-4 border-b border-slate-100 dark:border-slate-800">
        <BrandLogo className="h-9 w-9 shrink-0 drop-shadow-xs" />
        {!collapsed && (
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              {!config?.ui?.title || config.ui.title === 'Local System MCP 控制台'
                ? 'GeminiDesk MCP'
                : config.ui.title}
            </div>
            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {envInfo ? `${envInfo.hostname} · ${envInfo.user.username}` : '本地连接中'}
            </div>
          </div>
        )}
      </div>

      <nav className="flex-1 space-y-1 p-2.5 overflow-y-auto" aria-label="主导航">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.key === view;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelectView(item.key)}
              title={item.label}
              aria-current={active ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium transition cursor-pointer ${
                active
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-100 dark:border-slate-800 p-3 space-y-2">
        {!collapsed && (
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1">
            <span>模式</span>
            <Badge tone={config?.accessMode === 'full' ? 'ok' : 'warn'}>
              {config?.accessMode === 'full' ? 'full' : 'restricted'}
            </Badge>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenAuth}
            className={`${btnSecondary} flex-1 px-2 py-1.5`}
            title="设置 Token"
          >
            <KeyRound className="h-3.5 w-3.5" />
            {!collapsed && <span>Token</span>}
          </button>
          {!collapsed && (
            <button
              type="button"
              onClick={onOpenCmdk}
              className={`${btnSecondary} px-2.5 py-1.5`}
              title="命令面板 (Cmd+K)"
            >
              <Command className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
