import React from 'react';
import { Minimize2, X } from 'lucide-react';
import { MarkdownRenderer } from '../../../components/common/MarkdownRenderer';
import type { CompressResult } from '../types';

export interface CompressResultModalProps {
  result: CompressResult | null;
  isPrismDark: boolean;
  onClose: () => void;
  onStartWithSummary: (result: CompressResult) => void;
}

export function CompressResultModal({
  result,
  isPrismDark,
  onClose,
  onStartWithSummary,
}: CompressResultModalProps) {
  if (!result) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          background: 'var(--prism-surface)',
          borderColor: 'var(--prism-border-strong)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--prism-border)' }}
        >
          <div className="flex items-center gap-2">
            <Minimize2 className="h-4 w-4" style={{ color: 'var(--prism-accent)' }} />
            <span className="text-sm font-semibold">会话上下文压缩完成</span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-500">
              释放 {result.savedPercent}%
            </span>
          </div>
          <button type="button" onClick={onClose} style={{ color: 'var(--prism-text-dim)' }}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          <div
            className="rounded-xl border p-3.5"
            style={{ borderColor: 'var(--prism-border)', background: 'var(--prism-canvas)' }}
          >
            <MarkdownRenderer content={result.compressedSummary} isDark={isPrismDark} />
          </div>
        </div>
        <div
          className="flex items-center justify-end gap-2 border-t px-4 py-3"
          style={{ borderColor: 'var(--prism-border)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border px-3.5 py-1.5 text-xs"
            style={{ borderColor: 'var(--prism-border-strong)' }}
          >
            关闭
          </button>
          <button
            type="button"
            onClick={() => onStartWithSummary(result)}
            className="rounded-xl px-4 py-1.5 text-xs font-semibold text-white"
            style={{ background: 'var(--prism-accent)' }}
          >
            带摘要开启新会话
          </button>
        </div>
      </div>
    </div>
  );
}
