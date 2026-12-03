import React, { useMemo } from 'react';
import { Command, KeyRound } from 'lucide-react';
import type { EnvInfo, SanitizedConfig, ViewKey } from '../types';
import { Badge, BrandLogo, btnSecondary, IconTile } from '../components/ui';
import { NAV_ITEMS, type NavItem } from './nav';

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
  const groupedItems = useMemo(() => {
    const groups: Array<{ title: string; items: NavItem[] }> = [];
    for (const item of NAV_ITEMS) {
      let bucket = groups.find((g) => g.title === item.group);
      if (!bucket) {
        bucket = { title: item.group, items: [] };
        groups.push(bucket);
      }
      bucket.items.push(item);
    }
    return groups;
  }, []);

  return (
    <aside
      className={`hidden md:flex flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-glass)] backdrop-blur-2xl transition-all duration-200 ${
        collapsed ? 'w-[76px]' : 'w-[252px]'
      }`}
    >
      <div className="flex items-center gap-3 px-4 py-4 border-b border-[var(--border-subtle)]">
        <BrandLogo className="h-9 w-9 shrink-0 rounded-[10px] drop-shadow-xs" />
        {!collapsed && (
          <div className="min-w-0">
            <div className="truncate text-[14px] font-semibold tracking-tight text-[var(--text-main)]">
              {!config?.ui?.title || config.ui.title === 'Local System MCP 控制台'
                ? 'GeminiDesk MCP'
                : config.ui.title}
            </div>
            <div className="truncate text-[11px] text-[var(--text-muted)]">
              {envInfo ? `${envInfo.hostname} · ${envInfo.user.username}` : '本地连接中'}
            </div>
          </div>
        )}
      </div>

      <nav className="flex-1 space-y-4 px-2.5 py-3.5 overflow-y-auto" aria-label="主导航">
        {groupedItems.map((group) => (
          <div key={group.title} className="space-y-1">
            {!collapsed && (
              <div className="px-3 pb-1 text-[10.5px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                {group.title}
              </div>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = item.key === view;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelectView(item.key)}
                  title={item.label}
                  aria-current={active ? 'page' : undefined}
                  className={`group flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-[13px] font-medium transition-all duration-150 cursor-pointer ${
                    collapsed ? 'justify-center' : ''
                  } ${
                    active
                      ? 'bg-[#0071e3]/12 dark:bg-[#0a84ff]/20 text-[#0071e3] dark:text-[#64b5ff] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-black/[0.045] dark:hover:bg-white/[0.07] hover:text-[var(--text-main)]'
                  }`}
                >
                  <IconTile
                    tone={item.tone}
                    size="sm"
                    variant={active ? 'solid' : 'soft'}
                    className="group-hover:scale-105"
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </IconTile>
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="border-t border-[var(--border-subtle)] p-3 space-y-2.5">
        {!collapsed && (
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] px-1.5">
            <span>运行模式</span>
            <Badge tone={config?.accessMode === 'full' ? 'ok' : 'warn'}>
              {config?.accessMode === 'full' ? 'full' : 'restricted'}
            </Badge>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenAuth}
            className={`${btnSecondary} flex-1 h-8 px-2.5`}
            title="设置 Token"
          >
            <KeyRound className="h-3.5 w-3.5 text-[#0071e3] dark:text-[#0a84ff]" />
            {!collapsed && <span>Token</span>}
          </button>
          {!collapsed && (
            <button
              type="button"
              onClick={onOpenCmdk}
              className={`${btnSecondary} h-8 px-2.5`}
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
