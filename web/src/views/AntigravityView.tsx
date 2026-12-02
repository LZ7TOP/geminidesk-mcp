import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpCircle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  FolderPlus,
  Gauge,
  Link2,
  Link2Off,
  Loader2,
  MessageSquare,
  Minimize2,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
  TerminalSquare,
  XCircle,
  Zap,
} from 'lucide-react';
import { apiFetch, callTool } from '../lib/api';
import type { SanitizedConfig, ViewKey } from '../types';
import {
  Badge,
  Button,
  Card,
  inputCls,
  ModalDialog,
  SegmentedTabs,
  Select,
} from '../components/ui';

interface ModelPreset {
  id: string;
  label: string;
  provider: string;
  contextWindow: number;
  tag: string;
}

interface QuotaMetrics {
  limits: {
    dailyTokenLimit: number;
    monthlyTokenLimit: number;
    dailyTaskLimit: number;
  };
  today: {
    date: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    remainingTokens: number;
    tokenUsedPercent: number;
    tasks: number;
    successTasks: number;
    remainingTasks: number;
    taskUsedPercent: number;
  };
  month: {
    month: string;
    totalTokens: number;
    tasks: number;
    remainingTokens: number;
    tokenUsedPercent: number;
  };
  lifetime: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    tasks: number;
  };
  speed: {
    currentTokPerSec: number;
    avgTokPerSec: number;
    peakTokPerSec: number;
    avgTtftMs: number;
    recentSeries: Array<{
      taskId: string;
      tokPerSec: number;
      totalTokens: number;
      outputTokens: number;
      status: string;
    }>;
  };
}

interface AntigravityStatusRes {
  enabled: boolean;
  installed: boolean;
  binaryPath: string | null;
  version: string | null;
  appInstalled: boolean;
  activeModel: string;
  activeModelMeta: ModelPreset;
  availableModels: ModelPreset[];
  defaultWorkspace: string;
  defaultTimeoutSec: number;
  autoApprovePermissions: boolean;
  sandbox: boolean;
  runningTasks: number;
  probeError: string | null;
  metrics: QuotaMetrics;
}

interface AntigravityTaskSummary {
  id: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'timeout';
  workspace: string;
  model: string;
  conversationId: string | null;
  promptPreview: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number;
  exitCode: number | null;
  outputLength: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  ttftMs: number | null;
  tokensPerSec: number;
  error: string | null;
}

interface AntigravityTaskDetail extends AntigravityTaskSummary {
  prompt: string;
  addDirs: string[];
  continueLatest: boolean;
  autoApprove: boolean;
  sandbox: boolean;
  stdout: string;
  stderr: string;
}

interface ConversationInfo {
  id: string;
  title: string;
  preview: string;
  stepCount: number;
  status: string;
  workspace: string;
  lastModifiedTime: string;
  parentConversationId: string | null;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedTotalTokens: number;
  contextWindow: number;
  occupancyPercent: number;
}

interface CompressResult {
  ok: boolean;
  conversationId: string;
  title: string;
  workspace: string;
  durationMs: number;
  beforeTokens: number;
  afterTokens: number;
  savedTokens: number;
  savedPercent: number;
  summary: string;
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

function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}k`;
  return String(Math.round(n));
}

function barColor(percent: number): string {
  if (percent >= 85) return 'bg-rose-500';
  if (percent >= 65) return 'bg-amber-500';
  return 'bg-emerald-500';
}

export function AntigravityView({
  config,
  onConfigUpdated,
  onJumpView,
  notify,
}: {
  config: SanitizedConfig | null;
  onConfigUpdated: (next: SanitizedConfig) => void;
  onJumpView: (view: ViewKey) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}) {
  const [status, setStatus] = useState<AntigravityStatusRes | null>(null);
  const [tasks, setTasks] = useState<AntigravityTaskSummary[]>([]);
  const [conversations, setConversations] = useState<ConversationInfo[]>([]);
  const [leftTab, setLeftTab] = useState<'conversations' | 'tasks'>('conversations');
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'completed' | 'failed'>(
    'all',
  );
  const [searchText, setSearchText] = useState('');

  // Linked conversation & selected task
  const [linkedConv, setLinkedConv] = useState<ConversationInfo | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<AntigravityTaskDetail | null>(null);

  // Composer state
  const [workspace, setWorkspace] = useState(
    config?.antigravity?.defaultWorkspace || config?.terminal?.defaultCwd || '',
  );
  const [addDirsText, setAddDirsText] = useState('');
  const [prompt, setPrompt] = useState('');
  const [continueLatest, setContinueLatest] = useState(false);
  const [autoApprove, setAutoApprove] = useState(
    config?.antigravity?.autoApprovePermissions !== false,
  );
  const [sandbox, setSandbox] = useState(Boolean(config?.antigravity?.sandbox));
  const [timeoutSec, setTimeoutSec] = useState(
    String(config?.antigravity?.defaultTimeoutSec ?? 300),
  );
  const [runAsync, setRunAsync] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Busy flags & modals
  const [dispatching, setDispatching] = useState(false);
  const [switchingModel, setSwitchingModel] = useState(false);
  const [updatingAgy, setUpdatingAgy] = useState(false);
  const [compressingId, setCompressingId] = useState<string | null>(null);
  const [compressResult, setCompressResult] = useState<CompressResult | null>(null);
  const [copiedOutput, setCopiedOutput] = useState(false);

  // Quota modal state
  const [quotaModalOpen, setQuotaModalOpen] = useState(false);
  const [dailyTokenLimitInput, setDailyTokenLimitInput] = useState('500000');
  const [monthlyTokenLimitInput, setMonthlyTokenLimitInput] = useState('10000000');
  const [dailyTaskLimitInput, setDailyTaskLimitInput] = useState('100');
  const [savingQuota, setSavingQuota] = useState(false);

  useEffect(() => {
    if (!config) return;
    setWorkspace(
      (prev) => prev || config.antigravity?.defaultWorkspace || config.terminal.defaultCwd || '',
    );
    if (config.antigravity) {
      setAutoApprove(config.antigravity.autoApprovePermissions);
      setSandbox(config.antigravity.sandbox);
      setTimeoutSec(String(config.antigravity.defaultTimeoutSec));
      if (config.antigravity.dailyTokenLimit) {
        setDailyTokenLimitInput(String(config.antigravity.dailyTokenLimit));
      }
      if (config.antigravity.monthlyTokenLimit) {
        setMonthlyTokenLimitInput(String(config.antigravity.monthlyTokenLimit));
      }
      if (config.antigravity.dailyTaskLimit) {
        setDailyTaskLimitInput(String(config.antigravity.dailyTaskLimit));
      }
    }
  }, [config]);

  const loadData = useCallback(async () => {
    try {
      const [st, list, convs] = await Promise.all([
        callTool<AntigravityStatusRes>('antigravity_status', {}),
        callTool<{ tasks: AntigravityTaskSummary[] }>('antigravity_list_tasks', { limit: 40 }),
        callTool<{ conversations: ConversationInfo[] }>('antigravity_list_conversations', {
          limit: 30,
        }).catch(() => ({ conversations: [] })),
      ]);
      setStatus(st);
      setTasks(list.tasks || []);
      setConversations(convs.conversations || []);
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
    }, 2000);
    return () => clearInterval(timer);
  }, [tasks, selectedDetail?.status, selectedTaskId, loadData, loadDetail]);

  const filteredConversations = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.workspace.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q),
    );
  }, [conversations, searchText]);

  const filteredTasks = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter === 'running' && t.status !== 'running') return false;
      if (statusFilter === 'completed' && t.status !== 'completed') return false;
      if (
        statusFilter === 'failed' &&
        t.status !== 'failed' &&
        t.status !== 'timeout' &&
        t.status !== 'cancelled'
      ) {
        return false;
      }
      if (
        q &&
        !t.promptPreview.toLowerCase().includes(q) &&
        !t.workspace.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tasks, statusFilter, searchText]);

  const handleSwitchModel = async (modelId: string) => {
    setSwitchingModel(true);
    try {
      const res = await callTool<{ ok: boolean; activeModel: string; modelMeta: ModelPreset }>(
        'antigravity_switch_model',
        { model: modelId, saveToFile: true },
      );
      if (res.ok) {
        notify(`已切换协同模型：${res.modelMeta.label}`, 'ok');
        const cfgRes = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config').catch(
          () => null,
        );
        if (cfgRes?.config) onConfigUpdated(cfgRes.config);
        await loadData();
      }
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setSwitchingModel(false);
    }
  };

  const handleLinkConversation = (conv: ConversationInfo) => {
    setLinkedConv(conv);
    setContinueLatest(false);
    if (conv.workspace) {
      setWorkspace(conv.workspace);
    }
    notify(`已链接对话「${conv.title.slice(0, 24)}」，后续指令将在该会话上下文中执行`, 'ok');
  };

  const handleCompressConversation = async (conv: ConversationInfo) => {
    setCompressingId(conv.id);
    try {
      const res = await callTool<CompressResult>('antigravity_compress_conversation', {
        conversationId: conv.id,
        workspace: conv.workspace || workspace || undefined,
      });
      setCompressResult(res);
      notify(`对话压缩完成，释放约 ${res.savedPercent}% 上下文占用`, 'ok');
      await loadData();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setCompressingId(null);
    }
  };

  const handleDispatch = async (e?: React.FormEvent, overridePrompt?: string) => {
    e?.preventDefault();
    const effectivePrompt = (overridePrompt ?? prompt).trim();
    if (!effectivePrompt) {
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
        prompt: effectivePrompt,
        workspace: workspace.trim() || undefined,
        addDirs: addDirs.length > 0 ? addDirs : undefined,
        continueLatest: linkedConv ? false : continueLatest,
        conversationId: linkedConv ? linkedConv.id : undefined,
        autoApprove,
        sandbox,
        timeoutSec: Math.min(1800, Math.max(15, Number(timeoutSec) || 300)),
        async: runAsync,
      });
      setSelectedTaskId(res.taskId);
      setLeftTab('tasks');
      if (!overridePrompt) setPrompt('');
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

  const handleSaveQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingQuota(true);
    try {
      const res = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config', {
        method: 'PUT',
        body: JSON.stringify({
          antigravity: {
            dailyTokenLimit: Math.max(1000, Number(dailyTokenLimitInput) || 500_000),
            monthlyTokenLimit: Math.max(10_000, Number(monthlyTokenLimitInput) || 10_000_000),
            dailyTaskLimit: Math.max(1, Number(dailyTaskLimitInput) || 100),
          },
        }),
      });
      await apiFetch('/api/config/save', { method: 'POST', body: '{}' });
      onConfigUpdated(res.config);
      setQuotaModalOpen(false);
      notify('配额上限已保存并生效', 'ok');
      await loadData();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setSavingQuota(false);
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

  const metrics = status?.metrics;
  const maxSeriesSpeed = useMemo(() => {
    const arr = metrics?.speed.recentSeries || [];
    return Math.max(1, ...arr.map((s) => s.tokPerSec));
  }, [metrics]);

  const inputRatio = useMemo(() => {
    if (!metrics || metrics.today.totalTokens <= 0) return 50;
    return Math.round((metrics.today.inputTokens / metrics.today.totalTokens) * 100);
  }, [metrics]);

  return (
    <div className="space-y-4">
      {/* Top Bar: Status + Model Quick Switch + Actions */}
      <Card className="p-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
            <Bot className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Antigravity 模型协同与余量中心
              </h2>
              {status ? (
                <Badge tone={status.installed ? 'ok' : 'err'}>
                  {status.installed ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      <span>agy v{status.version}</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-3 w-3" />
                      <span>未检测到 agy</span>
                    </>
                  )}
                </Badge>
              ) : (
                <Badge tone="neutral">探测中...</Badge>
              )}
              {status?.activeModelMeta && (
                <Badge tone="info">窗口 {formatTokens(status.activeModelMeta.contextWindow)}</Badge>
              )}
              {status && status.runningTasks > 0 && (
                <Badge tone="warn">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>{status.runningTasks} 运行中</span>
                </Badge>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
              {status?.binaryPath
                ? `CLI: ${status.binaryPath} · 支持多对话链接、上下文压缩、Token 速度监控与网页端 Gemini 远程调度`
                : status?.probeError || '请安装 Antigravity CLI (agy) 或在软件配置中指定路径'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="w-60">
            <Select
              value={
                status?.activeModel || config?.antigravity?.activeModel || 'gemini-3.1-pro-high'
              }
              onChange={(val) => void handleSwitchModel(val)}
              disabled={switchingModel}
              ariaLabel="快速切换模型"
              className="w-full"
              menuClassName="w-72"
              options={(status?.availableModels || []).map((m) => ({
                value: m.id,
                label: m.label,
                badge: m.tag,
                description: `${m.provider} · 上下文 ${formatTokens(m.contextWindow)}`,
              }))}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setQuotaModalOpen(true)}
            icon={<SlidersHorizontal className="h-3.5 w-3.5 text-indigo-500" />}
          >
            配额设置
          </Button>
          <Button
            variant="secondary"
            size="sm"
            loading={updatingAgy}
            disabled={!status?.installed}
            onClick={() => void handleUpdateAgy()}
            icon={<ArrowUpCircle className="h-3.5 w-3.5 text-emerald-500" />}
          >
            更新 agy
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onJumpView('config')}
            icon={<Settings2 className="h-3.5 w-3.5" />}
          >
            配置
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

      {/* Row 1: 4-Card Quota & Token Telemetry Dashboard */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Gauge className="h-3.5 w-3.5 text-emerald-500" />
              <span>今日 Token 余量</span>
            </span>
            <span className="font-mono tabular-nums">
              {metrics ? `${(100 - metrics.today.tokenUsedPercent).toFixed(1)}%` : '--'}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {metrics ? formatTokens(metrics.today.remainingTokens) : '--'}
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              / {metrics ? formatTokens(metrics.limits.dailyTokenLimit) : '--'}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full rounded-full transition-all ${barColor(metrics?.today.tokenUsedPercent ?? 0)}`}
              style={{ width: `${metrics?.today.tokenUsedPercent ?? 0}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>本月剩余 {metrics ? formatTokens(metrics.month.remainingTokens) : '--'}</span>
            <span className="font-mono">
              已用 {metrics ? `${metrics.month.tokenUsedPercent}%` : '--'}
            </span>
          </div>
        </Card>

        <Card className="p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Cpu className="h-3.5 w-3.5 text-indigo-500" />
              <span>Token 用量分布</span>
            </span>
            <span className="font-mono text-[11px]">
              累计 {metrics ? formatTokens(metrics.lifetime.totalTokens) : '--'}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {metrics ? formatTokens(metrics.today.totalTokens) : '0'}
            </span>
            <span className="text-[11px] text-slate-400">今日总消耗</span>
          </div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full bg-sky-500 transition-all"
              style={{ width: `${inputRatio}%` }}
              title={`输入 Token (${inputRatio}%)`}
            />
            <div
              className="h-full bg-violet-500 transition-all"
              style={{ width: `${100 - inputRatio}%` }}
              title={`输出 Token (${100 - inputRatio}%)`}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-sky-500" />入{' '}
              {metrics ? formatTokens(metrics.today.inputTokens) : '0'}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-violet-500" />出{' '}
              {metrics ? formatTokens(metrics.today.outputTokens) : '0'}
            </span>
          </div>
        </Card>

        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Zap className="h-3.5 w-3.5 text-amber-500" />
              <span>Token 输出速度</span>
            </span>
            <span className="font-mono text-[11px]">
              TTFT{' '}
              {metrics?.speed.avgTtftMs ? `${(metrics.speed.avgTtftMs / 1000).toFixed(2)}s` : '--'}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {metrics ? metrics.speed.currentTokPerSec.toFixed(1) : '0.0'}
              <span className="ml-1 text-xs font-normal text-slate-400">tok/s</span>
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              均 {metrics?.speed.avgTokPerSec ?? 0} · 峰 {metrics?.speed.peakTokPerSec ?? 0}
            </span>
          </div>
          <div className="flex h-7 items-end gap-1 pt-1" title="近期任务 Token 输出速度趋势">
            {(metrics?.speed.recentSeries.length
              ? metrics.speed.recentSeries
              : Array(8).fill(null)
            ).map((pt, idx) => {
              const h = pt ? Math.max(14, Math.round((pt.tokPerSec / maxSeriesSpeed) * 100)) : 12;
              return (
                <div
                  key={pt ? pt.taskId : `empty-${idx}`}
                  className={`flex-1 rounded-t-sm transition-all ${
                    pt
                      ? pt.status === 'running'
                        ? 'bg-indigo-500 animate-pulse'
                        : 'bg-amber-400/85 dark:bg-amber-400/75'
                      : 'bg-slate-200/70 dark:bg-slate-800'
                  }`}
                  style={{ height: `${h}%` }}
                  title={
                    pt ? `${pt.taskId}: ${pt.tokPerSec} tok/s (${pt.outputTokens} tok)` : '暂无数据'
                  }
                />
              );
            })}
          </div>
        </Card>

        <Card className="p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Activity className="h-3.5 w-3.5 text-sky-500" />
              <span>今日任务配额</span>
            </span>
            <span className="font-mono text-[11px]">多对话 {conversations.length}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {metrics ? metrics.today.remainingTasks : '--'}
              <span className="ml-1 text-xs font-normal text-slate-400">次剩余</span>
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              已用 {metrics?.today.tasks ?? 0} / {metrics?.limits.dailyTaskLimit ?? 100}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full rounded-full transition-all ${barColor(metrics?.today.taskUsedPercent ?? 0)}`}
              style={{ width: `${metrics?.today.taskUsedPercent ?? 0}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>今日成功 {metrics?.today.successTasks ?? 0} 次</span>
            <span className="font-mono">总计 {metrics?.lifetime.tasks ?? 0} 次</span>
          </div>
        </Card>
      </div>

      {/* Row 2: Main Split Workspace */}
      <div className="grid gap-4 lg:grid-cols-12 items-start">
        <Card className="p-3.5 lg:col-span-4 flex flex-col gap-3 lg:h-[660px]">
          <div className="flex items-center justify-between gap-2">
            <SegmentedTabs
              value={leftTab}
              onChange={setLeftTab}
              items={[
                { value: 'conversations', label: '多对话链接', badge: conversations.length },
                { value: 'tasks', label: '任务记录', badge: tasks.length },
              ]}
            />
          </div>

          <div className="flex items-center gap-2">
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={
                leftTab === 'conversations' ? '搜索对话标题、目录或 ID...' : '搜索任务指令...'
              }
              className={`${inputCls} min-w-0 flex-1`}
            />
            {leftTab === 'tasks' && (
              <Select
                size="sm"
                value={statusFilter}
                onChange={(val) => setStatusFilter(val as typeof statusFilter)}
                className="w-24 shrink-0"
                options={[
                  { value: 'all', label: '全部' },
                  { value: 'running', label: '执行中' },
                  { value: 'completed', label: '已完成' },
                  { value: 'failed', label: '异常' },
                ]}
              />
            )}
          </div>

          <div className="flex-1 overflow-y-auto space-y-2 pr-0.5 max-h-[540px] lg:max-h-none">
            {leftTab === 'conversations' ? (
              filteredConversations.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 px-4 py-10 text-center text-xs text-slate-400 space-y-1.5">
                  <MessageSquare className="mx-auto h-5 w-5 text-slate-300 dark:text-slate-600" />
                  <div>未检测到本地 Antigravity 历史对话</div>
                </div>
              ) : (
                filteredConversations.map((conv) => {
                  const isLinked = linkedConv?.id === conv.id;
                  const isCompressing = compressingId === conv.id;
                  return (
                    <div
                      key={conv.id}
                      className={`rounded-xl border p-3 text-xs space-y-2 transition ${
                        isLinked
                          ? 'border-indigo-500 bg-indigo-500/8 shadow-xs'
                          : 'border-slate-200/85 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div
                            className="font-semibold text-slate-900 dark:text-white truncate"
                            title={conv.title}
                          >
                            {conv.title}
                          </div>
                          <div
                            className="mt-0.5 font-mono text-[10px] text-slate-400 truncate"
                            title={conv.workspace}
                          >
                            {conv.workspace || conv.id}
                          </div>
                        </div>
                        <Badge tone={conv.occupancyPercent >= 70 ? 'warn' : 'neutral'}>
                          {conv.stepCount} 步
                        </Badge>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          <span>
                            占用 {conv.occupancyPercent}% ({formatTokens(conv.estimatedTotalTokens)}{' '}
                            tok)
                          </span>
                          <span>
                            入 {formatTokens(conv.estimatedInputTokens)} / 出{' '}
                            {formatTokens(conv.estimatedOutputTokens)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                          <div
                            className={`h-full rounded-full ${barColor(conv.occupancyPercent)}`}
                            style={{ width: `${Math.max(2, conv.occupancyPercent)}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1.5 pt-0.5">
                        <span className="font-mono text-[10px] text-slate-400">
                          {conv.id.slice(0, 8)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="ghost"
                            size="xs"
                            loading={isCompressing}
                            disabled={compressingId !== null}
                            onClick={() => void handleCompressConversation(conv)}
                            icon={<Minimize2 className="h-3 w-3 text-amber-500" />}
                          >
                            压缩
                          </Button>
                          {isLinked ? (
                            <Button
                              variant="soft"
                              size="xs"
                              onClick={() => setLinkedConv(null)}
                              icon={<Link2Off className="h-3 w-3" />}
                            >
                              断开
                            </Button>
                          ) : (
                            <Button
                              variant="secondary"
                              size="xs"
                              onClick={() => handleLinkConversation(conv)}
                              icon={<Link2 className="h-3 w-3 text-indigo-500" />}
                            >
                              链接续聊
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )
            ) : filteredTasks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 px-4 py-10 text-center text-xs text-slate-400 space-y-1.5">
                <Sparkles className="mx-auto h-5 w-5 text-slate-300 dark:text-slate-600" />
                <div>暂无协同任务记录</div>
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
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                      <span>
                        {formatTokens(t.totalTokens)} tok · {t.tokensPerSec} tok/s
                      </span>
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

        <div className="lg:col-span-8 flex flex-col gap-4 lg:h-[660px]">
          {linkedConv && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-500/35 bg-indigo-500/8 px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Link2 className="h-4 w-4 text-indigo-500 shrink-0" />
                <span className="font-semibold text-indigo-700 dark:text-indigo-300 truncate">
                  已链接对话：{linkedConv.title}
                </span>
                <Badge tone={linkedConv.occupancyPercent >= 70 ? 'warn' : 'info'}>
                  占用 {linkedConv.occupancyPercent}% ·{' '}
                  {formatTokens(linkedConv.estimatedTotalTokens)} tok
                </Badge>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  variant="secondary"
                  size="xs"
                  loading={compressingId === linkedConv.id}
                  onClick={() => void handleCompressConversation(linkedConv)}
                  icon={<Minimize2 className="h-3 w-3 text-amber-500" />}
                >
                  压缩此对话
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setLinkedConv(null)}
                  icon={<Link2Off className="h-3 w-3" />}
                >
                  断开
                </Button>
              </div>
            </div>
          )}

          <Card className="p-4 flex-1 min-h-[280px] flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <TerminalSquare className="h-4 w-4 text-indigo-500 shrink-0" />
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {selectedDetail ? `执行输出 · ${selectedDetail.id}` : '模型实时输出面板'}
                  </h3>
                  {selectedDetail && (
                    <>
                      <Badge tone={STATUS_META[selectedDetail.status]?.tone || 'neutral'}>
                        {STATUS_META[selectedDetail.status]?.label || selectedDetail.status}
                      </Badge>
                      <Badge tone="neutral">{formatTokens(selectedDetail.totalTokens)} tok</Badge>
                      <Badge tone="info">{selectedDetail.tokensPerSec} tok/s</Badge>
                      {selectedDetail.ttftMs !== null && (
                        <Badge tone="neutral">
                          首字 {(selectedDetail.ttftMs / 1000).toFixed(2)}s
                        </Badge>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {selectedDetail && selectedDetail.status !== 'running' && (
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => void handleDispatch(undefined, selectedDetail.prompt)}
                    icon={<RotateCcw className="h-3 w-3" />}
                  >
                    重试
                  </Button>
                )}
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
                    {copiedOutput ? '已复制' : '复制'}
                  </Button>
                )}
                {selectedDetail?.status === 'running' && (
                  <Button
                    variant="danger"
                    size="xs"
                    onClick={() => void handleCancel(selectedDetail.id)}
                    icon={<Square className="h-3 w-3" />}
                  >
                    中止
                  </Button>
                )}
              </div>
            </div>

            {selectedDetail && (
              <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/6 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words max-h-20 overflow-y-auto">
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
                    ? 'Antigravity 模型正在分析代码并执行任务，输出与 Token 速度将实时刷新...'
                    : '(任务已完成，无标准输出)')
                : '在左侧「多对话链接」中选择任意历史对话即可续聊或一键压缩上下文，或在下方直接发送新的编码任务。'}
            </pre>
          </Card>

          <Card className="p-4 space-y-2.5 shrink-0">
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
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={workspace}
                  onChange={(e) => setWorkspace(e.target.value)}
                  placeholder="目标项目工作目录（如 ~/projects/my-app）"
                  className={`${inputCls} min-w-0 flex-1 font-mono`}
                />
                {!linkedConv && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={continueLatest}
                      onChange={(e) => setContinueLatest(e.target.checked)}
                    />
                    <span>延续最近会话</span>
                  </label>
                )}
              </div>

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
                  placeholder={
                    linkedConv
                      ? `在「${linkedConv.title.slice(0, 20)}」上下文中继续发送指令（Cmd/Ctrl + Enter 发送）...`
                      : '输入要交给 Antigravity 模型执行的代码修改或调试指令（Cmd/Ctrl + Enter 发送）...'
                  }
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
                  <span>自动批准权限</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sandbox}
                    onChange={(e) => setSandbox(e.target.checked)}
                  />
                  <span>终端沙箱</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={runAsync}
                    onChange={(e) => setRunAsync(e.target.checked)}
                  />
                  <span>后台异步执行</span>
                </label>
                <span className="ml-auto hidden sm:inline-flex items-center gap-1 text-slate-400">
                  <Play className="h-3 w-3" />
                  <span>Cmd/Ctrl + Enter</span>
                </span>
              </div>
            </form>
          </Card>
        </div>
      </div>

      {/* Modal 1: Quota Limit Settings */}
      <ModalDialog
        open={quotaModalOpen}
        onClose={() => setQuotaModalOpen(false)}
        title="配置余量看板配额上限"
        subtitle="用于计算今日 / 本月 Token 余量与任务余量预警"
        widthClass="w-[min(92vw,480px)]"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setQuotaModalOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={savingQuota}
              type="submit"
              form="quota-form"
            >
              保存配额
            </Button>
          </>
        }
      >
        <form
          id="quota-form"
          onSubmit={(e) => void handleSaveQuota(e)}
          className="space-y-3 text-xs"
        >
          <label className="block space-y-1">
            <span>每日 Token 配额上限</span>
            <input
              type="number"
              min={1000}
              value={dailyTokenLimitInput}
              onChange={(e) => setDailyTokenLimitInput(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="block space-y-1">
            <span>每月 Token 配额上限</span>
            <input
              type="number"
              min={10000}
              value={monthlyTokenLimitInput}
              onChange={(e) => setMonthlyTokenLimitInput(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="block space-y-1">
            <span>每日任务次数上限</span>
            <input
              type="number"
              min={1}
              value={dailyTaskLimitInput}
              onChange={(e) => setDailyTaskLimitInput(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </label>
        </form>
      </ModalDialog>

      {/* Modal 2: Conversation Compression Result */}
      <ModalDialog
        open={Boolean(compressResult)}
        onClose={() => setCompressResult(null)}
        title="对话上下文压缩完成"
        subtitle={compressResult?.title || ''}
        widthClass="w-[min(94vw,760px)]"
        footer={
          compressResult && (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <Badge tone="ok">
                已释放 {formatTokens(compressResult.savedTokens)} tok ({compressResult.savedPercent}
                %)
              </Badge>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    await navigator.clipboard.writeText(compressResult.summary);
                    notify('已复制压缩摘要', 'ok');
                  }}
                  icon={<Copy className="h-3.5 w-3.5" />}
                >
                  复制摘要
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setLinkedConv(null);
                    setContinueLatest(false);
                    if (compressResult.workspace) setWorkspace(compressResult.workspace);
                    setPrompt(
                      `以下是上一轮压缩后的上下文交接摘要，请在此基础上继续后续工作：\n\n${compressResult.summary}\n\n下一步指令：`,
                    );
                    setCompressResult(null);
                    notify('已将压缩摘要填入指令台，可开启全新的精简会话', 'ok');
                  }}
                  icon={<Sparkles className="h-3.5 w-3.5" />}
                >
                  带摘要开启新会话
                </Button>
              </div>
            </div>
          )
        }
      >
        {compressResult && (
          <div className="space-y-3 text-xs">
            <div className="grid gap-2.5 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5">
                <div className="text-[11px] text-slate-400">压缩前估算</div>
                <div className="mt-0.5 text-sm font-bold font-mono">
                  {formatTokens(compressResult.beforeTokens)} tok
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5">
                <div className="text-[11px] text-slate-400">压缩后摘要</div>
                <div className="mt-0.5 text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400">
                  {formatTokens(compressResult.afterTokens)} tok
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5">
                <div className="text-[11px] text-slate-400">释放上下文</div>
                <div className="mt-0.5 text-sm font-bold font-mono text-indigo-600 dark:text-indigo-400">
                  {compressResult.savedPercent}%
                </div>
              </div>
            </div>
            <pre className="rounded-xl bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap break-words">
              {compressResult.summary}
            </pre>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
