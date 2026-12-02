import React, { useId } from 'react';
import { Minimize2, X } from 'lucide-react';
import type { ConversationItem, OfficialQuotaGroup } from '../types';
import {
  formatContextWindowShort,
  formatGroupShortName,
  formatNumber,
  getBucketTone,
} from '../utils';
import { QuotaGroupBrandIcon } from './ProviderBrandIcon';

export interface ContextVialProps {
  percent: number;
  usedTokens: number;
  contextWindow: number;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  officialGroups: OfficialQuotaGroup[];
  linkedConv: ConversationItem | null;
  onCompress: (convId: string) => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

/** Obsidian Prism 动态上下文玻璃瓶 + 浮层 */
export function ContextVial({
  percent,
  usedTokens,
  contextWindow,
  open,
  onToggle,
  onClose,
  officialGroups,
  linkedConv,
  onCompress,
  containerRef,
}: ContextVialProps) {
  const clipId = useId();
  const cwLabel = formatContextWindowShort(contextWindow);
  const clamped = Math.max(5, Math.min(100, percent));
  const fillColor = percent >= 80 ? '#f43f5e' : percent >= 50 ? '#f59e0b' : 'var(--prism-accent)';
  const fillHeight = Math.round((clamped / 100) * 18);
  const fillY = 22 - fillHeight;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={onToggle}
        data-prism-tip={`上下文水位 · ${cwLabel} 窗口 (${formatNumber(usedTokens)} / ${formatNumber(contextWindow)})`}
        className="prism-tip-trigger inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] transition active:scale-[0.97] hover:opacity-90"
        style={{
          borderColor: open ? 'var(--prism-accent)' : 'var(--prism-border-strong)',
          background: open ? 'var(--prism-accent-soft)' : 'var(--prism-surface-2)',
          color: 'var(--prism-text)',
        }}
      >
        <svg width="13" height="20" viewBox="0 0 18 26" className="shrink-0">
          <defs>
            <clipPath id={clipId}>
              <rect x="3" y="4" width="12" height="18" rx="5" />
            </clipPath>
          </defs>
          <rect
            x="3"
            y="4"
            width="12"
            height="18"
            rx="5"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.32"
            strokeWidth="1.5"
          />
          <g clipPath={`url(#${clipId})`}>
            <rect
              x="3"
              y={fillY}
              width="12"
              height={fillHeight + 2}
              fill={fillColor}
              fillOpacity="0.82"
              style={{ transition: 'y 320ms ease, height 320ms ease' }}
            />
            <ellipse cx="9" cy={fillY} rx="6" ry="1.3" fill={fillColor} />
          </g>
          <rect
            x="6"
            y="1.5"
            width="6"
            height="2.2"
            rx="1"
            fill="currentColor"
            fillOpacity="0.38"
          />
        </svg>
        <span className="font-mono text-[10.5px] font-semibold">{percent.toFixed(1)}%</span>
      </button>

      {open && (
        <div className="prism-popover-up prism-popover-surface absolute bottom-9 right-0 z-50 w-[290px] rounded-2xl p-3">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold">
            <span>{cwLabel} 上下文水位</span>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-5 w-5 items-center justify-center rounded-md transition hover:opacity-80"
              style={{ color: 'var(--prism-text-dim)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div
            className="space-y-2 rounded-xl border p-2.5 font-mono text-[11px]"
            style={{
              borderColor: 'var(--prism-border)',
              background: 'var(--prism-canvas)',
            }}
          >
            <div className="flex justify-between">
              <span style={{ color: 'var(--prism-text-dim)' }}>上下文占用</span>
              <span>
                {formatNumber(usedTokens)} / {formatNumber(contextWindow)}
              </span>
            </div>
            {officialGroups.map((g) => {
              const b5h = g.buckets.find((b) => b.window === '5h' || b.id.includes('5h'));
              const bW = g.buckets.find((b) => b.window === 'weekly' || b.id.includes('weekly'));
              return (
                <div
                  key={g.name}
                  className="flex items-center justify-between gap-2 border-t pt-1.5"
                  style={{ borderColor: 'var(--prism-border)' }}
                >
                  <span
                    className="inline-flex items-center gap-1.5 truncate text-[10.5px]"
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    <QuotaGroupBrandIcon groupName={g.name} className="h-3 w-3" />
                    <span>{formatGroupShortName(g.name)}</span>
                  </span>
                  <span className="shrink-0 text-[10.5px]">
                    {b5h && (
                      <span style={{ color: getBucketTone(b5h.remainingPercent) }}>
                        5h {b5h.remainingPercent.toFixed(0)}%
                      </span>
                    )}
                    {b5h && bW && <span style={{ color: 'var(--prism-text-dim)' }}> · </span>}
                    {bW && (
                      <span style={{ color: getBucketTone(bW.remainingPercent) }}>
                        周 {bW.remainingPercent.toFixed(0)}%
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
          {linkedConv && (
            <button
              type="button"
              onClick={() => onCompress(linkedConv.id)}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-medium text-white shadow-sm transition active:scale-[0.98] hover:opacity-90"
              style={{ background: 'var(--prism-accent)' }}
            >
              <Minimize2 className="h-3 w-3" />
              压缩当前会话上下文
            </button>
          )}
        </div>
      )}
    </div>
  );
}
