import React, { useEffect, useState } from 'react';
import { Check, Link2, Minimize2, Pencil, Unlink, X } from 'lucide-react';
import type { ConversationItem } from '../types';

export interface LinkedStripProps {
  linkedConv: ConversationItem;
  compressingId: string | null;
  onCompress: (convId: string) => void;
  onRename: (convId: string, title: string) => void;
  onStartNew: () => void;
}

export function LinkedStrip({
  linkedConv,
  compressingId,
  onCompress,
  onRename,
  onStartNew,
}: LinkedStripProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(linkedConv.title);

  useEffect(() => {
    setEditing(false);
    setDraft(linkedConv.title);
  }, [linkedConv.id, linkedConv.title]);

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed !== linkedConv.title) {
      onRename(linkedConv.id, trimmed);
    }
  };

  return (
    <div
      className="flex items-center justify-between gap-2 border-b px-4 py-1.5 text-xs"
      style={{
        borderColor: 'var(--prism-border)',
        background: 'color-mix(in srgb, var(--prism-surface) 75%, transparent)',
      }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Link2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--prism-accent)' }} />
        {editing ? (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <input
              type="text"
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit();
                if (e.key === 'Escape') {
                  setDraft(linkedConv.title);
                  setEditing(false);
                }
              }}
              onBlur={commit}
              placeholder="输入对话名称…"
              className="w-full max-w-sm rounded-md border px-2 py-0.5 text-xs outline-none"
              style={{
                borderColor: 'var(--prism-accent)',
                background: 'var(--prism-canvas)',
                color: 'var(--prism-text)',
              }}
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={commit}
              className="rounded p-0.5 text-emerald-500 hover:opacity-80"
              title="保存名称"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setDraft(linkedConv.title);
                setEditing(false);
              }}
              className="rounded p-0.5 hover:opacity-80"
              style={{ color: 'var(--prism-text-dim)' }}
              title="取消"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="group inline-flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 text-left transition hover:opacity-85"
            title="点击重命名当前对话"
          >
            <span className="truncate font-medium">{linkedConv.title}</span>
            <Pencil
              className="h-3 w-3 shrink-0 opacity-45 transition group-hover:opacity-100"
              style={{ color: 'var(--prism-text-dim)' }}
            />
          </button>
        )}
        <span
          className="hidden rounded px-1.5 py-0.5 font-mono text-[10px] sm:inline"
          style={{ background: 'var(--prism-surface-2)', color: 'var(--prism-text-dim)' }}
        >
          {linkedConv.id.slice(0, 8)}
        </span>
        <span
          className="hidden rounded px-1.5 py-0.5 font-mono text-[10px] md:inline"
          style={{ background: 'var(--prism-surface-2)', color: 'var(--prism-text-dim)' }}
        >
          {linkedConv.stepCount} 步 · {linkedConv.occupancyPercent.toFixed(1)}%
        </span>
        {linkedConv.source && (
          <span
            className="hidden rounded px-1.5 py-0.5 font-mono text-[9.5px] uppercase sm:inline"
            style={{
              background:
                linkedConv.source === 'cli' ? 'var(--prism-accent-soft)' : 'var(--prism-surface-2)',
              color: linkedConv.source === 'cli' ? 'var(--prism-accent)' : 'var(--prism-text-dim)',
            }}
          >
            {linkedConv.source}
          </span>
        )}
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
