import React from 'react';
import {
  Activity,
  BarChart3,
  Check,
  Clock,
  Download,
  Loader2,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
} from 'lucide-react';
import { PRISM_THEMES } from '../constants';
import type { OfficialQuotaBucketWithGroup, OfficialSnapshot, PrismThemeKey } from '../types';
import { formatResetCountdown, getBucketTone } from '../utils';
import { AntigravityLogo } from './ProviderBrandIcon';
import { TelemetryPopover } from './TelemetryPopover';

export interface StudioHeaderProps {
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  official: OfficialSnapshot | null;
  officialBuckets: OfficialQuotaBucketWithGroup[];
  conversationCount: number;
  nowMs: number;
  statsOpen: boolean;
  onToggleStats: () => void;
  onCloseStats: () => void;
  statsRef: React.RefObject<HTMLDivElement | null>;
  prismTheme: PrismThemeKey;
  themeMenuOpen: boolean;
  onToggleThemeMenu: () => void;
  onSelectPrismTheme: (key: PrismThemeKey) => void;
  themeRef: React.RefObject<HTMLDivElement | null>;
  refreshingOfficial: boolean;
  onSyncAll: () => void;
  updatingCli: boolean;
  onUpdateCli: () => void;
}

export function StudioHeader({
  sidebarCollapsed,
  onToggleSidebar,
  official,
  officialBuckets,
  conversationCount,
  nowMs,
  statsOpen,
  onToggleStats,
  onCloseStats,
  statsRef,
  prismTheme,
  themeMenuOpen,
  onToggleThemeMenu,
  onSelectPrismTheme,
  themeRef,
  refreshingOfficial,
  onSyncAll,
  updatingCli,
  onUpdateCli,
}: StudioHeaderProps) {
  return (
    <header
      className="relative z-20 flex flex-wrap items-center justify-between gap-2.5 border-b px-3.5 py-2 backdrop-blur-md"
      style={{
        borderColor: 'var(--prism-border)',
        background: 'color-mix(in srgb, var(--prism-surface) 90%, transparent)',
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="hidden h-7 w-7 items-center justify-center rounded-lg border transition hover:opacity-90 md:inline-flex"
          style={{
            borderColor: 'var(--prism-border-strong)',
            background: 'var(--prism-surface-2)',
            color: 'var(--prism-text-muted)',
          }}
          title={sidebarCollapsed ? '展开侧边会话历史' : '收起侧边会话历史'}
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-3.5 w-3.5" />
          ) : (
            <PanelLeftClose className="h-3.5 w-3.5" />
          )}
        </button>

        <div className="flex items-center gap-2">
          <span
            className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-lg border p-0.5"
            style={{
              borderColor: 'var(--prism-border-strong)',
              background: 'var(--prism-surface-2)',
            }}
          >
            <AntigravityLogo className="h-5 w-5" />
          </span>
          <span className="text-xs font-semibold tracking-tight">Antigravity</span>
          {official?.version && (
            <span
              className="hidden rounded px-1.5 py-0.5 font-mono text-[10px] sm:inline"
              style={{ background: 'var(--prism-surface-2)', color: 'var(--prism-text-dim)' }}
            >
              {official.version}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {officialBuckets.slice(0, 2).map((b) => {
            const { countdown, exact } = formatResetCountdown(b.resetTime, nowMs);
            const tone = getBucketTone(b.remainingPercent);
            const label = b.window === '5h' || b.id.includes('5h') ? '5h' : '周额度';
            return (
              <div
                key={b.id}
                title={`${b.groupName} · ${b.name} · 剩余 ${b.remainingPercent.toFixed(1)}% · ${countdown}后重置 (${exact})`}
                className="inline-flex h-7 items-center gap-2 rounded-lg border px-2.5 text-[11px]"
                style={{
                  borderColor: 'var(--prism-border)',
                  background: 'var(--prism-surface-2)',
                }}
              >
                <span style={{ color: 'var(--prism-text-dim)' }}>{label}</span>
                <div
                  className="h-1.5 w-12 overflow-hidden rounded-full"
                  style={{ background: 'var(--prism-canvas)' }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${Math.max(3, b.remainingPercent)}%`, background: tone }}
                  />
                </div>
                <span className="font-mono font-semibold" style={{ color: tone }}>
                  {b.remainingPercent.toFixed(0)}%
                </span>
                <span
                  className="hidden items-center gap-0.5 font-mono text-[10px] xl:inline-flex"
                  style={{ color: 'var(--prism-text-dim)' }}
                >
                  <Clock className="h-2.5 w-2.5" />
                  {countdown}
                </span>
              </div>
            );
          })}
          {official?.telemetry?.speed?.currentTokPerSec ? (
            <div
              className="hidden h-7 items-center gap-1 rounded-lg border px-2 font-mono text-[10.5px] 2xl:inline-flex"
              style={{
                borderColor: 'var(--prism-border)',
                background: 'var(--prism-surface-2)',
                color: 'var(--prism-text-muted)',
              }}
              title="最近任务输出速度"
            >
              <Activity className="h-3 w-3" style={{ color: 'var(--prism-accent)' }} />
              {official.telemetry.speed.currentTokPerSec} tok/s
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <div ref={statsRef} className="relative">
          <button
            type="button"
            onClick={onToggleStats}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition hover:opacity-90"
            style={{
              borderColor: statsOpen ? 'var(--prism-accent)' : 'var(--prism-border-strong)',
              background: statsOpen ? 'var(--prism-accent-soft)' : 'var(--prism-surface-2)',
              color: statsOpen ? 'var(--prism-accent)' : 'var(--prism-text)',
            }}
            title="查看额度、输出速度、TTFT 与会话统计"
          >
            <BarChart3 className="h-3 w-3" style={{ color: 'var(--prism-accent)' }} />
            <span className="hidden sm:inline">统计</span>
          </button>

          {statsOpen && (
            <TelemetryPopover
              official={official}
              officialBuckets={officialBuckets}
              conversationCount={conversationCount}
              nowMs={nowMs}
              onClose={onCloseStats}
            />
          )}
        </div>

        <div ref={themeRef} className="relative">
          <button
            type="button"
            onClick={onToggleThemeMenu}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition hover:opacity-90"
            style={{
              borderColor: 'var(--prism-border-strong)',
              background: 'var(--prism-surface-2)',
              color: 'var(--prism-text)',
            }}
            title="切换 Obsidian Prism 光学配色"
          >
            <Palette className="h-3 w-3" style={{ color: 'var(--prism-accent)' }} />
            <span className="hidden sm:inline">
              {PRISM_THEMES.find((t) => t.key === prismTheme)?.label}
            </span>
          </button>
          {themeMenuOpen && (
            <div
              className="absolute right-0 top-8 z-40 w-44 rounded-xl border p-1.5 shadow-2xl"
              style={{
                background: 'var(--prism-surface)',
                borderColor: 'var(--prism-border-strong)',
              }}
            >
              {PRISM_THEMES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => onSelectPrismTheme(t.key)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:opacity-85"
                  style={{
                    background: prismTheme === t.key ? 'var(--prism-accent-soft)' : 'transparent',
                    color: prismTheme === t.key ? 'var(--prism-accent)' : 'var(--prism-text)',
                  }}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 rounded-full border"
                      style={{
                        background: t.swatch,
                        borderColor: 'var(--prism-border-strong)',
                      }}
                    />
                    {t.label}
                  </span>
                  {prismTheme === t.key && <Check className="h-3.5 w-3.5" />}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onSyncAll}
          disabled={refreshingOfficial}
          className="inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition hover:opacity-90 disabled:opacity-50"
          style={{
            borderColor: 'var(--prism-border-strong)',
            background: 'var(--prism-surface-2)',
            color: 'var(--prism-text)',
          }}
          title="刷新官方模型、额度与会话列表"
        >
          <RefreshCw className={`h-3 w-3 ${refreshingOfficial ? 'animate-spin' : ''}`} />
          <span className="hidden md:inline">同步</span>
        </button>

        <button
          type="button"
          onClick={onUpdateCli}
          disabled={updatingCli || (official ? !official.installed : false)}
          className="inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition hover:opacity-90 disabled:opacity-50"
          style={{
            borderColor: 'var(--prism-border-strong)',
            background: 'var(--prism-surface-2)',
            color: 'var(--prism-text)',
          }}
          title="运行 agy update 检查并更新 CLI"
        >
          {updatingCli ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Download className="h-3 w-3" />
          )}
          <span className="hidden lg:inline">更新 CLI</span>
        </button>
      </div>
    </header>
  );
}
