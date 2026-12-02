import React, { useState } from 'react';
import { History, Loader2, MessageSquare, Minimize2, Pencil, Plus, Search } from 'lucide-react';
import type { ConversationItem, TaskSummary } from '../types';
import { formatDuration, formatNumber, formatRelTime } from '../utils';

export interface ConversationSidebarProps {
  collapsed: boolean;
  leftTab: 'conversations' | 'history';
  onChangeTab: (tab: 'conversations' | 'history') => void;
  conversations: ConversationItem[];
  filteredConversations: ConversationItem[];
  loadingConvs: boolean;
  convSearch: string;
  onConvSearchChange: (q: string) => void;
  linkedConvId: string | null;
  compressingId: string | null;
  tasks: TaskSummary[];
  onStartNew: () => void;
  onSelectConversation: (conv: ConversationItem) => void;
  onCompressConversation: (convId: string) => void;
  onRenameConversation: (convId: string, title: string) => void;
  onOpenHistoryTask: (taskId: string) => void;
}

export function ConversationSidebar({
  collapsed,
  leftTab,
  onChangeTab,
  conversations,
  filteredConversations,
  loadingConvs,
  convSearch,
  onConvSearchChange,
  linkedConvId,
  compressingId,
  tasks,
  onStartNew,
  onSelectConversation,
  onCompressConversation,
  onRenameConversation,
  onOpenHistoryTask,
}: ConversationSidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');

  const commitRename = (conv: ConversationItem) => {
    setEditingId(null);
    const trimmed = editTitle.trim();
    if (trimmed !== conv.title) {
      onRenameConversation(conv.id, trimmed);
    }
  };

  return (
    <aside
      className={`prism-sidebar-transition hidden shrink-0 flex-col border-r md:flex ${
        collapsed
          ? 'w-0 overflow-hidden border-r-0 opacity-0'
          : 'w-[272px] opacity-100 xl:w-[304px]'
      }`}
      style={{
        background: 'var(--prism-sidebar)',
        borderColor: 'var(--prism-border)',
      }}
    >
      <div
        className="flex items-center justify-between gap-1.5 border-b p-2"
        style={{ borderColor: 'var(--prism-border)' }}
      >
        <div
          className="grid flex-1 grid-cols-2 rounded-lg p-0.5 text-[11px] font-medium"
          style={{ background: 'var(--prism-surface-2)' }}
        >
          <button
            type="button"
            onClick={() => onChangeTab('conversations')}
            className="flex items-center justify-center gap-1 rounded-md py-1 transition"
            style={{
              background: leftTab === 'conversations' ? 'var(--prism-surface)' : 'transparent',
              color: leftTab === 'conversations' ? 'var(--prism-text)' : 'var(--prism-text-muted)',
            }}
          >
            <MessageSquare className="h-3 w-3" />
            会话 ({conversations.length})
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('history')}
            className="flex items-center justify-center gap-1 rounded-md py-1 transition"
            style={{
              background: leftTab === 'history' ? 'var(--prism-surface)' : 'transparent',
              color: leftTab === 'history' ? 'var(--prism-text)' : 'var(--prism-text-muted)',
            }}
          >
            <History className="h-3 w-3" />
            记录 ({tasks.length})
          </button>
        </div>
        <button
          type="button"
          onClick={onStartNew}
          title="开启新对话"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition hover:opacity-85"
          style={{
            borderColor: 'var(--prism-border-strong)',
            background: 'var(--prism-accent-soft)',
            color: 'var(--prism-accent)',
          }}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {leftTab === 'conversations' ? (
        <>
          <div className="p-2 pb-1">
            <div
              className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs"
              style={{
                borderColor: 'var(--prism-border)',
                background: 'var(--prism-surface)',
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--prism-text-dim)' }} />
              <input
                value={convSearch}
                onChange={(e) => onConvSearchChange(e.target.value)}
                placeholder="搜索历史会话…"
                className="w-full bg-transparent text-xs outline-none"
                style={{ color: 'var(--prism-text)' }}
              />
            </div>
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto p-2 pt-1">
            {loadingConvs && conversations.length === 0 ? (
              <div
                className="flex items-center justify-center gap-2 py-8 text-xs"
                style={{ color: 'var(--prism-text-dim)' }}
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                加载会话列表…
              </div>
            ) : (
              filteredConversations.map((c) => {
                const isLinked = linkedConvId === c.id;
                const isEditing = editingId === c.id;
                const occTone =
                  c.occupancyPercent >= 80
                    ? '#f43f5e'
                    : c.occupancyPercent >= 50
                      ? '#f59e0b'
                      : 'var(--prism-accent)';
                return (
                  <div
                    key={c.id}
                    onClick={() => !isEditing && onSelectConversation(c)}
                    className="prism-sidebar-item group relative cursor-pointer rounded-xl border px-2.5 py-2"
                    style={{
                      borderColor: isLinked ? 'var(--prism-accent)' : 'transparent',
                      background: isLinked ? 'var(--prism-accent-soft)' : 'transparent',
                    }}
                  >
                    {isLinked && (
                      <span
                        className="absolute left-0 top-2.5 bottom-2.5 w-0.5 rounded-full"
                        style={{ background: 'var(--prism-accent)' }}
                      />
                    )}
                    <div className="flex items-center justify-between gap-1.5">
                      {isEditing ? (
                        <input
                          type="text"
                          autoFocus
                          value={editTitle}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setEditTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(c);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          onBlur={() => commitRename(c)}
                          className="w-full rounded border px-1.5 py-0.5 text-[12px] outline-none"
                          style={{
                            borderColor: 'var(--prism-accent)',
                            background: 'var(--prism-canvas)',
                            color: 'var(--prism-text)',
                          }}
                        />
                      ) : (
                        <span className="truncate text-[12px] font-medium leading-snug">
                          {c.title}
                        </span>
                      )}
                      {!isEditing && (
                        <span
                          className="shrink-0 font-mono text-[10px]"
                          style={{ color: 'var(--prism-text-dim)' }}
                        >
                          {formatRelTime(c.lastModifiedTime)}
                        </span>
                      )}
                    </div>
                    <div
                      className="relative mt-1 flex items-center justify-between gap-1.5 text-[10.5px]"
                      style={{ color: 'var(--prism-text-dim)' }}
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-1 font-mono">
                        {c.source === 'cli' && (
                          <span
                            className="shrink-0 rounded px-1 py-px text-[9px] font-semibold leading-tight uppercase"
                            style={{
                              background: 'var(--prism-accent-soft)',
                              color: 'var(--prism-accent)',
                            }}
                          >
                            CLI
                          </span>
                        )}
                        <span className="truncate">
                          {c.workspace
                            ? c.workspace.split(/[\\/]/).filter(Boolean).pop() || c.workspace
                            : '默认'}
                        </span>
                        <span className="shrink-0 opacity-75">· {c.stepCount}步</span>
                      </span>
                      <span
                        className="pointer-events-none absolute right-0 flex shrink-0 items-center gap-1 rounded-md pl-2 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100"
                        style={{
                          background: isLinked ? 'var(--prism-surface)' : 'var(--prism-sidebar)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingId(c.id);
                            setEditTitle(c.title);
                          }}
                          className="inline-flex h-5 w-5 items-center justify-center rounded-md border transition hover:opacity-85"
                          style={{
                            borderColor: 'var(--prism-border)',
                            background: 'var(--prism-surface-2)',
                            color: 'var(--prism-text-muted)',
                          }}
                          title="重命名会话"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCompressConversation(c.id);
                          }}
                          disabled={compressingId === c.id}
                          className="inline-flex h-5 items-center gap-0.5 rounded-md border px-1.5 text-[10px] transition hover:opacity-85"
                          style={{
                            borderColor: 'var(--prism-border)',
                            background: 'var(--prism-surface-2)',
                            color: 'var(--prism-text-muted)',
                          }}
                          title="压缩上下文"
                        >
                          {compressingId === c.id ? (
                            <Loader2 className="h-2.5 w-2.5 animate-spin" />
                          ) : (
                            <Minimize2 className="h-2.5 w-2.5" />
                          )}
                          压缩
                        </button>
                      </span>
                    </div>
                    {(isLinked || c.occupancyPercent >= 5) && (
                      <div
                        className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full"
                        style={{ background: 'var(--prism-surface-2)' }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.max(4, Math.min(100, c.occupancyPercent))}%`,
                            background: occTone,
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
            {!loadingConvs && !filteredConversations.length && (
              <div className="py-10 text-center text-xs" style={{ color: 'var(--prism-text-dim)' }}>
                暂无匹配的本地会话
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="flex-1 space-y-1.5 overflow-y-auto p-2">
          {tasks.map((t) => {
            const isMcp = t.triggerSource !== 'web';
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onOpenHistoryTask(t.id)}
                className="prism-sidebar-item w-full rounded-xl border p-2.5 text-left"
                style={{
                  borderColor: 'var(--prism-border)',
                  background: 'var(--prism-surface)',
                }}
              >
                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                  <span
                    className="flex min-w-0 items-center gap-1.5 font-mono"
                    style={{ color: 'var(--prism-text-muted)' }}
                  >
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{
                        background:
                          t.status === 'completed'
                            ? '#10b981'
                            : t.status === 'running'
                              ? '#6366f1'
                              : '#f43f5e',
                      }}
                    />
                    <span
                      className="shrink-0 rounded px-1 py-px text-[9px] font-semibold uppercase"
                      style={{
                        background: isMcp ? 'rgba(139,92,246,0.16)' : 'var(--prism-accent-soft)',
                        color: isMcp ? '#a78bfa' : 'var(--prism-accent)',
                      }}
                    >
                      {isMcp ? 'MCP' : 'Web'}
                    </span>
                    <span className="truncate">{t.model}</span>
                  </span>
                  <span
                    className="shrink-0 font-mono text-[10px]"
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    {formatDuration(t.durationMs)}
                  </span>
                </div>
                <div className="mt-1 line-clamp-2 text-xs leading-snug">{t.prompt}</div>
                <div
                  className="mt-1.5 flex items-center justify-between font-mono text-[10px]"
                  style={{ color: 'var(--prism-text-dim)' }}
                >
                  <span>
                    {formatNumber(t.totalTokens)} tok · {t.tokensPerSec} tok/s
                  </span>
                  <span>{formatRelTime(t.startedAt)}</span>
                </div>
              </button>
            );
          })}
          {!tasks.length && (
            <div className="py-10 text-center text-xs" style={{ color: 'var(--prism-text-dim)' }}>
              暂无 MCP 或控制台调用记录
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
