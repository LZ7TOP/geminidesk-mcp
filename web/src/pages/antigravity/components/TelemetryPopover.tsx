import React from 'react';
import { X } from 'lucide-react';
import type { OfficialQuotaBucketWithGroup, OfficialSnapshot } from '../types';
import { formatNumber, formatResetCountdown, getBucketTone } from '../utils';

export interface TelemetryPopoverProps {
  official: OfficialSnapshot | null;
  officialBuckets: OfficialQuotaBucketWithGroup[];
  conversationCount: number;
  nowMs: number;
  onClose: () => void;
}

export function TelemetryPopover({
  official,
  officialBuckets,
  conversationCount,
  nowMs,
  onClose,
}: TelemetryPopoverProps) {
  return (
    <div
      className="prism-popover-enter absolute right-0 top-8 z-50 w-[336px] rounded-2xl border p-3.5 shadow-2xl backdrop-blur-xl"
      style={{
        background: 'var(--prism-surface)',
        borderColor: 'var(--prism-border-strong)',
        boxShadow: 'var(--prism-shadow)',
      }}
    >
      <div className="mb-2.5 flex items-center justify-between">
        <span className="text-xs font-semibold">Antigravity 遥测与额度统计</span>
        <button type="button" onClick={onClose} style={{ color: 'var(--prism-text-dim)' }}>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {officialBuckets.length > 0 && (
        <div
          className="mb-2.5 space-y-2 rounded-xl border p-2.5"
          style={{
            borderColor: 'var(--prism-border)',
            background: 'var(--prism-canvas)',
          }}
        >
          <div className="text-[10.5px] font-medium" style={{ color: 'var(--prism-text-dim)' }}>
            官方额度池（实时重置倒计时）
          </div>
          {officialBuckets.map((b) => {
            const { countdown, exact } = formatResetCountdown(b.resetTime, nowMs);
            const tone = getBucketTone(b.remainingPercent);
            return (
              <div key={b.id} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span>{b.window === '5h' ? '5 小时窗口' : '每周窗口'}</span>
                  <span className="font-mono font-semibold" style={{ color: tone }}>
                    {b.remainingPercent.toFixed(1)}% · {countdown} ({exact})
                  </span>
                </div>
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full"
                  style={{ background: 'var(--prism-surface-2)' }}
                >
                  <div
                    className="h-full rounded-full"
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
      )}

      <div className="mb-2.5 grid grid-cols-3 gap-1.5 text-center font-mono">
        <div
          className="rounded-xl border p-2"
          style={{
            borderColor: 'var(--prism-border)',
            background: 'var(--prism-canvas)',
          }}
        >
          <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
            平均速度
          </div>
          <div className="mt-0.5 text-xs font-bold" style={{ color: 'var(--prism-accent)' }}>
            {official?.telemetry?.speed?.avgTokPerSec || 0} tok/s
          </div>
        </div>
        <div
          className="rounded-xl border p-2"
          style={{
            borderColor: 'var(--prism-border)',
            background: 'var(--prism-canvas)',
          }}
        >
          <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
            峰值速度
          </div>
          <div className="mt-0.5 text-xs font-bold">
            {official?.telemetry?.speed?.peakTokPerSec || 0} tok/s
          </div>
        </div>
        <div
          className="rounded-xl border p-2"
          style={{
            borderColor: 'var(--prism-border)',
            background: 'var(--prism-canvas)',
          }}
        >
          <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
            平均 TTFT
          </div>
          <div className="mt-0.5 text-xs font-bold">
            {official?.telemetry?.speed?.avgTtftMs
              ? `${(official.telemetry.speed.avgTtftMs / 1000).toFixed(2)}s`
              : '—'}
          </div>
        </div>
      </div>

      <div
        className="space-y-2 rounded-xl border p-2.5 text-[11px]"
        style={{ borderColor: 'var(--prism-border)', background: 'var(--prism-canvas)' }}
      >
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--prism-text-dim)' }}>近期输出速度曲线</span>
          <span className="font-mono text-[10.5px]">
            本地会话 {conversationCount} 个 · 累计任务 {official?.telemetry?.lifetime?.tasks || 0}{' '}
            次
          </span>
        </div>
        <div className="flex h-8 items-end gap-1">
          {(official?.telemetry?.speed?.recentSeries || []).slice(-14).map((pt, idx) => {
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
          className="flex items-center justify-between border-t pt-2 font-mono text-[10.5px]"
          style={{ borderColor: 'var(--prism-border)', color: 'var(--prism-text-muted)' }}
        >
          <span>输入 {formatNumber(official?.telemetry?.today?.inputTokens || 0)}</span>
          <span>输出 {formatNumber(official?.telemetry?.today?.outputTokens || 0)}</span>
          <span>思考 {formatNumber(official?.telemetry?.today?.thinkingTokens || 0)}</span>
          <span style={{ color: '#10b981' }}>
            缓存 {formatNumber(official?.telemetry?.today?.cacheReadTokens || 0)}
          </span>
        </div>
      </div>
    </div>
  );
}
