import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpCircle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FolderPlus,
  Loader2,
  Play,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Square,
  TerminalSquare,
  XCircle,
} from 'lucide-react';
import { callTool } from '../lib/api';
import type { SanitizedConfig, ViewKey } from '../types';
import { Badge, Button, Card, inputCls, Select } from '../components/ui';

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
  addDirs: string[];
  continueLatest: boolean;
  conversationId?: string;
  autoApprove: boolean;
  sandbox: boolean;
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

const PROMPT_TEMPLATES = [
  {
    label: '代码体检与修复',
    prompt: '请检查当前项目的类型错误、潜在 Bug 和代码异味，直接修复后运行类型检查或测试验证。',
  },
  {
    label: '补充单元测试',
    prompt: '请分析核心模块的关键逻辑，为其补充高质量的单元测试并执行测试确认全部通过。',
  },
  {
    label: 'Git 变更审查',
    prompt: '请审查当前 git status 与 git diff 中的改动，指出潜在风险并优化代码实现。',
  },
  {
    label: '注释与文档完善',
    prompt: '请梳理关键导出函数与配置项，补充清晰的中文注释并同步更新项目文档。',
  },
];

export function AntigravityView({
  config,
  onJumpView,
  notify,
}: {
  config: SanitizedConfig | null;
  onJumpView: (view: ViewKey) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}) {
  const [status, setStatus] = useState<AntigravityStatusRes | null>(null);
  const [tasks, setTasks] = useState<AntigravityTaskSummary[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<AntigravityTaskDetail | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'completed' | 'failed'>(
    'all',
  );

  // Composer state
  const [workspace, setWorkspace] = useState(
    config?.antigravity?.defaultWorkspace || config?.terminal?.defaultCwd || '',
  );
  const [addDirsText, setAddDirsText] = useState('');
  const [prompt, setPrompt] = useState('');
  const [sessionMode, setSessionMode] = useState<'new' | 'continue' | 'resume'>('new');
  const [conversationId, setConversationId] = useState('');
  const [autoApprove, setAutoApprove] = useState(
    config?.antigravity?.autoApprovePermissions !== false,
  );
  const [sandbox, setSandbox] = useState(Boolean(config?.antigravity?.sandbox));
  const [timeoutSec, setTimeoutSec] = useState(
    String(config?.antigravity?.defaultTimeoutSec ?? 300),
  );
  const [runAsync, setRunAsync] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [dispatching, setDispatching] = useState(false);
  const [updatingAgy, setUpdatingAgy] = useState(false);
  const [copiedOutput, setCopiedOutput] = useState(false);

  useEffect(() => {
    if (!config) return;
    setWorkspace(
      (prev) => prev || config.antigravity?.defaultWorkspace || config.terminal.defaultCwd || '',
    );
    if (config.antigravity) {
      setAutoApprove(config.antigravity.autoApprovePermissions);
      setSandbox(config.antigravity.sandbox);
      setTimeoutSec(String(config.antigravity.defaultTimeoutSec));
    }
  }, [config]);

  const loadData = useCallback(async () => {
    try {
      const [st, list] = await Promise.all([
        callTool<AntigravityStatusRes>('antigravity_status', {}),
        callTool<{ tasks: AntigravityTaskSummary[] }>('antigravity_list_tasks', { limit: 40 }),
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
      // ignore transient polling errors
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedTaskId) return;
    void loadDetail(selectedTaskId);
  }, [selectedTaskId, loadDetail]);

  useEffect(() => {
    const hasRunning =
      tasks.some((t) => t.status === 'running') || selectedDetail?.status === 'running';
    if (!hasRunning) return;
    const timer = setInterval(() => {
      void loadData();
      if (selectedTaskId) void loadDetail(selectedTaskId);
    }, 2200);
    return () => clearInterval(timer);
  }, [tasks, selectedDetail?.status, selectedTaskId, loadData, loadDetail]);

  const filteredTasks = useMemo(() => {
    if (statusFilter === 'all') return tasks;
    if (statusFilter === 'failed') {
      return tasks.filter(
        (t) => t.status === 'failed' || t.status === 'timeout' || t.status === 'cancelled',
      );
    }
    return tasks.filter((t) => t.status === statusFilter);
  }, [tasks, statusFilter]);

  const handleDispatch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!prompt.trim()) {
      notify('请输入要发送给 Antigravity 模型的任务指令', 'err');
      return;
    }
    const addDirs = addDirsText
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);

    setDispatching(true);
    try {
      const res = await callTool<{ taskId: string; status: string }>('antigravity_run_task', {
        prompt: prompt.trim(),
        workspace: workspace.trim() || undefined,
        addDirs: addDirs.length > 0 ? addDirs : undefined,
        continueLatest: sessionMode === 'continue',
        conversationId: sessionMode === 'resume' ? conversationId.trim() || undefined : undefined,
        autoApprove,
        sandbox,
        timeoutSec: Math.min(1800, Math.max(15, Number(timeoutSec) || 300)),
        async: runAsync,
      });
      setSelectedTaskId(res.taskId);
      setPrompt('');
      notify(
        runAsync
          ? `任务 ${res.taskId} 已派发给 Antigravity 后台执行`
          : `任务 ${res.taskId} 已完成 (${res.status})`,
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

  const handleUpdateAgy = async () => {
    setUpdatingAgy(true);
    try {
      const res = await callTool<{
        ok: boolean;
        versionBefore: string | null;
        versionAfter: string | null;
        updated: boolean;
        stdout: string;
        stderr?: string;
      }>('antigravity_update', {});
      if (res.ok) {
        notify(
          res.updated
            ? `Antigravity CLI 已更新：v${res.versionBefore} → v${res.versionAfter}`
            : `Antigravity CLI 已是最新版本 (v${res.versionAfter || res.versionBefore || '-'})`,
          'ok',
        );
      } else {
        notify(res.stderr || res.stdout || 'Antigravity CLI 更新失败', 'err');
      }
      await loadData();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setUpdatingAgy(false);
    }
  };

  const handleCopyOutput = async () => {
    const text = selectedDetail?.stdout || selectedDetail?.stderr || '';
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopiedOutput(true);
    notify('已复制执行输出', 'ok');
    setTimeout(() => setCopiedOutput(false), 1500);
  };

  return (
    <div className="space-y-4">
      {/* Hero Status Header */}
      <Card className="p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
            <Bot className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Antigravity 模型协同工作台
              </h2>
              {status ? (
                <Badge tone={status.installed ? 'ok' : 'err'}>
                  {status.installed ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      <span>agy v{status.version} 已就绪</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-3 w-3" />
                      <span>未检测到 agy CLI</span>
                    </>
                  )}
                </Badge>
              ) : (
                <Badge tone="neutral">探测中...</Badge>
              )}
              {status && status.runningTasks > 0 && (
                <Badge tone="info">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>{status.runningTasks} 个任务执行中</span>
                </Badge>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
              {status?.binaryPath
                ? `CLI: ${status.binaryPath} · 网页端 Gemini 可调用 antigravity_run_task 直接指挥本机模型修改代码`
                : status?.probeError ||
                  '请先安装 Antigravity CLI (agy)，或前往「软件配置」指定路径'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            loading={updatingAgy}
            disabled={!status?.installed}
            onClick={() => void handleUpdateAgy()}
            icon={<ArrowUpCircle className="h-3.5 w-3.5 text-indigo-500" />}
          >
            更新 agy CLI
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onJumpView('config')}
            icon={<Settings2 className="h-3.5 w-3.5" />}
          >
            联动配置
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void loadData()}
            icon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            刷新
          </Button>
        </div>
      </Card>

      {/* Main Split Workspace */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Task History List */}
        <Card className="p-3.5 lg:col-span-4 flex flex-col gap-3 h-[680px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              协同任务列表 ({filteredTasks.length})
            </span>
            <Select
              size="sm"
              value={statusFilter}
              onChange={(val) => setStatusFilter(val as typeof statusFilter)}
              className="w-28"
              options={[
                { value: 'all', label: '全部状态' },
                { value: 'running', label: '执行中' },
                { value: 'completed', label: '已完成' },
                { value: 'failed', label: '异常/中止' },
              ]}
            />
          </div>

          <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
            {filteredTasks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 px-4 py-10 text-center text-xs text-slate-400 space-y-1.5">
                <Sparkles className="mx-auto h-5 w-5 text-slate-300 dark:text-slate-600" />
                <div>暂无匹配的协同任务</div>
                <div className="text-[11px]">在右侧输入指令，或直接让网页端 Gemini 下达任务</div>
              </div>
            ) : (
              filteredTasks.map((t) => {
                const meta = STATUS_META[t.status] || STATUS_META.completed;
                const active = selectedTaskId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTaskId(t.id)}
                    className={`w-full rounded-xl border p-3 text-left text-xs transition cursor-pointer ${
                      active
                        ? 'border-indigo-500 bg-indigo-500/8 shadow-xs'
                        : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/70 dark:hover:bg-slate-800/50'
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
                    <p className="mt-1.5 text-xs text-slate-700 dark:text-slate-200 line-clamp-2 leading-relaxed">
                      {t.promptPreview}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                      <span className="truncate">{t.workspace}</span>
                      <span className="inline-flex items-center gap-1 shrink-0 tabular-nums">
                        <Clock className="h-3 w-3" />
                        {(t.durationMs / 1000).toFixed(1)}s
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </Card>

        {/* Right: Interactive Output + Command Composer */}
        <div className="lg:col-span-8 flex flex-col gap-4 h-[680px]">
          {/* Output Viewer */}
          <Card className="p-4 flex-1 min-h-0 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <TerminalSquare className="h-4 w-4 text-indigo-500 shrink-0" />
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {selectedDetail ? `任务执行详情 · ${selectedDetail.id}` : '模型执行输出面板'}
                  </h3>
                  {selectedDetail && (
                    <Badge tone={STATUS_META[selectedDetail.status]?.tone || 'neutral'}>
                      {STATUS_META[selectedDetail.status]?.label || selectedDetail.status}
                    </Badge>
                  )}
                </div>
                {selectedDetail && (
                  <p className="mt-0.5 text-[11px] font-mono text-slate-400 truncate">
                    工作区：{selectedDetail.workspace} · 耗时{' '}
                    {(selectedDetail.durationMs / 1000).toFixed(1)}s
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {selectedDetail && (selectedDetail.stdout || selectedDetail.stderr) && (
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => void handleCopyOutput()}
                    icon={
                      copiedOutput ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )
                    }
                  >
                    {copiedOutput ? '已复制' : '复制输出'}
                  </Button>
                )}
                {selectedDetail?.status === 'running' && (
                  <Button
                    variant="danger"
                    size="xs"
                    onClick={() => void handleCancel(selectedDetail.id)}
                    icon={<Square className="h-3 w-3" />}
                  >
                    中止执行
                  </Button>
                )}
              </div>
            </div>

            {selectedDetail && (
              <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/6 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words max-h-24 overflow-y-auto">
                <span className="font-semibold text-indigo-600 dark:text-indigo-400 mr-1.5">
                  指令:
                </span>
                {selectedDetail.prompt}
              </div>
            )}

            {selectedDetail?.error && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 font-mono">
                {selectedDetail.error}
              </div>
            )}

            <pre className="flex-1 min-h-0 overflow-auto rounded-xl bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap break-words">
              {selectedDetail
                ? selectedDetail.stdout ||
                  selectedDetail.stderr ||
                  (selectedDetail.status === 'running'
                    ? 'Antigravity 模型正在分析代码并执行任务，输出将自动刷新...'
                    : '(任务已完成，无标准输出)')
                : '选择左侧任务查看完整执行输出，或在下方直接向 Antigravity 发送编码指令。\n\n网页端 Gemini 协同示例：\n「调用 antigravity_run_task，在当前仓库帮我排查并修复 xxx 问题，async 设为 true」'}
            </pre>
          </Card>

          {/* Command Composer */}
          <Card className="p-4 space-y-3 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {PROMPT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => setPrompt(tpl.prompt)}
                    className="rounded-lg border border-slate-200/90 dark:border-slate-700/90 bg-slate-50/80 dark:bg-slate-800/70 px-2.5 py-1 text-[11px] text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition cursor-pointer"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-indigo-500 cursor-pointer"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>{showAdvanced ? '收起高级参数' : '高级参数'}</span>
              </button>
            </div>

            <form onSubmit={(e) => void handleDispatch(e)} className="space-y-2.5 text-xs">
              <div className="grid gap-2 sm:grid-cols-12 items-center">
                <input
                  type="text"
                  value={workspace}
                  onChange={(e) => setWorkspace(e.target.value)}
                  placeholder="目标项目工作目录（如 ~/projects/my-app）"
                  className={`${inputCls} sm:col-span-8 font-mono`}
                />
                <div className="sm:col-span-4">
                  <Select
                    value={sessionMode}
                    onChange={(val) => setSessionMode(val as typeof sessionMode)}
                    className="w-full"
                    options={[
                      { value: 'new', label: '新建独立会话' },
                      { value: 'continue', label: '延续最近会话 (-c)' },
                      { value: 'resume', label: '恢复指定会话 ID' },
                    ]}
                  />
                </div>
              </div>

              {sessionMode === 'resume' && (
                <input
                  type="text"
                  value={conversationId}
                  onChange={(e) => setConversationId(e.target.value)}
                  placeholder="输入要恢复的 Antigravity 会话 ID（--conversation）"
                  className={`${inputCls} font-mono`}
                />
              )}

              {showAdvanced && (
                <div className="grid gap-2.5 sm:grid-cols-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-3">
                  <label className="sm:col-span-2 space-y-1">
                    <span className="text-[11px] text-slate-500">
                      附加目录 (--add-dir，逗号分隔)
                    </span>
                    <input
                      type="text"
                      value={addDirsText}
                      onChange={(e) => setAddDirsText(e.target.value)}
                      placeholder="可选，多个目录用英文逗号分隔"
                      className={`${inputCls} font-mono`}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-500">超时 (秒)</span>
                    <input
                      type="number"
                      min={15}
                      max={1800}
                      value={timeoutSec}
                      onChange={(e) => setTimeoutSec(e.target.value)}
                      className={`${inputCls} font-mono`}
                    />
                  </label>
                </div>
              )}

              <div className="flex gap-2 items-end">
                <textarea
                  rows={2}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void handleDispatch();
                    }
                  }}
                  placeholder="输入要交给 Antigravity 模型执行的代码修改或调试指令（Cmd/Ctrl + Enter 快速发送）..."
                  className={`${inputCls} min-w-0 flex-1 resize-none`}
                />
                <Button
                  variant="primary"
                  type="submit"
                  loading={dispatching}
                  disabled={!status?.installed}
                  icon={dispatching ? undefined : <Send className="h-3.5 w-3.5" />}
                >
                  派发执行
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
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
                    checked={sandbox}
                    onChange={(e) => setSandbox(e.target.checked)}
                  />
                  <span>终端沙箱模式</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={runAsync}
                    onChange={(e) => setRunAsync(e.target.checked)}
                  />
                  <span>后台异步执行（推荐长任务开启）</span>
                </label>
                <span className="ml-auto hidden sm:inline-flex items-center gap-1 text-slate-400">
                  <Play className="h-3 w-3" />
                  <span>Cmd/Ctrl + Enter 发送</span>
                </span>
              </div>
            </form>
          </Card>
        </div>
      </div>
    </div>
  );
}
