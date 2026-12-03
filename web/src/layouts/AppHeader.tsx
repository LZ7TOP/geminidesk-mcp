import React from 'react';
import {
  ChevronRight,
  Home,
  Loader2,
  Lock,
  Menu,
  Moon,
  Power,
  PowerOff,
  RefreshCw,
  Sun,
  SunMoon,
} from 'lucide-react';
import type { ViewKey } from '../types';
import type { ThemeMode } from '../hooks/useTheme';
import { btnDanger, btnPrimary, btnSecondary, IconActionButton, IconTile } from '../components/ui';
import type { NavItem } from './nav';

export interface AppHeaderProps {
  currentNav: NavItem;
  online: boolean;
  quickBusy: 'start' | 'stop' | null;
  theme: ThemeMode;
  onToggleNav: () => void;
  onGoHome: () => void;
  onQuickStart: () => void;
  onQuickStop: () => void;
  onCycleTheme: () => void;
  onRefresh: () => void;
  consoleGateEnabled?: boolean;
  onLockConsole?: () => void;
  onSelectView?: (view: ViewKey) => void;
}

export function AppHeader({
  currentNav,
  online,
  quickBusy,
  theme,
  onToggleNav,
  onGoHome,
  onQuickStart,
  onQuickStop,
  onCycleTheme,
  onRefresh,
  consoleGateEnabled,
  onLockConsole,
}: AppHeaderProps) {
  const NavIcon = currentNav.icon;
  const themeLabel =
    theme === 'light'
      ? '切换外观（当前：浅色模式）'
      : theme === 'dark'
        ? '切换外观（当前：深色模式）'
        : '切换外观（当前：跟随系统）';

  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-glass)] px-4 sm:px-6 backdrop-blur-2xl">
      <div className="flex items-center gap-3 min-w-0">
        <IconActionButton
          label="展开 / 收起导航栏"
          size="md"
          tooltipPlacement="bottom"
          onClick={onToggleNav}
        >
          <Menu className="h-4 w-4" />
        </IconActionButton>

        <IconTile
          tone={currentNav.tone}
          size="sm"
          variant="solid"
          className="hidden sm:inline-flex"
        >
          <NavIcon className="h-3.5 w-3.5" />
        </IconTile>

        <nav aria-label="页面面包屑" className="flex items-center gap-1.5 min-w-0 text-xs">
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-main)] transition-colors cursor-pointer shrink-0"
          >
            <Home className="h-3.5 w-3.5 text-[#0071e3] dark:text-[#0a84ff]" />
            <span className="hidden sm:inline font-medium">控制台</span>
          </button>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]/60" />
          <span className="hidden md:inline text-[var(--text-muted)] shrink-0">
            {currentNav.group}
          </span>
          <ChevronRight className="hidden md:inline h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]/60" />
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text-main)]">
            {currentNav.label}
          </h1>
        </nav>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium shrink-0 ${
            online
              ? 'bg-[#34c759]/12 text-[#1d7a36] dark:bg-[#30d158]/20 dark:text-[#63e686]'
              : 'bg-[#ff3b30]/12 text-[#c81e15] dark:bg-[#ff453a]/20 dark:text-[#ff837c]'
          }`}
          title={online ? '服务在线' : '连接断开'}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-[#34c759]' : 'bg-[#ff3b30]'}`}
          />
          <span className="hidden sm:inline">{online ? '在线' : '离线'}</span>
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onQuickStart}
          disabled={quickBusy !== null}
          className={`${btnPrimary} h-8 px-3.5`}
        >
          {quickBusy === 'start' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Power className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">一键启动</span>
        </button>
        <button
          type="button"
          onClick={onQuickStop}
          disabled={quickBusy !== null}
          className={`${btnDanger} h-8 px-3.5`}
        >
          {quickBusy === 'stop' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <PowerOff className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">一键关闭</span>
        </button>
        <IconActionButton
          label={themeLabel}
          variant="surface"
          size="md"
          tooltipPlacement="bottom"
          onClick={onCycleTheme}
        >
          {theme === 'light' ? (
            <Sun className="h-4 w-4 text-amber-500" />
          ) : theme === 'dark' ? (
            <Moon className="h-4 w-4 text-[#64b5ff]" />
          ) : (
            <SunMoon className="h-4 w-4" />
          )}
        </IconActionButton>
        <IconActionButton
          label="刷新工作台数据"
          variant="surface"
          size="md"
          tooltipPlacement="bottom"
          onClick={onRefresh}
        >
          <RefreshCw className="h-4 w-4" />
        </IconActionButton>
        {consoleGateEnabled && onLockConsole && (
          <button
            type="button"
            onClick={onLockConsole}
            title="立即锁定控制台（需重新验证通行密钥或密码）"
            className={`${btnSecondary} h-8 px-3`}
          >
            <Lock className="h-3.5 w-3.5 text-[#0071e3] dark:text-[#0a84ff]" />
            <span className="hidden md:inline">锁屏</span>
          </button>
        )}
      </div>
    </header>
  );
}
