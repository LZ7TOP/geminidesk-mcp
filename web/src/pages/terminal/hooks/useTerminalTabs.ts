import { useEffect, useRef, useState } from 'react';
import { apiFetch, consumeSseStream } from '../../../lib/api';
import type { SanitizedConfig } from '../../../types';
import type { TermTab } from '../types';
import { useXtermInstance } from './useXtermInstance';

function toCrlf(text: string): string {
  return text.replace(/\r?\n/g, '\r\n');
}

export function useTerminalTabs(
  config: SanitizedConfig | null,
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void,
) {
  const defaultCwd = config?.terminal?.defaultCwd || '';
  const [tabs, setTabs] = useState<TermTab[]>([
    {
      id: 1,
      title: '终端 1',
      cwd: defaultCwd,
      runId: null,
      meta: '就绪',
      buffer:
        '\x1b[36m[GeminiDesk MCP]\x1b[0m 流式终端已就绪（xterm.js 渲染），支持 ANSI 彩色与实时中止。\r\n',
      history: [],
    },
  ]);
  const [activeId, setActiveId] = useState(1);
  const [nextId, setNextId] = useState(2);
  const [command, setCommand] = useState('');
  const [cwdInput, setCwdInput] = useState(defaultCwd);
  const [timeoutMs, setTimeoutMs] = useState(config?.terminal?.timeoutMs ?? 60000);
  const [shellInput, setShellInput] = useState('');

  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const runAbortRef = useRef(new Map<number, AbortController>());
  const activeTab = tabs.find((t) => t.id === activeId) || tabs[0];

  const { hostRef, write, reset } = useXtermInstance(activeId, activeTab?.buffer || '');

  useEffect(() => {
    const map = runAbortRef.current;
    return () => {
      for (const ctrl of map.values()) ctrl.abort();
      map.clear();
    };
  }, []);

  useEffect(() => {
    if (activeTab) setCwdInput(activeTab.cwd || defaultCwd);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const writeChunkToTab = (tabId: number, chunk: string) => {
    const normalized = toCrlf(chunk);
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId ? { ...t, buffer: (t.buffer + normalized).slice(-120_000) } : t,
      ),
    );
    if (activeIdRef.current === tabId) write(normalized);
  };

  const handleCreateTab = () => {
    const id = nextId;
    setNextId((n) => n + 1);
    setTabs((prev) => [
      ...prev,
      {
        id,
        title: `终端 ${id}`,
        cwd: cwdInput || defaultCwd,
        runId: null,
        meta: '就绪',
        buffer: '\x1b[36m[Local System MCP]\x1b[0m 新标签页已就绪。\r\n',
        history: [],
      },
    ]);
    setActiveId(id);
  };

  const handleCloseTab = (id: number) => {
    if (tabs.length <= 1) return;
    runAbortRef.current.get(id)?.abort();
    runAbortRef.current.delete(id);
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeId === id) setActiveId(remaining[0].id);
  };

  const handleClear = () => {
    setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, buffer: '' } : t)));
    reset();
  };

  const handleStop = async () => {
    if (!activeTab?.runId || activeTab.runId === 'pending') return;
    try {
      await apiFetch('/api/terminal/kill', {
        method: 'POST',
        body: JSON.stringify({ runId: activeTab.runId }),
      });
      writeChunkToTab(activeTab.id, '\r\n\x1b[33m[已发送中止信号 SIGTERM]\x1b[0m\r\n');
      notify('已中止正在执行的命令', 'info');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = command.trim();
    if (!cmd || activeTab.runId) return;
    const targetTabId = activeTab.id;
    const targetCwd = cwdInput.trim() || undefined;
    setTabs((prev) =>
      prev.map((t) =>
        t.id === targetTabId
          ? {
              ...t,
              cwd: targetCwd || t.cwd,
              runId: 'pending',
              meta: '启动中...',
              history: [cmd, ...t.history.filter((h) => h !== cmd)].slice(0, 30),
            }
          : t,
      ),
    );
    writeChunkToTab(targetTabId, `\r\n\x1b[1;34m$ ${cmd}\x1b[0m\r\n`);
    const ctrl = new AbortController();
    runAbortRef.current.set(targetTabId, ctrl);
    try {
      await consumeSseStream(
        '/api/terminal/stream',
        {
          method: 'POST',
          signal: ctrl.signal,
          body: JSON.stringify({
            command: cmd,
            cwd: targetCwd,
            shell: shellInput.trim() || undefined,
            timeoutMs,
          }),
        },
        (eventName, rawPayload) => {
          const payload = (rawPayload ?? {}) as Record<string, unknown>;
          if (eventName === 'start') {
            const runId = String(payload.runId || '');
            const cwd = String(payload.cwd || '');
            setTabs((prev) =>
              prev.map((t) =>
                t.id === targetTabId
                  ? { ...t, runId, cwd, meta: `运行中 · ID ${runId.slice(0, 8)}` }
                  : t,
              ),
            );
          } else if (eventName === 'chunk') {
            const text = String(payload.text || '');
            writeChunkToTab(
              targetTabId,
              payload.stream === 'stderr' ? `\x1b[31m${text}\x1b[0m` : text,
            );
          } else if (eventName === 'end') {
            if (payload.timedOut)
              writeChunkToTab(targetTabId, '\r\n\x1b[31m[命令超时已强制终止]\x1b[0m\r\n');
            setTabs((prev) =>
              prev.map((t) =>
                t.id === targetTabId
                  ? {
                      ...t,
                      runId: null,
                      meta: `退出码 ${(payload.exitCode as number | null) ?? '-'} · 耗时 ${Number(payload.durationMs ?? 0)}ms`,
                    }
                  : t,
              ),
            );
          } else if (eventName === 'error') {
            writeChunkToTab(
              targetTabId,
              `\r\n\x1b[31m[错误] ${String(payload.error || '执行异常')}\x1b[0m\r\n`,
            );
            setTabs((prev) =>
              prev.map((t) => (t.id === targetTabId ? { ...t, runId: null, meta: '执行失败' } : t)),
            );
          }
        },
      );
    } catch (err) {
      if (ctrl.signal.aborted) {
        writeChunkToTab(targetTabId, '\r\n\x1b[33m[连接已断开，命令已在服务端中止]\x1b[0m\r\n');
        setTabs((prev) =>
          prev.map((t) => (t.id === targetTabId ? { ...t, runId: null, meta: '已中止' } : t)),
        );
        return;
      }
      const msg = (err as Error).message;
      writeChunkToTab(targetTabId, `\r\n\x1b[31m[错误] ${msg}\x1b[0m\r\n`);
      setTabs((prev) =>
        prev.map((t) => (t.id === targetTabId ? { ...t, runId: null, meta: '连接失败' } : t)),
      );
      notify(msg, 'err');
    } finally {
      runAbortRef.current.delete(targetTabId);
    }
  };

  return {
    defaultCwd,
    tabs,
    activeTab,
    setActiveId,
    command,
    setCommand,
    cwdInput,
    setCwdInput,
    timeoutMs,
    setTimeoutMs,
    shellInput,
    setShellInput,
    hostRef,
    isRunning: Boolean(activeTab?.runId),
    handleCreateTab,
    handleCloseTab,
    handleClear,
    handleStop,
    handleExecute,
  };
}
