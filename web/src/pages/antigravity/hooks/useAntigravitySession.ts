import { useCallback, useMemo, useState } from 'react';
import { apiFetch, callTool } from '../../../lib/api';
import type { ChatTurn, CompressResult, ConversationItem, TaskDetail, TaskSummary } from '../types';

export function useAntigravitySession({
  activeModel,
  setWorkspace,
  setTurns,
  scrollToBottom,
  notify,
}: {
  activeModel: string;
  setWorkspace: (ws: string) => void;
  setTurns: React.Dispatch<React.SetStateAction<ChatTurn[]>>;
  scrollToBottom: () => void;
  notify: (msg: string, type?: 'ok' | 'err' | 'info') => void;
}) {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [convSearch, setConvSearch] = useState('');
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [linkedConv, setLinkedConv] = useState<ConversationItem | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [compressingId, setCompressingId] = useState<string | null>(null);
  const [compressResult, setCompressResult] = useState<CompressResult | null>(null);
  const [selectedTaskDetail, setSelectedTaskDetail] = useState<TaskDetail | null>(null);

  const loadConversations = useCallback(async () => {
    setLoadingConvs(true);
    try {
      const res = await apiFetch<{ ok: true; conversations: ConversationItem[] }>(
        '/api/antigravity/conversations?limit=50',
      );
      setConversations(res.conversations || []);
    } catch {
      const fallback = await callTool<{ conversations: ConversationItem[] }>(
        'antigravity_list_conversations',
        { limit: 50 },
      ).catch(() => ({ conversations: [] }));
      setConversations(fallback.conversations || []);
    } finally {
      setLoadingConvs(false);
    }
  }, []);

  const loadTasks = useCallback(async () => {
    const res = await callTool<{ tasks: TaskSummary[] }>('antigravity_list_tasks', {
      limit: 40,
    }).catch(() => ({ tasks: [] }));
    setTasks(res.tasks || []);
  }, []);

  const handleSelectConversation = useCallback(
    async (conv: ConversationItem) => {
      setLinkedConv(conv);
      if (conv.workspace) setWorkspace(conv.workspace);
      setLoadingHistory(true);
      try {
        const res = await apiFetch<{
          ok: true;
          conversationId: string;
          title: string;
          workspace: string;
          turns: Array<{ stepIndex: number; prompt: string; response: string }>;
        }>(`/api/antigravity/conversations/${encodeURIComponent(conv.id)}`);

        const loadedTurns: ChatTurn[] = (res.turns || []).map((t, idx) => ({
          id: `hist_${conv.id}_${t.stepIndex}_${idx}`,
          prompt: t.prompt,
          response: t.response,
          thinking: '',
          stderr: '',
          error: null,
          model: activeModel || 'Antigravity',
          workspace: res.workspace || conv.workspace,
          conversationId: conv.id,
          status: 'completed',
          startedAt: conv.lastModifiedTime,
          durationMs: 0,
          ttftMs: null,
          tokensPerSec: 0,
          usageSource: 'estimated',
          usage: {
            inputTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            cacheReadTokens: 0,
            totalTokens: 0,
          },
          steps: [],
          isHistory: true,
        }));
        setTurns(loadedTurns);
        setTimeout(scrollToBottom, 60);
      } catch (err) {
        notify(`读取历史会话失败：${(err as Error).message}`, 'err');
        setTurns([]);
      } finally {
        setLoadingHistory(false);
      }
    },
    [activeModel, notify, scrollToBottom, setTurns, setWorkspace],
  );

  const handleOpenHistoryTask = useCallback(
    async (taskId: string) => {
      try {
        const detail = await callTool<TaskDetail>('antigravity_get_task', { taskId });
        setSelectedTaskDetail(detail);
      } catch (err) {
        notify((err as Error).message, 'err');
      }
    },
    [notify],
  );

  const handleLoadTaskInChat = useCallback(
    (detail: TaskDetail) => {
      const turn: ChatTurn = {
        id: detail.id,
        prompt: detail.promptFull || detail.prompt,
        response: detail.stdout || '',
        thinking: detail.thinking || '',
        stderr: detail.stderr || '',
        error: detail.error,
        model: detail.model,
        workspace: detail.workspace,
        conversationId: detail.conversationId,
        status: detail.status,
        startedAt: detail.startedAt,
        durationMs: detail.durationMs,
        ttftMs: detail.ttftMs,
        tokensPerSec: detail.tokensPerSec,
        usageSource: detail.usageSource || 'estimated',
        usage: {
          inputTokens: detail.inputTokens || 0,
          outputTokens: detail.outputTokens || 0,
          thinkingTokens: detail.thinkingTokens || 0,
          cacheReadTokens: detail.cacheReadTokens || 0,
          totalTokens: detail.totalTokens || 0,
        },
        steps: detail.steps || [],
      };
      setTurns([turn]);
      if (detail.workspace) setWorkspace(detail.workspace);
      setSelectedTaskDetail(null);
    },
    [setTurns, setWorkspace],
  );

  const handleCompressConversation = useCallback(
    async (convId: string, useAiSummary = false) => {
      setCompressingId(convId);
      try {
        const res = await callTool<CompressResult>('antigravity_compress_conversation', {
          conversationId: convId,
          useAiSummary,
        });
        if (!res.success) {
          notify(res.message || '压缩失败', 'err');
          return;
        }
        setCompressResult(res);
      } catch (err) {
        notify((err as Error).message, 'err');
      } finally {
        setCompressingId(null);
      }
    },
    [notify],
  );

  const handleRenameConversation = useCallback(
    async (convId: string, nextTitle: string) => {
      const clean = nextTitle.trim();
      try {
        await apiFetch<{ ok: true; conversationId: string; title: string }>(
          `/api/antigravity/conversations/${encodeURIComponent(convId)}/rename`,
          {
            method: 'POST',
            body: JSON.stringify({ title: clean }),
          },
        );
        const displayTitle = clean || '未命名会话';
        setConversations((prev) =>
          prev.map((c) => (c.id === convId ? { ...c, title: displayTitle } : c)),
        );
        setLinkedConv((prev) =>
          prev && prev.id === convId ? { ...prev, title: displayTitle } : prev,
        );
        notify(clean ? `已重命名会话：${clean}` : '已恢复默认会话标题', 'ok');
      } catch (err) {
        notify(`重命名失败：${(err as Error).message}`, 'err');
      }
    },
    [notify],
  );

  const handleStartNewConversation = useCallback(() => {
    setLinkedConv(null);
    setTurns([]);
  }, [setTurns]);

  const filteredConversations = useMemo(() => {
    const q = convSearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.workspace.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q),
    );
  }, [conversations, convSearch]);

  return {
    conversations,
    filteredConversations,
    loadingConvs,
    convSearch,
    setConvSearch,
    tasks,
    linkedConv,
    setLinkedConv,
    loadingHistory,
    compressingId,
    compressResult,
    setCompressResult,
    selectedTaskDetail,
    setSelectedTaskDetail,
    loadConversations,
    loadTasks,
    handleSelectConversation,
    handleOpenHistoryTask,
    handleLoadTaskInChat,
    handleCompressConversation,
    handleRenameConversation,
    handleStartNewConversation,
  };
}
