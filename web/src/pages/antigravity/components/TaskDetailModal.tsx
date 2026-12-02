import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Terminal, X } from 'lucide-react';
import { MarkdownRenderer } from '../../../components/common/MarkdownRenderer';
import type { TaskDetail } from '../types';
import { formatDuration, formatNumber } from '../utils';
import { ProviderBrandIcon } from './ProviderBrandIcon';

export interface TaskDetailModalProps {
  detail: TaskDetail | null;
  isPrismDark: boolean;
  onClose: () => void;
  onLoadInChat: (detail: TaskDetail) => void;
}

export function TaskDetailModal({
  detail,
  isPrismDark,
  onClose,
  onLoadInChat,
}: TaskDetailModalProps) {
  const [copied, setCopied] = useState(false);

  if (!detail) return null;

  const isMcp = detail.triggerSource !== 'web';
  const toolSteps = (detail.steps || []).filter((s) => s.toolName || s.stepType === 'tool');

  const handleCopy = () => {
    void navigator.clipboard.writeText(detail.stdout || detail.promptFull || detail.prompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="prism-popover-up flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          background: 'var(--prism-surface)',
          borderColor: 'var(--prism-border-strong)',
          color: 'var(--prism-text)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between gap-3 border-b px-4 py-3"
          style={{ borderColor: 'var(--prism-border)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <ProviderBrandIcon modelId={detail.model} className="h-4 w-4" />
            <span
              className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase"
              style={{
                background: isMcp ? 'rgba(139,92,246,0.16)' : 'var(--prism-accent-soft)',
                color: isMcp ? '#a78bfa' : 'var(--prism-accent)',
              }}
            >
              {isMcp ? 'MCP 工具调用' : 'Web 控制台'}
            </span>
            <span className="truncate font-mono text-xs font-semibold">{detail.model}</span>
            <span
              className="hidden rounded px-1.5 py-0.5 font-mono text-[10px] sm:inline"
              style={{ background: 'var(--prism-surface-2)', color: 'var(--prism-text-dim)' }}
            >
              {detail.id}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] transition hover:opacity-85"
              style={{
                borderColor: 'var(--prism-border)',
                background: 'var(--prism-canvas)',
                color: 'var(--prism-text-muted)',
              }}
            >
              {copied ? (
                <Check className="h-3 w-3 text-emerald-500" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copied ? '已复制' : '复制输出'}
            </button>
            <button
              type="button"
              onClick={() => onLoadInChat(detail)}
              className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium text-white transition hover:opacity-90"
              style={{ background: 'var(--prism-accent)' }}
            >
              <ExternalLink className="h-3 w-3" />
              在画布查看
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border transition hover:opacity-80"
              style={{
                borderColor: 'var(--prism-border)',
                color: 'var(--prism-text-dim)',
              }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          <div
            className="grid grid-cols-2 gap-2 rounded-xl border p-3 font-mono text-[11px] sm:grid-cols-4"
            style={{
              borderColor: 'var(--prism-border)',
              background: 'var(--prism-canvas)',
            }}
          >
            <div>
              <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
                状态 / 耗时
              </div>
              <div className="mt-0.5 font-semibold">
                {detail.status} · {formatDuration(detail.durationMs)}
              </div>
            </div>
            <div>
              <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
                Token 用量
              </div>
              <div className="mt-0.5 font-semibold">
                {formatNumber(detail.totalTokens)} ({formatNumber(detail.inputTokens)} /{' '}
                {formatNumber(detail.outputTokens)})
              </div>
            </div>
            <div>
              <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
                输出速度 / TTFT
              </div>
              <div className="mt-0.5 font-semibold" style={{ color: 'var(--prism-accent)' }}>
                {detail.tokensPerSec} tok/s ·{' '}
                {detail.ttftMs ? `${(detail.ttftMs / 1000).toFixed(2)}s` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
                工作区
              </div>
              <div className="mt-0.5 truncate" title={detail.workspace}>
                {detail.workspace || '—'}
              </div>
            </div>
          </div>

          <div>
            <div
              className="mb-1 text-[11px] font-semibold"
              style={{ color: 'var(--prism-text-dim)' }}
            >
              调用指令 (Prompt)
            </div>
            <div
              className="max-h-36 overflow-y-auto rounded-xl border p-3 whitespace-pre-wrap leading-relaxed"
              style={{
                borderColor: 'var(--prism-border)',
                background: 'var(--prism-canvas)',
              }}
            >
              {detail.promptFull || detail.prompt}
            </div>
          </div>

          {toolSteps.length > 0 && (
            <div>
              <div
                className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold"
                style={{ color: 'var(--prism-text-dim)' }}
              >
                <Terminal className="h-3 w-3" />
                模型工具调用步骤 ({toolSteps.length})
              </div>
              <div className="space-y-1.5">
                {toolSteps.map((s) => (
                  <div
                    key={`td-step-${s.stepIndex}`}
                    className="rounded-xl border px-3 py-2 font-mono text-[11px]"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-canvas)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{s.toolName || s.stepType}</span>
                      {typeof s.durationSeconds === 'number' && (
                        <span style={{ color: 'var(--prism-text-dim)' }}>
                          {s.durationSeconds.toFixed(2)}s
                        </span>
                      )}
                    </div>
                    {s.toolParameters && (
                      <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap text-[10.5px] opacity-80">
                        {JSON.stringify(s.toolParameters, null, 2)}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {detail.stdout && (
            <div>
              <div
                className="mb-1 text-[11px] font-semibold"
                style={{ color: 'var(--prism-text-dim)' }}
              >
                模型返回结果
              </div>
              <div
                className="rounded-xl border p-3"
                style={{
                  borderColor: 'var(--prism-border)',
                  background: 'var(--prism-canvas)',
                }}
              >
                <MarkdownRenderer content={detail.stdout} isDark={isPrismDark} />
              </div>
            </div>
          )}

          {detail.error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
              {detail.error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
