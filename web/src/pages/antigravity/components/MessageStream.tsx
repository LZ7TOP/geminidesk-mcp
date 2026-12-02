import React from 'react';
import { FolderOpen, Loader2 } from 'lucide-react';
import type { ChatTurn } from '../types';
import { AssistantTurnCard } from './AssistantTurnCard';
import { AntigravityLogo } from './ProviderBrandIcon';

export interface MessageStreamProps {
  loadingHistory: boolean;
  turns: ChatTurn[];
  activeModelLabel: string;
  workspace: string;
  isPrismDark: boolean;
  liveElapsedSec: number;
  copiedTurnId: string | null;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  onOpenFolderPicker: () => void;
  onCopyTurn: (turn: ChatTurn) => void;
  onRetryTurn: (prompt: string) => void;
}

export function MessageStream({
  loadingHistory,
  turns,
  activeModelLabel,
  workspace,
  isPrismDark,
  liveElapsedSec,
  copiedTurnId,
  messagesEndRef,
  onOpenFolderPicker,
  onCopyTurn,
  onRetryTurn,
}: MessageStreamProps) {
  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-6">
      {loadingHistory ? (
        <div
          className="flex h-full items-center justify-center gap-2 text-xs"
          style={{ color: 'var(--prism-text-muted)' }}
        >
          <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--prism-accent)' }} />
          正在读取历史会话消息…
        </div>
      ) : turns.length === 0 ? (
        <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center text-center">
          <div
            className="mb-3.5 flex h-12 w-12 items-center justify-center overflow-hidden rounded-2xl border p-1.5 shadow-sm"
            style={{
              borderColor: 'var(--prism-border-strong)',
              background: 'var(--prism-surface)',
            }}
          >
            <AntigravityLogo className="h-9 w-9" />
          </div>
          <div className="text-sm font-semibold tracking-tight">
            Antigravity · {activeModelLabel}
          </div>
          <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--prism-text-dim)' }}>
            选择左侧历史会话回放并续聊，或点击下方指定工作区文件夹后直接输入指令
          </p>
          <button
            type="button"
            onClick={onOpenFolderPicker}
            className="mt-3.5 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11.5px] transition hover:opacity-90"
            style={{
              borderColor: 'var(--prism-border-strong)',
              background: 'var(--prism-surface)',
              color: 'var(--prism-text-muted)',
            }}
          >
            <FolderOpen className="h-3.5 w-3.5" style={{ color: 'var(--prism-accent)' }} />
            <span className="max-w-[320px] truncate">{workspace || '选择新对话打开的文件夹…'}</span>
          </button>
        </div>
      ) : (
        <div className="mx-auto max-w-[820px] min-w-0 space-y-5">
          {turns.map((turn) => (
            <AssistantTurnCard
              key={turn.id}
              turn={turn}
              isPrismDark={isPrismDark}
              liveElapsedSec={liveElapsedSec}
              copiedTurnId={copiedTurnId}
              onCopy={onCopyTurn}
              onRetry={onRetryTurn}
            />
          ))}
          <div ref={messagesEndRef} />
        </div>
      )}
    </div>
  );
}
