import React, { useCallback, useEffect, useState } from 'react';
import { Bot, CheckCircle2, Clock, Loader2, Play, RefreshCw, Square, XCircle } from 'lucide-react';
import { callTool } from '../lib/api';
import type { SanitizedConfig } from '../types';
import { Badge, Button, Card, inputCls } from './ui';

interface AntigravityStatusRes {
  enabled: boolean;
  installed: boolean;
  binaryPath: string | null;
  version: string | null;
  appInstalled: boolean;
  defaultWorkspace: string;
  defaultTimeoutSec: number;
  autoApprovePermissions: boolean;
  sandbox: boolean;
  runningTasks: number;
  probeError: string | null;
}

interface AntigravityTaskSummary {
  id: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'timeout';
  workspace: string;
  promptPreview: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number;
  exitCode: number | null;
  outputLength: number;
  error: string | null;
}

interface AntigravityTaskDetail {
  id: string;
  prompt: string;
  workspace: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'timeout';
  startedAt: string;
  finishedAt?: string;
  durationMs: number;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  error?: string;
}

const STATUS_META: Record<
  AntigravityTaskSummary['status'],
  { label: string; tone: 'info' | 'ok' | 'err' | 'warn' | 'neutral' }
> = {
  running: { label: '执行中', tone: 'info' },
  completed: { label: '已完成', tone: 'ok' },
  failed: { label: '失败', tone: 'err' },
  cancelled: { label: '已中止', tone: 'warn' },
  timeout: { label: '超时', tone: 'warn' },
};

export function AntigravityPanel({
  config,
  notify,
}: {
  config: SanitizedConfig | null;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}) {
  const [status, setStatus] = useState<AntigravityStatusRes | null>(null);
  const [tasks, setTasks] = useState<AntigravityTaskSummary[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<AntigravityTaskDetail | null>(null);

  const [workspace, setWorkspace] = useState(
    config?.antigravity?.defaultWorkspace || config?.terminal?.defaultCwd || '',
  );
  const [prompt, setPrompt] = useState('');
  const [continueLatest, setContinueLatest] = useState(false);
  const [autoApprove, setAutoApprove] = useState(
    config?.antigravity?.autoApprovePermissions !== false,
  );
  const [runAsync, setRunAsync] = useState(true);
  const [dispatching, setDispatching] = useState(false);

  useEffect(() => {
    if (!config) return;
    setWorkspace(
      (prev) => prev || config.antigravity?.defaultWorkspace || config.terminal.defaultCwd || '',
    );
    if (config.antigravity) {
      setAutoApprove(config.antigravity.autoApprovePermissions);
    }
  }, [config]);

  const loadData = useCallback(async () => {
    try {
      const [st, list] = await Promise.all([
        callTool<AntigravityStatusRes>('antigravity_status', {}),
        callTool<{ tasks: AntigravityTaskSummary[] }>('antigravity_list_tasks', { limit: 25 }),
      ]);
      setStatus(st);
      setTasks(list.tasks || []);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  }, [notify]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const detail = await callTool<AntigravityTaskDetail>('antigravity_get_task', { taskId: id });
      setSelectedDetail(detail);
    } catch {
      // ignore transient errors while polling
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedTaskId) return;
    void loadDetail(selectedTaskId);
  }, [selectedTaskId, loadDetail]);

  // Auto-poll while any task is running
  useEffect(() => {
    const hasRunning =
      tasks.some((t) => t.status === 'running') || selectedDetail?.status === 'running';
    if (!hasRunning) return;
    const timer = setInterval(() => {
      void loadData();
      if (selectedTaskId) void loadDetail(selectedTaskId);
    }, 2500);
    return () => clearInterval(timer);
  }, [tasks, selectedDetail?.status, selectedTaskId, loadData, loadDetail]);

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) {
      notify('请输入要派发给 Antigravity 的任务指令', 'err');
      return;
    }
    setDispatching(true);
    try {
      const res = await callTool<{ taskId: string; status: string }>('antigravity_run_task', {
        prompt: prompt.trim(),
        workspace: workspace.trim() || undefined,
        continueLatest,
        autoApprove,
        async: runAsync,
      });
      setSelectedTaskId(res.taskId);
      setPrompt('');
      notify(
        runAsync
          ? `任务 ${res.taskId} 已在后台派发给 Antigravity`
          : `任务 ${res.taskId} 执行完成 (${res.status})`,
        'ok',
      );
      await loadData();
      await loadDetail(res.taskId);
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setDispatching(false);
    }
  };

  const handleCancel = async (id: string) => {
    try {
      await callTool('antigravity_cancel_task', { taskId: id });
      notify(`已中止任务 ${id}`, 'info');
      await loadData();
      if (selectedTaskId === id) await loadDetail(id);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400">
            <Bot className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Antigravity 模型联动桥接 (agy CLI)
              </h3>
              {status ? (
                <Badge tone={status.installed ? 'ok' : 'err'}>
                  {status.installed ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      <span>已就绪 v{status.version}</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-3 w-3" />
                      <span>未检测到 agy</span>
                    </>
                  )}
                </Badge>
              ) : (
                <Badge tone="neutral">检测中...</Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
              {status?.binaryPath
                ? `CLI: ${status.binaryPath} · 网页端 Gemini 可通过 antigravity_run_task 直接指挥 Antigravity 修改代码`
                : status?.probeError || '正在探测本机 Antigravity CLI...'}
            </p>
          </div>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void loadData()}
          icon={<RefreshCw className="h-3.5 w-3.5" />}
        >
          刷新状态
        </Button>
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="p-4 lg:col-span-5 space-y-3">
          <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            派发编码/修改任务给 Antigravity
          </h4>
          <form onSubmit={(e) => void handleDispatch(e)} className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="text-slate-500 dark:text-slate-400">目标项目目录</span>
              <input
                type="text"
                value={workspace}
                onChange={(e) => setWorkspace(e.target.value)}
                placeholder="例如 ~/projects/my-app"
                className={`${inputCls} font-mono`}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-500 dark:text-slate-400">任务指令 (Prompt)</span>
              <textarea
                rows={5}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="例如：帮我检查 src/ 目录下的类型错误并修复，完成后运行 npm run typecheck 验证"
                className={inputCls}
              />
            </label>
            <div className="flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-300">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApprove}
                  onChange={(e) => setAutoApprove(e.target.checked)}
                />
                <span>自动批准工具权限</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={continueLatest}
                  onChange={(e) => setContinueLatest(e.target.checked)}
                />
                <span>延续上次会话</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={runAsync}
                  onChange={(e) => setRunAsync(e.target.checked)}
                />
                <span>后台异步执行</span>
              </label>
            </div>
            <Button
              variant="primary"
              type="submit"
              loading={dispatching}
              disabled={!status?.installed}
              icon={<Play className="h-3.5 w-3.5" />}
            >
              派发给 Antigravity 执行
            </Button>
          </form>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                近期派发任务 ({tasks.length})
              </span>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1.5">
              {tasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-6 text-center text-xs text-slate-400">
                  暂无任务记录。网页端 Gemini 或此处派发的任务都会实时显示在这里。
                </div>
              ) : (
                tasks.map((t) => {
                  const meta = STATUS_META[t.status] || STATUS_META.completed;
                  const active = selectedTaskId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTaskId(t.id)}
                      className={`w-full rounded-xl border p-2.5 text-left text-xs transition cursor-pointer ${
                        active
                          ? 'border-indigo-500 bg-indigo-500/8'
                          : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          {t.id}
                        </span>
                        <Badge tone={meta.tone}>
                          {t.status === 'running' && <Loader2 className="h-3 w-3 animate-spin" />}
                          <span>{meta.label}</span>
                        </Badge>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                        {t.promptPreview}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-slate-400">
                        <span className="truncate max-w-[180px]">{t.workspace}</span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <Clock className="h-3 w-3" />
                          {(t.durationMs / 1000).toFixed(1)}s
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </Card>

        <Card className="p-4 lg:col-span-7 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {selectedDetail ? `任务输出 · ${selectedDetail.id}` : 'Antigravity 实时执行输出'}
              </h4>
              {selectedDetail && (
                <p className="text-[11px] font-mono text-slate-400 truncate">
                  {selectedDetail.workspace}
                </p>
              )}
            </div>
            {selectedDetail?.status === 'running' && (
              <Button
                variant="danger"
                size="xs"
                onClick={() => void handleCancel(selectedDetail.id)}
                icon={<Square className="h-3 w-3" />}
              >
                中止任务
              </Button>
            )}
          </div>

          {selectedDetail?.error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 font-mono">
              {selectedDetail.error}
            </div>
          )}

          <pre className="flex-1 min-h-[420px] max-h-[560px] overflow-auto rounded-xl bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap break-words">
            {selectedDetail
              ? selectedDetail.stdout ||
                selectedDetail.stderr ||
                (selectedDetail.status === 'running'
                  ? 'Antigravity 模型正在思考与执行代码变更，请稍候...'
                  : '(无输出内容)')
              : '在左侧输入指令派发给 Antigravity，或选择历史任务查看完整执行输出。\n\n你也可以直接在网页端 Gemini 中说：\n「请调用 antigravity_run_task，在当前项目里帮我重构 xxx 模块」'}
          </pre>
        </Card>
      </div>
    </div>
  );
}
