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
import { btnDanger, btnGhost, btnPrimary, btnSecondary } from '../components/ui';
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
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 px-4 backdrop-blur-md">
      <div className="flex items-center gap-2.5 min-w-0">
        <button type="button" onClick={onToggleNav} aria-label="切换导航栏" className={btnGhost}>
          <Menu className="h-4 w-4" />
        </button>
        <nav aria-label="页面面包屑" className="flex items-center gap-1.5 min-w-0 text-xs">
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <Home className="h-3.5 w-3.5 text-indigo-500" />
            <span className="hidden sm:inline font-medium">控制台</span>
          </button>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600" />
          <span className="hidden md:inline text-slate-400 dark:text-slate-500 shrink-0">
            {currentNav.group}
          </span>
          <ChevronRight className="hidden md:inline h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600" />
          <h1 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
            {currentNav.label}
          </h1>
        </nav>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium shrink-0 ${
            online
              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
          }`}
          title={online ? '服务在线' : '连接断开'}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-rose-500'}`}
          />
          <span className="hidden sm:inline">{online ? '在线' : '离线'}</span>
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onQuickStart}
          disabled={quickBusy !== null}
          className={btnPrimary}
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
          className={btnDanger}
        >
          {quickBusy === 'stop' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <PowerOff className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">一键关闭</span>
        </button>
        <button
          type="button"
          onClick={onCycleTheme}
          title={`切换外观（当前：${theme}）`}
          className={btnSecondary}
        >
          {theme === 'light' ? (
            <Sun className="h-3.5 w-3.5" />
          ) : theme === 'dark' ? (
            <Moon className="h-3.5 w-3.5" />
          ) : (
            <SunMoon className="h-3.5 w-3.5" />
          )}
        </button>
        <button type="button" onClick={onRefresh} title="刷新工作台数据" className={btnSecondary}>
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
        {consoleGateEnabled && onLockConsole && (
          <button
            type="button"
            onClick={onLockConsole}
            title="立即锁定控制台（需重新验证通行密钥或密码）"
            className={btnSecondary}
          >
            <Lock className="h-3.5 w-3.5 text-indigo-500" />
            <span className="hidden md:inline">锁屏</span>
          </button>
        )}
      </div>
    </header>
  );
}
