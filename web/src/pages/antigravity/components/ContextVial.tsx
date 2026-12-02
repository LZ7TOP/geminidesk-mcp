import React from 'react';
import { Minimize2, X } from 'lucide-react';
import type { ConversationItem, OfficialQuotaBucketWithGroup } from '../types';
import { formatNumber, getBucketTone } from '../utils';

export interface ContextVialProps {
  percent: number;
  usedTokens: number;
  contextWindow: number;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  officialBuckets: OfficialQuotaBucketWithGroup[];
  linkedConv: ConversationItem | null;
  onCompress: (convId: string) => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

/** Obsidian Prism 512K 浅水上下文玻璃瓶 + 浮层 */
export function ContextVial({
  percent,
  usedTokens,
  contextWindow,
  open,
  onToggle,
  onClose,
  officialBuckets,
  linkedConv,
  onCompress,
  containerRef,
}: ContextVialProps) {
  const clamped = Math.max(5, Math.min(100, percent));
  const fillColor = percent >= 80 ? '#f43f5e' : percent >= 50 ? '#f59e0b' : 'var(--prism-accent)';
  const fillHeight = Math.round((clamped / 100) * 18);
  const fillY = 22 - fillHeight;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={onToggle}
        title={`512K 上下文占用 ${percent}% (${formatNumber(usedTokens)} / ${formatNumber(contextWindow)}) — 点击查看详情或压缩`}
        className="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] transition hover:opacity-90"
        style={{
          borderColor: 'var(--prism-border-strong)',
          background: 'var(--prism-surface-2)',
          color: 'var(--prism-text)',
        }}
      >
        <svg width="13" height="20" viewBox="0 0 18 26" className="shrink-0">
          <defs>
            <clipPath id="prism-vial-clip">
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
            strokeOpacity="0.3"
            strokeWidth="1.5"
          />
          <g clipPath="url(#prism-vial-clip)">
            <rect
              x="3"
              y={fillY}
              width="12"
              height={fillHeight + 2}
              fill={fillColor}
              fillOpacity="0.78"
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
            fillOpacity="0.35"
          />
        </svg>
        <span className="font-mono text-[10.5px] font-semibold">{percent.toFixed(1)}%</span>
      </button>

      {open && (
        <div
          className="absolute bottom-9 right-0 z-50 w-[272px] rounded-2xl border p-3 shadow-2xl"
          style={{
            background: 'var(--prism-surface)',
            borderColor: 'var(--prism-border-strong)',
          }}
        >
          <div className="mb-2 flex items-center justify-between text-xs font-semibold">
            <span>512K 上下文水位</span>
            <button type="button" onClick={onClose} style={{ color: 'var(--prism-text-dim)' }}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div
            className="space-y-1.5 rounded-xl border p-2.5 font-mono text-[11px]"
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
            {officialBuckets.map((b) => (
              <div key={b.id} className="flex justify-between">
                <span style={{ color: 'var(--prism-text-dim)' }}>
                  {b.window === '5h' ? '5h 余量' : '周余量'}
                </span>
                <span style={{ color: getBucketTone(b.remainingPercent) }}>
                  {b.remainingPercent.toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
          {linkedConv && (
            <button
              type="button"
              onClick={() => onCompress(linkedConv.id)}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-medium text-white"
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
