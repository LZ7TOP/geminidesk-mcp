import React from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import { MarkdownRenderer } from '../../../components/common/MarkdownRenderer';
import type { ChatTurn } from '../types';
import { formatDuration, formatNumber } from '../utils';
import { ProcessTimeline } from './ProcessTimeline';
import { ProviderBrandIcon } from './ProviderBrandIcon';

export interface AssistantTurnCardProps {
  turn: ChatTurn;
  isPrismDark: boolean;
  liveElapsedSec: number;
  copiedTurnId: string | null;
  onCopy: (turn: ChatTurn) => void;
  onRetry: (prompt: string) => void;
}

export function AssistantTurnCard({
  turn,
  isPrismDark,
  liveElapsedSec,
  copiedTurnId,
  onCopy,
  onRetry,
}: AssistantTurnCardProps) {
  const isRunning = turn.status === 'running';

  return (
    <div className="min-w-0 space-y-2.5">
      <div className="flex justify-end">
        <div
          className="max-w-[82%] min-w-0 rounded-2xl rounded-tr-sm border px-4 py-2.5 text-[13.5px] leading-relaxed"
          style={{
            background: 'var(--prism-bubble-user)',
            borderColor: 'var(--prism-border-strong)',
          }}
        >
          <div className="break-words whitespace-pre-wrap">{turn.prompt}</div>
        </div>
      </div>

      <div
        className="min-w-0 rounded-2xl border p-4 sm:p-5"
        style={{
          background: 'var(--prism-surface)',
          borderColor: isRunning ? 'var(--prism-accent)' : 'var(--prism-border)',
        }}
      >
        <div
          className="mb-2.5 flex items-center justify-between gap-2 border-b pb-2 text-[11px]"
          style={{ borderColor: 'var(--prism-border)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md"
              style={{
                background: 'var(--prism-surface-2)',
              }}
            >
              <ProviderBrandIcon
                modelId={turn.isHistory ? undefined : turn.model}
                className="h-3.5 w-3.5"
              />
            </span>
            <span className="truncate font-mono font-semibold">
              {turn.isHistory ? 'Antigravity' : turn.model}
            </span>
            {turn.isHistory ? (
              <span
                className="rounded px-1.5 py-0.5 text-[10px]"
                style={{
                  background: 'var(--prism-surface-2)',
                  color: 'var(--prism-text-dim)',
                }}
              >
                历史记录
              </span>
            ) : isRunning ? (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]"
                style={{
                  background: 'var(--prism-accent-soft)',
                  color: 'var(--prism-accent)',
                }}
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                实时输出
              </span>
            ) : null}
          </div>
          {!isRunning && turn.response && (
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onCopy(turn)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] transition hover:opacity-80"
                style={{ color: 'var(--prism-text-dim)' }}
              >
                {copiedTurnId === turn.id ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {copiedTurnId === turn.id ? '已复制' : '复制'}
              </button>
              <button
                type="button"
                onClick={() => onRetry(turn.prompt)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] transition hover:opacity-80"
                style={{ color: 'var(--prism-text-dim)' }}
              >
                <RotateCcw className="h-3 w-3" />
                重试
              </button>
            </div>
          )}
        </div>

        <ProcessTimeline turn={turn} liveElapsedSec={liveElapsedSec} />

        {turn.response ? (
          <MarkdownRenderer content={turn.response} isDark={isPrismDark} isStreaming={isRunning} />
        ) : null}

        {turn.error && (
          <div className="mt-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
            {turn.error}
          </div>
        )}

        {!turn.isHistory && (!isRunning || turn.usage.totalTokens > 0) && (
          <div
            className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2 font-mono text-[10.5px]"
            style={{
              borderColor: 'var(--prism-border)',
              color: 'var(--prism-text-dim)',
            }}
          >
            {turn.usage.totalTokens > 0 && (
              <>
                <span>输入 {formatNumber(turn.usage.inputTokens)}</span>
                <span>输出 {formatNumber(turn.usage.outputTokens)}</span>
                {turn.usage.thinkingTokens > 0 && (
                  <span>思考 {formatNumber(turn.usage.thinkingTokens)}</span>
                )}
                {turn.usage.cacheReadTokens > 0 && (
                  <span style={{ color: '#10b981' }}>
                    缓存 {formatNumber(turn.usage.cacheReadTokens)}
                  </span>
                )}
              </>
            )}
            {turn.tokensPerSec > 0 && <span>{turn.tokensPerSec} tok/s</span>}
            {turn.ttftMs !== null && <span>TTFT {(turn.ttftMs / 1000).toFixed(2)}s</span>}
            {turn.durationMs > 0 && <span>{formatDuration(turn.durationMs)}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
