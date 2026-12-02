import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, consumeSseStream } from '../../../lib/api';
import type { ChatTurn, ConversationItem, ExecMode, OfficialSnapshot, ProcessStep } from '../types';

export function useAntigravityStream({
  official,
  workspace,
  execMode,
  effort,
  autoApprove,
  sandbox,
  linkedConv,
  setLinkedConv,
  setTurns,
  onAfterStream,
  notify,
}: {
  official: OfficialSnapshot | null;
  workspace: string;
  execMode: ExecMode;
  effort: string;
  autoApprove: boolean;
  sandbox: boolean;
  linkedConv: ConversationItem | null;
  setLinkedConv: React.Dispatch<React.SetStateAction<ConversationItem | null>>;
  setTurns: React.Dispatch<React.SetStateAction<ChatTurn[]>>;
  onAfterStream: () => void;
  notify: (msg: string, type?: 'ok' | 'err' | 'info') => void;
}) {
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [streamStartMs, setStreamStartMs] = useState<number>(0);
  const [liveElapsedSec, setLiveElapsedSec] = useState<number>(0);
  const streamAbortRef = useRef<AbortController | null>(null);
  const linkedConvRef = useRef<ConversationItem | null>(linkedConv);
  linkedConvRef.current = linkedConv;

  useEffect(() => {
    if (!streaming || !streamStartMs) return;
    const timer = setInterval(() => {
      setLiveElapsedSec((Date.now() - streamStartMs) / 1000);
    }, 200);
    return () => clearInterval(timer);
  }, [streaming, streamStartMs]);

  const handleStopStream = useCallback(async () => {
    streamAbortRef.current?.abort();
    if (activeTaskId) {
      await apiFetch('/api/antigravity/cancel', {
        method: 'POST',
        body: JSON.stringify({ taskId: activeTaskId }),
      }).catch(() => null);
    }
    setStreaming(false);
    notify('已停止生成', 'info');
  }, [activeTaskId, notify]);

  const sendPrompt = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || streaming) return;

      const turnId = `live_${Date.now()}`;
      const currentModel = official?.activeModel || official?.models?.models?.[0]?.id || 'default';
      const currentWorkspace = workspace.trim() || official?.defaultWorkspace || '';

      const activeLinked = linkedConvRef.current;
      const initialTurn: ChatTurn = {
        id: turnId,
        prompt: trimmed,
        response: '',
        thinking: '',
        stderr: '',
        error: null,
        model: currentModel,
        workspace: currentWorkspace,
        conversationId: activeLinked?.id || null,
        status: 'running',
        startedAt: new Date().toISOString(),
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
      };

      const bindConversation = (cid: string) => {
        if (!cid) return;
        const cur = linkedConvRef.current;
        if (!cur) {
          const nextConv: ConversationItem = {
            id: cid,
            title: trimmed.length > 36 ? `${trimmed.slice(0, 36)}…` : trimmed,
            preview: trimmed.slice(0, 120),
            stepCount: 1,
            status: 'ACTIVE',
            workspace: currentWorkspace,
            lastModifiedTime: new Date().toISOString(),
            parentConversationId: null,
            source: 'cli',
            estimatedInputTokens: 0,
            estimatedOutputTokens: 0,
            estimatedTotalTokens: 0,
            contextWindow: official?.activeModelMeta?.contextWindow || 1_000_000,
            occupancyPercent: 0,
          };
          linkedConvRef.current = nextConv;
          setLinkedConv(nextConv);
        } else if (cur.id !== cid) {
          const migrated: ConversationItem = {
            ...cur,
            id: cid,
            source: 'cli',
            lastModifiedTime: new Date().toISOString(),
          };
          linkedConvRef.current = migrated;
          setLinkedConv(migrated);
        }
      };

      setTurns((prev) => [...prev, initialTurn]);
      setStreaming(true);
      setStreamStartMs(Date.now());
      setLiveElapsedSec(0);

      const ctrl = new AbortController();
      streamAbortRef.current = ctrl;

      const patchTurn = (updater: (t: ChatTurn) => ChatTurn) => {
        setTurns((prev) => prev.map((t) => (t.id === turnId ? updater(t) : t)));
      };

      try {
        await consumeSseStream(
          '/api/antigravity/stream',
          {
            method: 'POST',
            signal: ctrl.signal,
            body: JSON.stringify({
              prompt: trimmed,
              workspace: currentWorkspace || undefined,
              model: currentModel !== 'default' ? currentModel : undefined,
              effort: effort || undefined,
              mode: execMode,
              conversationId: activeLinked?.id || undefined,
              autoApprove,
              sandbox,
            }),
          },
          (eventName, raw) => {
            const data = (raw ?? {}) as Record<string, unknown>;
            if (eventName === 'start') {
              const tid = String(data.taskId || '');
              if (tid) setActiveTaskId(tid);
              patchTurn((t) => ({
                ...t,
                model: String(data.model || t.model),
                workspace: String(data.workspace || t.workspace),
              }));
            } else if (eventName === 'init') {
              const cid = String(data.conversationId || '');
              patchTurn((t) => ({
                ...t,
                conversationId: cid || t.conversationId,
                model: String(data.model || t.model),
              }));
              bindConversation(cid);
            } else if (eventName === 'delta') {
              const textDelta = typeof data.textDelta === 'string' ? data.textDelta : '';
              const thinkingDelta =
                typeof data.thinkingDelta === 'string' ? data.thinkingDelta : '';
              const stepIndex = Number(data.stepIndex ?? 0);
              const stepType = String(data.stepType || '');
              const state = String(data.state || '');
              const toolName = typeof data.toolName === 'string' ? data.toolName : undefined;
              const toolParameters =
                data.toolParameters && typeof data.toolParameters === 'object'
                  ? (data.toolParameters as Record<string, unknown>)
                  : undefined;
              const toolOutput = typeof data.toolOutput === 'string' ? data.toolOutput : undefined;
              const durationSeconds =
                typeof data.durationSeconds === 'number' ? data.durationSeconds : undefined;
              const tokPerSec = Number(data.tokensPerSec ?? 0);
              const ttftMs = typeof data.ttftMs === 'number' ? data.ttftMs : null;
              const usageObj = data.usage as ChatTurn['usage'] | undefined;

              patchTurn((t) => {
                const nextSteps = [...t.steps];
                if (stepType && stepType !== 'user_input') {
                  const idx = nextSteps.findIndex((s) => s.stepIndex === stepIndex);
                  if (idx >= 0) {
                    nextSteps[idx] = {
                      ...nextSteps[idx],
                      stepType: stepType || nextSteps[idx].stepType,
                      state: state || nextSteps[idx].state,
                      toolName: toolName || nextSteps[idx].toolName,
                      toolParameters: toolParameters || nextSteps[idx].toolParameters,
                      toolOutput: toolOutput || nextSteps[idx].toolOutput,
                      thinkingTokens: usageObj?.thinkingTokens || nextSteps[idx].thinkingTokens,
                      durationSeconds: durationSeconds ?? nextSteps[idx].durationSeconds,
                    };
                  } else {
                    nextSteps.push({
                      stepIndex,
                      stepType,
                      state,
                      toolName,
                      toolParameters,
                      toolOutput,
                      thinkingTokens: usageObj?.thinkingTokens,
                      durationSeconds,
                    });
                  }
                }
                return {
                  ...t,
                  response: t.response + textDelta,
                  thinking: t.thinking + thinkingDelta,
                  tokensPerSec: tokPerSec || t.tokensPerSec,
                  ttftMs: ttftMs ?? t.ttftMs,
                  usage: usageObj ? usageObj : t.usage,
                  usageSource: usageObj ? 'official' : t.usageSource,
                  steps: nextSteps,
                };
              });
            } else if (eventName === 'stderr') {
              const errChunk = typeof data.text === 'string' ? data.text : '';
              if (errChunk) {
                patchTurn((t) => ({ ...t, stderr: t.stderr + errChunk }));
              }
            } else if (eventName === 'done') {
              const finalUsage = data.usage as ChatTurn['usage'] | undefined;
              const finalSteps = Array.isArray(data.steps)
                ? (data.steps as ProcessStep[])
                : undefined;
              const cid = typeof data.conversationId === 'string' ? data.conversationId : null;
              if (cid) bindConversation(cid);
              patchTurn((t) => ({
                ...t,
                status: (data.status as ChatTurn['status']) || 'completed',
                conversationId: cid || t.conversationId,
                response:
                  typeof data.response === 'string' && data.response.length >= t.response.length
                    ? data.response
                    : t.response,
                thinking:
                  typeof data.thinking === 'string' && data.thinking.length >= t.thinking.length
                    ? data.thinking
                    : t.thinking,
                stderr: typeof data.stderr === 'string' ? data.stderr : t.stderr,
                error: typeof data.error === 'string' ? data.error : null,
                durationMs: Number(data.durationMs ?? t.durationMs),
                ttftMs: typeof data.ttftMs === 'number' ? data.ttftMs : t.ttftMs,
                tokensPerSec: Number(data.tokensPerSec ?? t.tokensPerSec),
                usageSource: (data.usageSource as 'official' | 'estimated') || t.usageSource,
                usage: finalUsage || t.usage,
                steps: finalSteps && finalSteps.length >= t.steps.length ? finalSteps : t.steps,
              }));
            } else if (eventName === 'error') {
              const msg = String(data.message || '流式执行异常');
              patchTurn((t) => ({ ...t, status: 'failed', error: msg }));
              notify(msg, 'err');
            }
          },
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          const msg = (err as Error).message || '流式连接中断';
          patchTurn((t) => ({ ...t, status: 'failed', error: msg }));
          notify(msg, 'err');
        } else {
          patchTurn((t) => ({ ...t, status: 'cancelled', error: '已手动停止生成' }));
        }
      } finally {
        setStreaming(false);
        setActiveTaskId(null);
        streamAbortRef.current = null;
        onAfterStream();
      }
    },
    [
      autoApprove,
      effort,
      execMode,
      linkedConv,
      notify,
      official,
      onAfterStream,
      sandbox,
      setLinkedConv,
      setTurns,
      streaming,
      workspace,
    ],
  );

  return {
    streaming,
    liveElapsedSec,
    sendPrompt,
    handleStopStream,
  };
}
