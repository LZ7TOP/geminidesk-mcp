import React, { useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal as XTerm } from '@xterm/xterm';
import { Eraser, History, Play, Plus, Square, Terminal as TermIcon, X } from 'lucide-react';
import { apiFetch, consumeSseStream } from '../lib/api';
import type { SanitizedConfig } from '../types';
import {
  Badge,
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  Card,
  inputCls,
} from '../components/ui';

interface TermTab {
  id: number;
  title: string;
  cwd: string;
  runId: string | null;
  meta: string;
  buffer: string;
  history: string[];
}

function toCrlf(text: string): string {
  return text.replace(/\r?\n/g, '\r\n');
}

const POSIX_QUICK_COMMANDS = [
  { label: 'pwd & ls', cmd: 'pwd && ls -la' },
  { label: 'git status', cmd: 'git status -sb' },
  { label: '系统负载', cmd: 'uptime && vm_stat | head -n 8' },
  { label: '监听端口', cmd: 'lsof -iTCP -sTCP:LISTEN -P -n | head -n 20' },
  { label: '实时流测试', cmd: 'for i in 1 2 3; do echo "tick $i"; sleep 0.4; done' },
];

const WIN_QUICK_COMMANDS = [
  { label: '当前目录', cmd: 'cd && dir' },
  { label: 'git status', cmd: 'git status -sb' },
  { label: '系统信息', cmd: 'systeminfo | findstr /B /C:"OS"' },
  { label: '监听端口', cmd: 'netstat -ano | findstr LISTENING' },
  {
    label: '实时流测试',
    cmd: 'for /L %i in (1,1,3) do @(echo tick %i & ping -n 2 127.0.0.1 >nul)',
  },
];

export function TerminalView({
  config,
  notify,
}: {
  config: SanitizedConfig | null;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}) {
  const defaultCwd = config?.terminal?.defaultCwd || '';
  const isWinHost = /^[A-Za-z]:/.test(defaultCwd) || defaultCwd.includes('\\');
  const quickCommands = isWinHost ? WIN_QUICK_COMMANDS : POSIX_QUICK_COMMANDS;
  const [tabs, setTabs] = useState<TermTab[]>([
    {
      id: 1,
      title: '终端 1',
      cwd: defaultCwd,
      runId: null,
      meta: '就绪',
      buffer:
        '\x1b[36m[Local System MCP]\x1b[0m 流式终端已就绪（xterm.js 渲染），支持 ANSI 彩色与实时中止。\r\n',
      history: [],
    },
  ]);
  const [activeId, setActiveId] = useState(1);
  const [nextId, setNextId] = useState(2);
  const [command, setCommand] = useState('');
  const [cwdInput, setCwdInput] = useState(defaultCwd);
  const [timeoutMs, setTimeoutMs] = useState(config?.terminal?.timeoutMs ?? 60000);
  const [shellInput, setShellInput] = useState('');

  const xtermHostRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const runAbortRef = useRef(new Map<number, AbortController>());

  // Leaving the view aborts any in-flight command streams; the server cancels the child on disconnect
  useEffect(() => {
    const map = runAbortRef.current;
    return () => {
      for (const ctrl of map.values()) ctrl.abort();
      map.clear();
    };
  }, []);

  const activeTab = tabs.find((t) => t.id === activeId) || tabs[0];

  useEffect(() => {
    const el = xtermHostRef.current;
    if (!el) return;

    const term = new XTerm({
      convertEol: false,
      cursorBlink: false,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontSize: 12.5,
      lineHeight: 1.4,
      scrollback: 3000,
      theme: {
        background: '#080c14',
        foreground: '#e2e8f0',
        cursor: '#818cf8',
        black: '#1e293b',
        red: '#f87171',
        green: '#4ade80',
        yellow: '#fbbf24',
        blue: '#60a5fa',
        magenta: '#c084fc',
        cyan: '#22d3ee',
        white: '#f1f5f9',
      },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(el);
    fitAddon.fit();

    xtermRef.current = term;
    fitRef.current = fitAddon;

    const ro = new ResizeObserver(() => {
      try {
        fitAddon.fit();
      } catch {
        // ignore resize before layout settle
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      term.dispose();
      xtermRef.current = null;
      fitRef.current = null;
    };
  }, []);

  // Sync xterm buffer whenever active tab switches
  useEffect(() => {
    const term = xtermRef.current;
    if (!term || !activeTab) return;
    term.reset();
    if (activeTab.buffer) {
      term.write(activeTab.buffer);
    }
    setCwdInput(activeTab.cwd || defaultCwd);
  }, [activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const writeChunkToTab = (tabId: number, chunk: string) => {
    const normalized = toCrlf(chunk);
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId ? { ...t, buffer: (t.buffer + normalized).slice(-120_000) } : t,
      ),
    );
    if (activeIdRef.current === tabId && xtermRef.current) {
      xtermRef.current.write(normalized);
    }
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
    if (activeId === id) {
      setActiveId(remaining[0].id);
    }
  };

  const handleClear = () => {
    setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, buffer: '' } : t)));
    xtermRef.current?.reset();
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
            if (payload.stream === 'stderr') {
              writeChunkToTab(targetTabId, `\x1b[31m${text}\x1b[0m`);
            } else {
              writeChunkToTab(targetTabId, text);
            }
          } else if (eventName === 'end') {
            const code = payload.exitCode as number | null;
            const dur = Number(payload.durationMs ?? 0);
            const timedOut = Boolean(payload.timedOut);
            if (timedOut) {
              writeChunkToTab(targetTabId, '\r\n\x1b[31m[命令超时已强制终止]\x1b[0m\r\n');
            }
            setTabs((prev) =>
              prev.map((t) =>
                t.id === targetTabId
                  ? {
                      ...t,
                      runId: null,
                      meta: `退出码 ${code ?? '-'} · 耗时 ${dur}ms`,
                    }
                  : t,
              ),
            );
          } else if (eventName === 'error') {
            const msg = String(payload.error || '执行异常');
            writeChunkToTab(targetTabId, `\r\n\x1b[31m[错误] ${msg}\x1b[0m\r\n`);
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

  const isRunning = Boolean(activeTab?.runId);

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {tabs.map((tab) => {
              const active = tab.id === activeTab.id;
              return (
                <div
                  key={tab.id}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-medium ${
                    active
                      ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveId(tab.id)}
                    className="inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <TermIcon className="h-3.5 w-3.5" />
                    <span>{tab.title}</span>
                    {tab.runId && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    )}
                  </button>
                  {tabs.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleCloseTab(tab.id)}
                      aria-label={`关闭 ${tab.title}`}
                      className="rounded p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
            <button type="button" onClick={handleCreateTab} className={btnGhost}>
              <Plus className="h-3.5 w-3.5" />
              <span>新建标签</span>
            </button>
          </div>
          <Badge tone={isRunning ? 'ok' : 'neutral'}>{activeTab.meta}</Badge>
        </div>

        <form onSubmit={handleExecute} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[260px]">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center font-mono text-xs text-indigo-500">
              $
            </span>
            <input
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="输入命令，例如 ls -la 或 npm run build"
              className={`${inputCls} pl-7 font-mono`}
              required
            />
          </div>
          <button type="submit" disabled={isRunning} className={btnPrimary}>
            <Play className="h-3.5 w-3.5" />
            <span>执行</span>
          </button>
          {isRunning && (
            <button type="button" onClick={() => void handleStop()} className={btnDanger}>
              <Square className="h-3.5 w-3.5" />
              <span>中止</span>
            </button>
          )}
          <button type="button" onClick={handleClear} className={btnSecondary}>
            <Eraser className="h-3.5 w-3.5" />
            <span>清屏</span>
          </button>
        </form>

        <div className="grid gap-2.5 sm:grid-cols-3">
          <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span>工作目录 (cwd)</span>
            <input
              type="text"
              value={cwdInput}
              onChange={(e) => setCwdInput(e.target.value)}
              placeholder="默认工作目录"
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span>超时 (ms)</span>
            <input
              type="number"
              min={500}
              max={300000}
              value={timeoutMs}
              onChange={(e) => setTimeoutMs(Number(e.target.value) || 60000)}
              className={inputCls}
            />
          </label>
          <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span>指定 Shell (可选)</span>
            <input
              type="text"
              value={shellInput}
              onChange={(e) => setShellInput(e.target.value)}
              placeholder="/bin/zsh"
              className={`${inputCls} font-mono`}
            />
          </label>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-9 overflow-hidden bg-[#080c14] border-slate-800">
          <div ref={xtermHostRef} className="xterm-container h-[440px] w-full" />
        </Card>

        <Card className="p-4 lg:col-span-3 flex flex-col gap-4 h-[440px]">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">常用指令</h3>
            <div className="flex flex-wrap gap-1.5">
              {quickCommands.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => setCommand(q.cmd)}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-[11px] hover:border-indigo-400 cursor-pointer"
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-auto space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
              <History className="h-3.5 w-3.5 text-slate-400" />
              <span>执行历史</span>
            </div>
            {activeTab.history.length === 0 ? (
              <p className="text-xs text-slate-400">暂无记录</p>
            ) : (
              <ul className="space-y-1">
                {activeTab.history.map((h) => (
                  <li key={h}>
                    <button
                      type="button"
                      onClick={() => setCommand(h)}
                      className="w-full truncate rounded-lg px-2 py-1.5 text-left font-mono text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title={h}
                    >
                      $ {h}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
