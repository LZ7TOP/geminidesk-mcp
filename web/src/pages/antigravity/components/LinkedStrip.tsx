import React from 'react';
import { Link2, Minimize2, Unlink } from 'lucide-react';
import type { ConversationItem } from '../types';

export interface LinkedStripProps {
  linkedConv: ConversationItem;
  compressingId: string | null;
  onCompress: (convId: string) => void;
  onStartNew: () => void;
}

export function LinkedStrip({
  linkedConv,
  compressingId,
  onCompress,
  onStartNew,
}: LinkedStripProps) {
  return (
    <div
      className="flex items-center justify-between gap-2 border-b px-4 py-1.5 text-xs"
      style={{
        borderColor: 'var(--prism-border)',
        background: 'color-mix(in srgb, var(--prism-surface) 75%, transparent)',
      }}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Link2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--prism-accent)' }} />
        <span className="truncate font-medium">{linkedConv.title}</span>
        <span
          className="hidden rounded px-1.5 py-0.5 font-mono text-[10px] sm:inline"
          style={{ background: 'var(--prism-surface-2)', color: 'var(--prism-text-dim)' }}
        >
          {linkedConv.id.slice(0, 8)}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => onCompress(linkedConv.id)}
          disabled={compressingId === linkedConv.id}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:opacity-80"
          style={{ color: 'var(--prism-text-muted)' }}
        >
          <Minimize2 className="h-3 w-3" />
          压缩
        </button>
        <button
          type="button"
          onClick={onStartNew}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:opacity-80"
          style={{ color: 'var(--prism-text-dim)' }}
        >
          <Unlink className="h-3 w-3" />
          新对话
        </button>
      </div>
    </div>
  );
}
