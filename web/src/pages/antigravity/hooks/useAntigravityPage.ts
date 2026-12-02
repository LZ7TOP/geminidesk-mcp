import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AntigravityPageProps, ChatTurn, CompressResult, ExecMode } from '../types';
import { useOfficialQuota } from './useOfficialQuota';
import { useAntigravitySession } from './useAntigravitySession';
import { useAntigravityStream } from './useAntigravityStream';
import { useStudioUiState } from './useStudioUiState';

export function useAntigravityPage({ config, onConfigUpdated, notify }: AntigravityPageProps) {
  const ui = useStudioUiState();
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [prompt, setPrompt] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [execMode, setExecMode] = useState<ExecMode>('auto');
  const [effort, setEffort] = useState('');
  const [autoApprove, setAutoApprove] = useState(false);
  const [sandbox, setSandbox] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const applyDefaultWorkspace = useCallback((ws: string) => setWorkspace((p) => p || ws), []);
  const scrollToBottom = useCallback(
    () => messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' }),
    [],
  );

  const quota = useOfficialQuota({
    onDefaultWorkspace: applyDefaultWorkspace,
    onConfigUpdated,
    notify,
  });

  const session = useAntigravitySession({
    activeModel: quota.official?.activeModel || 'Antigravity',
    setWorkspace,
    setTurns,
    scrollToBottom,
    notify,
  });

  const onAfterStream = useCallback(() => {
    void session.loadConversations();
    void session.loadTasks();
    void quota.loadOfficial('background');
    // Re-sync conversation list after SQLite WAL settles so new/updated turns appear immediately
    setTimeout(() => void session.loadConversations(), 600);
  }, [quota, session]);

  const stream = useAntigravityStream({
    official: quota.official,
    workspace,
    execMode,
    effort,
    autoApprove,
    sandbox,
    linkedConv: session.linkedConv,
    setLinkedConv: session.setLinkedConv,
    setTurns,
    onAfterStream,
    notify,
  });

  useEffect(() => {
    const agyCfg = config?.antigravity;
    if (!agyCfg) return;
    setWorkspace((p) => p || agyCfg.defaultWorkspace || config.terminal.defaultCwd);
    setAutoApprove(agyCfg.autoApprovePermissions);
    setSandbox(agyCfg.sandbox);
  }, [config]);

  useEffect(() => {
    void session.loadConversations();
    void session.loadTasks();
    void quota.loadOfficial('cached').then(() => void quota.loadOfficial('background'));
  }, [session.loadConversations, session.loadTasks, quota.loadOfficial]);

  useEffect(() => {
    if (stream.streaming) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [turns, stream.streaming]);

  const recentWorkspaces = useMemo(() => {
    const set = new Set<string>();
    if (workspace) set.add(workspace);
    if (quota.official?.defaultWorkspace) set.add(quota.official.defaultWorkspace);
    for (const c of session.conversations) if (c.workspace) set.add(c.workspace);
    for (const r of config?.allowedRoots || []) if (r && r !== '/') set.add(r);
    return Array.from(set);
  }, [workspace, quota.official, session.conversations, config]);

  const activeContextInfo = useMemo(() => {
    const cw = quota.official?.activeModelMeta?.contextWindow || 512_000;
    const latest = turns.length > 0 ? turns[turns.length - 1].usage.totalTokens : 0;
    const used = Math.max(session.linkedConv?.estimatedTotalTokens || 0, latest);
    return {
      used,
      cw,
      pct: Math.min(100, Number(((used / Math.max(10_000, cw)) * 100).toFixed(1))),
    };
  }, [session.linkedConv, turns, quota.official]);

  const disabled = config?.antigravity ? !config.antigravity.enabled : false;

  const cycleExecMode = useCallback(() => {
    setExecMode((m) => (m === 'auto' ? 'plan' : m === 'plan' ? 'accept-edits' : 'auto'));
  }, []);

  const handleSend = useCallback(() => {
    const text = prompt;
    setPrompt('');
    void stream.sendPrompt(text);
  }, [prompt, stream]);

  const handleStartNew = useCallback(() => {
    session.handleStartNewConversation();
    ui.setVialPopoverOpen(false);
  }, [session, ui]);

  const handleCompress = useCallback(
    (id: string) => {
      ui.setVialPopoverOpen(false);
      void session.handleCompressConversation(id, false);
    },
    [session, ui],
  );

  const handleStartWithSummary = useCallback(
    (res: CompressResult) => {
      session.setLinkedConv(null);
      setTurns([]);
      setPrompt(`${res.compressedSummary}\n\n接下来请帮我：`);
      if (res.workspace) setWorkspace(res.workspace);
      session.setCompressResult(null);
    },
    [session],
  );

  return {
    ui,
    quota,
    session,
    stream,
    turns,
    prompt,
    setPrompt,
    workspace,
    setWorkspace,
    execMode,
    cycleExecMode,
    setEffort,
    autoApprove,
    setAutoApprove,
    sandbox,
    setSandbox,
    messagesEndRef,
    recentWorkspaces,
    activeContextInfo,
    disabled,
    handleSend,
    handleStartNew,
    handleCompress,
    handleStartWithSummary,
  };
}
