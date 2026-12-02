import React from 'react';
import { X, Zap } from 'lucide-react';
import type { OfficialQuotaGroup, OfficialSnapshot } from '../types';
import { formatNumber, formatResetCountdown, getBucketTone } from '../utils';
import { QuotaGroupBrandIcon } from './ProviderBrandIcon';

export interface TelemetryPopoverProps {
  official: OfficialSnapshot | null;
  officialGroups: OfficialQuotaGroup[];
  conversationCount: number;
  nowMs: number;
  onClose: () => void;
}

export function TelemetryPopover({
  official,
  officialGroups,
  conversationCount,
  nowMs,
  onClose,
}: TelemetryPopoverProps) {
  const today = official?.telemetry?.today;
  const inputTok = today?.inputTokens || 0;
  const outputTok = today?.outputTokens || 0;
  const thinkTok = today?.thinkingTokens || 0;
  const cacheTok = today?.cacheReadTokens || 0;
  const tokenSum = Math.max(1, inputTok + outputTok + thinkTok + cacheTok);
  const cacheHitRatio =
    inputTok + cacheTok > 0 ? ((cacheTok / (inputTok + cacheTok)) * 100).toFixed(0) : '0';

  const totalTasksToday = today?.tasks || 0;
  const successTasksToday = today?.successTasks || 0;
  const successRate =
    totalTasksToday > 0 ? `${Math.round((successTasksToday / totalTasksToday) * 100)}%` : '—';

  return (
    <div className="prism-popover-down prism-popover-surface absolute right-0 top-9 z-50 w-[388px] max-w-[calc(100vw-1.5rem)] rounded-2xl p-3.5">
      <div className="mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold">Antigravity 遥测与官方额度池</span>
          {official?.quota?.credits && (
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
              style={{ background: 'var(--prism-accent-soft)', color: 'var(--prism-accent)' }}
            >
              <Zap className="h-2.5 w-2.5" />
              {formatNumber(official.quota.credits.remainingCredits)} Credits
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-5 w-5 items-center justify-center rounded-md transition hover:opacity-80"
          style={{ color: 'var(--prism-text-dim)' }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {officialGroups.length > 0 && (
        <div className="mb-2.5 space-y-2">
          {officialGroups.map((group) => (
            <div
              key={group.name}
              className="space-y-2 rounded-xl border p-2.5"
              style={{
                borderColor: 'var(--prism-border)',
                background: 'var(--prism-canvas)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <QuotaGroupBrandIcon groupName={group.name} className="h-3.5 w-3.5" />
                  <span className="truncate text-[11.5px] font-semibold">{group.name}</span>
                </div>
                {group.description && (
                  <span
                    className="max-w-[180px] truncate text-[10px]"
                    style={{ color: 'var(--prism-text-dim)' }}
                    title={group.description}
                  >
                    {group.description.replace(/^Models within this group:\s*/i, '')}
                  </span>
                )}
              </div>
              {group.buckets.map((b) => {
                const { countdown, exact, untouched } = formatResetCountdown(b.resetTime, nowMs);
                const tone = getBucketTone(b.remainingPercent);
                return (
                  <div key={b.id} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--prism-text-muted)' }}>
                        {b.window === '5h' || b.id.includes('5h') ? '5 小时窗口' : '每周额度'}
                      </span>
                      <span
                        className="font-mono text-[10.5px] font-semibold"
                        style={{ color: tone }}
                      >
                        {b.remainingPercent.toFixed(1)}% ·{' '}
                        <span style={{ color: 'var(--prism-text-dim)', fontWeight: 500 }}>
                          {untouched ? countdown : `${countdown} (${exact})`}
                        </span>
                      </span>
                    </div>
                    <div
                      className="h-1.5 w-full overflow-hidden rounded-full"
                      style={{ background: 'var(--prism-surface-2)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.max(3, b.remainingPercent)}%`,
                          background: tone,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      <div className="mb-2.5 grid grid-cols-4 gap-1.5 text-center font-mono">
        <div
          className="rounded-xl border p-2"
          style={{
            borderColor: 'var(--prism-border)',
            background: 'var(--prism-canvas)',
          }}
        >
          <div className="text-[9.5px]" style={{ color: 'var(--prism-text-dim)' }}>
            平均速度
          </div>
          <div className="mt-0.5 text-[11.5px] font-bold" style={{ color: 'var(--prism-accent)' }}>
            {official?.telemetry?.speed?.avgTokPerSec || 0} t/s
          </div>
        </div>
        <div
          className="rounded-xl border p-2"
          style={{
            borderColor: 'var(--prism-border)',
            background: 'var(--prism-canvas)',
          }}
        >
          <div className="text-[9.5px]" style={{ color: 'var(--prism-text-dim)' }}>
            峰值速度
          </div>
          <div className="mt-0.5 text-[11.5px] font-bold">
            {official?.telemetry?.speed?.peakTokPerSec || 0} t/s
          </div>
        </div>
        <div
          className="rounded-xl border p-2"
          style={{
            borderColor: 'var(--prism-border)',
            background: 'var(--prism-canvas)',
          }}
        >
          <div className="text-[9.5px]" style={{ color: 'var(--prism-text-dim)' }}>
            平均 TTFT
          </div>
          <div className="mt-0.5 text-[11.5px] font-bold">
            {official?.telemetry?.speed?.avgTtftMs
              ? `${(official.telemetry.speed.avgTtftMs / 1000).toFixed(2)}s`
              : '—'}
          </div>
        </div>
        <div
          className="rounded-xl border p-2"
          style={{
            borderColor: 'var(--prism-border)',
            background: 'var(--prism-canvas)',
          }}
        >
          <div className="text-[9.5px]" style={{ color: 'var(--prism-text-dim)' }}>
            今日/成功率
          </div>
          <div className="mt-0.5 text-[11.5px] font-bold text-emerald-500">
            {totalTasksToday} · {successRate}
          </div>
        </div>
      </div>

      <div
        className="space-y-2 rounded-xl border p-2.5 text-[11px]"
        style={{ borderColor: 'var(--prism-border)', background: 'var(--prism-canvas)' }}
      >
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--prism-text-dim)' }}>近期输出吞吐曲线</span>
          <span className="font-mono text-[10px]" style={{ color: 'var(--prism-text-muted)' }}>
            本地会话 {conversationCount} · 累计 {official?.telemetry?.lifetime?.tasks || 0} 次
          </span>
        </div>
        <div className="flex h-8 items-end gap-1">
          {(official?.telemetry?.speed?.recentSeries || []).slice(-16).map((pt, idx) => {
            const peak = Math.max(10, official?.telemetry?.speed?.peakTokPerSec || 10);
            const h = Math.max(14, Math.round((pt.tokPerSec / peak) * 100));
            return (
              <div
                key={`${pt.taskId}-${idx}`}
                className="flex-1 rounded-sm"
                style={{
                  height: `${h}%`,
                  background: 'var(--prism-accent)',
                  opacity: 0.4 + (idx / 16) * 0.6,
                }}
                title={`${pt.tokPerSec} tok/s · ${formatNumber(pt.totalTokens)} tok`}
              />
            );
          })}
          {!(official?.telemetry?.speed?.recentSeries || []).length && (
            <div
              className="flex h-full w-full items-center justify-center text-[10.5px]"
              style={{ color: 'var(--prism-text-dim)' }}
            >
              发送对话后自动记录实时吞吐曲线
            </div>
          )}
        </div>

        <div
          className="flex h-1.5 w-full overflow-hidden rounded-full"
          style={{ background: 'var(--prism-surface-2)' }}
          title={`输入 ${formatNumber(inputTok)} · 输出 ${formatNumber(outputTok)} · 思考 ${formatNumber(thinkTok)} · 缓存 ${formatNumber(cacheTok)}`}
        >
          {inputTok > 0 && (
            <div style={{ width: `${(inputTok / tokenSum) * 100}%`, background: '#3b82f6' }} />
          )}
          {outputTok > 0 && (
            <div style={{ width: `${(outputTok / tokenSum) * 100}%`, background: '#8b5cf6' }} />
          )}
          {thinkTok > 0 && (
            <div style={{ width: `${(thinkTok / tokenSum) * 100}%`, background: '#f59e0b' }} />
          )}
          {cacheTok > 0 && (
            <div style={{ width: `${(cacheTok / tokenSum) * 100}%`, background: '#10b981' }} />
          )}
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-1 pt-0.5 font-mono text-[10px]"
          style={{ color: 'var(--prism-text-muted)' }}
        >
          <span>输入 {formatNumber(inputTok)}</span>
          <span>输出 {formatNumber(outputTok)}</span>
          <span>思考 {formatNumber(thinkTok)}</span>
          <span style={{ color: '#10b981' }}>
            缓存 {formatNumber(cacheTok)} ({cacheHitRatio}%)
          </span>
        </div>
      </div>
    </div>
  );
}
