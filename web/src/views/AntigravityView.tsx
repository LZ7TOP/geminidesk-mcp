import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Coins,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Gauge,
  History,
  Link2,
  Loader2,
  MessageSquare,
  Minimize2,
  Palette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Shield,
  Sparkles,
  Square,
  Unlink,
  User,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { Select } from '../components/Select';
import { apiFetch, callTool, consumeSseStream } from '../lib/api';
import type { SanitizedConfig } from '../types';

type NavView =
  'overview' | 'files' | 'terminal' | 'antigravity' | 'ops' | 'logs' | 'config' | 'settings';

type PrismThemeKey = 'obsidian' | 'charcoal' | 'crystal' | 'alabaster';

const PRISM_THEME_STORAGE_KEY = 'geminidesk_prism_theme';

const PRISM_THEMES: Array<{
  key: PrismThemeKey;
  label: string;
  isDark: boolean;
  swatch: string;
}> = [
  { key: 'obsidian', label: 'Obsidian Dark', isDark: true, swatch: '#0E0E11' },
  { key: 'charcoal', label: 'Warm Charcoal', isDark: true, swatch: '#141413' },
  { key: 'crystal', label: 'Daylight Crystal', isDark: false, swatch: '#E8EEF6' },
  { key: 'alabaster', label: 'Warm Alabaster', isDark: false, swatch: '#EBE6DC' },
];

interface OfficialModelInfo {
  id: string;
  label: string;
  provider: string;
  family: string;
  effort: string;
  contextWindow: number;
  tag: string;
  accent: 'cobalt' | 'iris' | 'amber' | 'emerald' | 'slate';
}

interface OfficialQuotaBucket {
  id: string;
  name: string;
  description: string;
  window: string;
  remainingFraction: number;
  remainingPercent: number;
  resetTime: string;
}

interface OfficialQuotaGroup {
  name: string;
  description: string;
  buckets: OfficialQuotaBucket[];
}

interface OfficialQuotaInfo {
  source: 'official' | 'unavailable';
  fetchedAt: string;
  description: string;
  groups: OfficialQuotaGroup[];
  credits: {
    remainingCredits: number;
    upgradeUri: string | null;
  } | null;
  error?: string;
}

interface LocalTelemetry {
  today: {
    date: string;
    inputTokens: number;
    outputTokens: number;
    thinkingTokens: number;
    cacheReadTokens: number;
    totalTokens: number;
    tasks: number;
    successTasks: number;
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

interface AntigravityStatusData {
  enabled: boolean;
  installed: boolean;
  binaryPath: string;
  version: string | null;
  activeModel: string;
  activeModelMeta: OfficialModelInfo;
  availableModels: OfficialModelInfo[];
  modelsSource: 'official' | 'fallback';
  officialQuota: OfficialQuotaInfo;
  defaultWorkspace: string;
  defaultTimeoutSec: number;
  autoApprove: boolean;
  sandbox: boolean;
  runningTasks: number;
  recentTaskCount: number;
  conversationCount: number;
  quota: LocalTelemetry;
  installHint: string | null;
}

interface ConversationItem {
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

interface TaskSummary {
  id: string;
  prompt: string;
  workspace: string;
  conversationId: string | null;
  model: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'timeout';
  startedAt: string;
  finishedAt: string | null;
  durationMs: number;
  exitCode: number | null;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens?: number;
  cacheReadTokens?: number;
  totalTokens: number;
  usageSource?: 'official' | 'estimated';
  ttftMs: number | null;
  tokensPerSec: number;
  outputPreview: string;
  error: string | null;
}

interface TaskDetail extends TaskSummary {
  promptFull?: string;
  stdout: string;
  thinking?: string;
  stderr: string;
  steps?: Array<{
    stepIndex: number;
    stepType: string;
    state: string;
    toolName?: string;
    durationSeconds?: number;
  }>;
}

interface ChatTurn {
  id: string;
  prompt: string;
  response: string;
  thinking: string;
  stderr: string;
  error: string | null;
  model: string;
  workspace: string;
  conversationId: string | null;
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'timeout';
  startedAt: string;
  durationMs: number;
  ttftMs: number | null;
  tokensPerSec: number;
  usageSource: 'official' | 'estimated';
  usage: {
    inputTokens: number;
    outputTokens: number;
    thinkingTokens: number;
    cacheReadTokens: number;
    totalTokens: number;
  };
  steps: Array<{
    stepIndex: number;
    stepType: string;
    state: string;
    toolName?: string;
  }>;
}

interface CompressResult {
  success: boolean;
  conversationId: string;
  title: string;
  workspace: string;
  mode: string;
  originalTokens: number;
  compressedTokens: number;
  savedTokens: number;
  savedPercent: number;
  compressedSummary: string;
  message?: string;
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return Math.round(n).toLocaleString();
}

function formatDuration(ms: number): string {
  if (!ms || ms < 0) return '0s';
  if (ms < 1000) return `${ms}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m ${s}s`;
}

function formatResetCountdown(
  isoTime: string,
  nowMs: number,
): { countdown: string; exact: string } {
  if (!isoTime) return { countdown: '—', exact: '' };
  const target = new Date(isoTime).getTime();
  if (Number.isNaN(target)) return { countdown: '—', exact: isoTime };
  const exact = new Date(target).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const diffSec = Math.floor((target - nowMs) / 1000);
  if (diffSec <= 0) return { countdown: '即将重置', exact };
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days > 0) return { countdown: `${days}天 ${hours}小时`, exact };
  if (hours > 0) return { countdown: `${hours}小时 ${mins}分`, exact };
  return { countdown: `${Math.max(1, mins)}分钟`, exact };
}

function formatRelTime(iso: string): string {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return iso;
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  return new Date(ts).toLocaleDateString('zh-CN');
}

function getBucketTone(remainingPercent: number): string {
  if (remainingPercent <= 15) return '#f43f5e';
  if (remainingPercent <= 35) return '#f59e0b';
  return '#10b981';
}

function getInitialPrismTheme(): PrismThemeKey {
  try {
    const saved = localStorage.getItem(PRISM_THEME_STORAGE_KEY) as PrismThemeKey | null;
    if (saved && PRISM_THEMES.some((t) => t.key === saved)) return saved;
  } catch {
    // ignore
  }
  const htmlTheme = document.documentElement.getAttribute('data-theme');
  if (htmlTheme === 'light') return 'crystal';
  if (htmlTheme === 'dark') return 'obsidian';
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'crystal' : 'obsidian';
}

/** Obsidian Prism 标志性 512K 浅水上下文玻璃瓶指示器 */
function ContextVial({
  percent,
  usedTokens,
  contextWindow,
  onClick,
}: {
  percent: number;
  usedTokens: number;
  contextWindow: number;
  onClick: () => void;
}) {
  const clamped = Math.max(4, Math.min(100, percent));
  const fillColor = percent >= 80 ? '#f43f5e' : percent >= 50 ? '#f59e0b' : 'var(--prism-accent)';
  const fillHeight = Math.round((clamped / 100) * 20);
  const fillY = 24 - fillHeight;

  return (
    <button
      type="button"
      onClick={onClick}
      title={`上下文占用 ${percent}% (${formatNumber(usedTokens)} / ${formatNumber(contextWindow)}) — 点击查看详情与压缩`}
      className="inline-flex items-center gap-2 rounded-xl border px-2.5 py-1 text-xs transition hover:opacity-90"
      style={{
        borderColor: 'var(--prism-border-strong)',
        background: 'var(--prism-surface-2)',
        color: 'var(--prism-text)',
      }}
    >
      <svg width="16" height="24" viewBox="0 0 18 28" className="shrink-0">
        <defs>
          <clipPath id="prism-vial-clip">
            <rect x="3" y="4" width="12" height="20" rx="5" />
          </clipPath>
        </defs>
        <rect
          x="3"
          y="4"
          width="12"
          height="20"
          rx="5"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.28"
          strokeWidth="1.4"
        />
        <g clipPath="url(#prism-vial-clip)">
          <rect
            x="3"
            y={fillY}
            width="12"
            height={fillHeight + 2}
            fill={fillColor}
            fillOpacity="0.72"
          />
          <ellipse cx="9" cy={fillY} rx="6" ry="1.4" fill={fillColor} fillOpacity="0.95" />
        </g>
        <rect x="6" y="1.5" width="6" height="2.5" rx="1" fill="currentColor" fillOpacity="0.32" />
      </svg>
      <div className="text-left leading-tight">
        <div className="font-mono text-[11px] font-semibold">{percent.toFixed(1)}%</div>
        <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
          {formatNumber(contextWindow)} 上下文
        </div>
      </div>
    </button>
  );
}

const STARTER_PROMPTS = [
  {
    title: '架构解析 + Mermaid 流程图',
    desc: '自动梳理项目模块并绘制可视化 Mermaid 架构流程图',
    prompt:
      '请分析当前工作区的核心架构，用清晰的 Markdown 表格总结关键模块职责，并用一个 `mermaid` 流程图画出核心请求与数据流转过程。',
  },
  {
    title: '代码质量深度审查',
    desc: '排查潜在 Bug、类型安全、性能瓶颈与改进建议',
    prompt:
      '请检查当前项目近期的关键代码变更，按高/中/低优先级用 Markdown 列表指出潜在 Bug、边界情况和性能优化建议。',
  },
  {
    title: 'Git 变更与发布说明',
    desc: '归纳最近提交并生成标准 Changelog 文档',
    prompt:
      '请查看当前仓库最近 5 次 Git 提交，用标准 Markdown 格式生成一份清晰的版本变更日志（包含新增功能、修复项与影响范围）。',
  },
  {
    title: '端到端流程时序图',
    desc: '生成主要接口调用链路的 Mermaid SequenceDiagram',
    prompt:
      '请梳理当前项目中前端到后端的核心交互链路，输出一段 `mermaid` sequenceDiagram 时序图并附关键文件说明。',
  },
];

export function AntigravityView({
  config,
  onConfigUpdated,
  onJumpView,
  notify,
}: {
  config: SanitizedConfig | null;
  onConfigUpdated?: (cfg: SanitizedConfig) => void;
  onJumpView: (view: NavView) => void;
  notify: (msg: string, type?: 'ok' | 'err' | 'info') => void;
}) {
  const [prismTheme, setPrismTheme] = useState<PrismThemeKey>(getInitialPrismTheme);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);

  const [status, setStatus] = useState<AntigravityStatusData | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [refreshingOfficial, setRefreshingOfficial] = useState(false);
  const [switchingModel, setSwitchingModel] = useState(false);
  const [updatingCli, setUpdatingCli] = useState(false);

  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [convSearch, setConvSearch] = useState('');
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [leftTab, setLeftTab] = useState<'conversations' | 'history'>('conversations');

  const [linkedConv, setLinkedConv] = useState<ConversationItem | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const streamAbortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Composer states
  const [prompt, setPrompt] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [execMode, setExecMode] = useState<'auto' | 'plan' | 'accept-edits'>('auto');
  const [effort, setEffort] = useState<string>('');
  const [autoApprove, setAutoApprove] = useState(false);
  const [sandbox, setSandbox] = useState(false);
  const [showWorkspaceBar, setShowWorkspaceBar] = useState(false);

  // Modals / Popovers
  const [vialPopoverOpen, setVialPopoverOpen] = useState(false);
  const [compressingId, setCompressingId] = useState<string | null>(null);
  const [compressResult, setCompressResult] = useState<CompressResult | null>(null);
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>({});
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);

  // Live clock for official reset countdowns
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const isPrismDark = useMemo(
    () => PRISM_THEMES.find((t) => t.key === prismTheme)?.isDark ?? true,
    [prismTheme],
  );

  const selectPrismTheme = (key: PrismThemeKey) => {
    setPrismTheme(key);
    setThemeMenuOpen(false);
    try {
      localStorage.setItem(PRISM_THEME_STORAGE_KEY, key);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (config?.antigravity) {
      const agyCfg = config.antigravity;
      setWorkspace((prev) => prev || agyCfg.defaultWorkspace || config.terminal.defaultCwd);
      setAutoApprove(agyCfg.autoApprovePermissions);
      setSandbox(agyCfg.sandbox);
    }
  }, [config]);

  const loadAll = useCallback(
    async (forceOfficialRefresh = false) => {
      if (forceOfficialRefresh) setRefreshingOfficial(true);
      else setLoadingStatus(true);
      try {
        const [st, convRes, taskRes] = await Promise.all([
          callTool<AntigravityStatusData>('antigravity_status', {
            forceRefresh: forceOfficialRefresh,
          }),
          callTool<{ conversations: ConversationItem[] }>('antigravity_list_conversations', {
            limit: 40,
          }).catch(() => ({ conversations: [] })),
          callTool<{ tasks: TaskSummary[] }>('antigravity_list_tasks', { limit: 40 }).catch(() => ({
            tasks: [],
          })),
        ]);
        setStatus(st);
        setConversations(convRes.conversations || []);
        setTasks(taskRes.tasks || []);
        if (st.defaultWorkspace) {
          setWorkspace((prev) => prev || st.defaultWorkspace);
        }
        if (forceOfficialRefresh) {
          notify('已同步官方模型列表与实时额度', 'ok');
        }
      } catch (err) {
        notify((err as Error).message, 'err');
      } finally {
        setLoadingStatus(false);
        setRefreshingOfficial(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  useEffect(() => {
    if (streaming) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [turns, streaming]);

  const handleSwitchModel = async (modelId: string) => {
    if (!modelId || modelId === status?.activeModel) return;
    setSwitchingModel(true);
    try {
      await callTool('antigravity_switch_model', { model: modelId, saveToFile: true });
      const freshCfg = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config').catch(
        () => null,
      );
      if (freshCfg?.config && onConfigUpdated) {
        onConfigUpdated(freshCfg.config);
      }
      await loadAll(false);
      notify(`已切换官方模型：${modelId}`, 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setSwitchingModel(false);
    }
  };

  const handleUpdateCli = async () => {
    setUpdatingCli(true);
    try {
      const res = await callTool<{
        ok: boolean;
        updated: boolean;
        versionBefore: string | null;
        versionAfter: string | null;
        stdout: string;
      }>('antigravity_update', {});
      notify(
        res.updated
          ? `CLI 已更新：${res.versionBefore} → ${res.versionAfter}`
          : `当前已是最新版本 (${res.versionAfter || res.versionBefore || 'agy'})`,
        'ok',
      );
      await loadAll(true);
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setUpdatingCli(false);
    }
  };

  const handleStopStream = async () => {
    streamAbortRef.current?.abort();
    if (activeTaskId) {
      await apiFetch('/api/antigravity/cancel', {
        method: 'POST',
        body: JSON.stringify({ taskId: activeTaskId }),
      }).catch(() => null);
    }
    setStreaming(false);
    notify('已发送停止生成信号', 'info');
  };

  const handleSend = async (overridePrompt?: string) => {
    const text = (overridePrompt ?? prompt).trim();
    if (!text || streaming) return;

    if (!overridePrompt) setPrompt('');

    const turnId = `local_${Date.now()}`;
    const currentModel = status?.activeModel || status?.availableModels?.[0]?.id || 'default';
    const currentWorkspace = workspace.trim() || status?.defaultWorkspace || '';

    const initialTurn: ChatTurn = {
      id: turnId,
      prompt: text,
      response: '',
      thinking: '',
      stderr: '',
      error: null,
      model: currentModel,
      workspace: currentWorkspace,
      conversationId: linkedConv?.id || null,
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

    setTurns((prev) => [...prev, initialTurn]);
    setStreaming(true);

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
            prompt: text,
            workspace: currentWorkspace || undefined,
            model: currentModel !== 'default' ? currentModel : undefined,
            effort: effort || undefined,
            mode: execMode,
            conversationId: linkedConv?.id || undefined,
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
            if (cid && !linkedConv) {
              setLinkedConv({
                id: cid,
                title: text.slice(0, 36),
                preview: text.slice(0, 120),
                stepCount: 1,
                status: 'ACTIVE',
                workspace: currentWorkspace,
                lastModifiedTime: new Date().toISOString(),
                parentConversationId: null,
                estimatedInputTokens: 0,
                estimatedOutputTokens: 0,
                estimatedTotalTokens: 0,
                contextWindow: status?.activeModelMeta?.contextWindow || 512_000,
                occupancyPercent: 0,
              });
            }
          } else if (eventName === 'delta') {
            const textDelta = typeof data.textDelta === 'string' ? data.textDelta : '';
            const thinkingDelta = typeof data.thinkingDelta === 'string' ? data.thinkingDelta : '';
            const stepIndex = Number(data.stepIndex ?? 0);
            const stepType = String(data.stepType || '');
            const state = String(data.state || '');
            const toolName = typeof data.toolName === 'string' ? data.toolName : undefined;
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
                    state: state || nextSteps[idx].state,
                    toolName: toolName || nextSteps[idx].toolName,
                  };
                } else {
                  nextSteps.push({ stepIndex, stepType, state, toolName });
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
            const cid = typeof data.conversationId === 'string' ? data.conversationId : null;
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
      void loadAll(false);
    }
  };

  const handleOpenHistoryTask = async (taskId: string) => {
    try {
      const detail = await callTool<TaskDetail>('antigravity_get_task', { taskId });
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
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleCompressConversation = async (convId: string, useAiSummary = false) => {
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
      setVialPopoverOpen(false);
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setCompressingId(null);
    }
  };

  const handleStartNewConversation = () => {
    setLinkedConv(null);
    setTurns([]);
    setVialPopoverOpen(false);
    notify('已开启全新对话', 'info');
  };

  const handleCopyMarkdown = async (turn: ChatTurn) => {
    try {
      await navigator.clipboard.writeText(turn.response || '');
      setCopiedTurnId(turn.id);
      setTimeout(() => setCopiedTurnId(null), 1600);
    } catch {
      // ignore
    }
  };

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

  // Flatten official quota buckets from official /usage response
  const officialBuckets = useMemo(() => {
    const list: Array<OfficialQuotaBucket & { groupName: string; groupDesc: string }> = [];
    for (const g of status?.officialQuota?.groups || []) {
      for (const b of g.buckets || []) {
        list.push({ ...b, groupName: g.name, groupDesc: g.description });
      }
    }
    return list;
  }, [status]);

  const activeContextInfo = useMemo(() => {
    const cw = status?.activeModelMeta?.contextWindow || 512_000;
    const latestTurnTokens = turns.length > 0 ? turns[turns.length - 1].usage.totalTokens : 0;
    const used = Math.max(linkedConv?.estimatedTotalTokens || 0, latestTurnTokens);
    const pct = Math.min(100, Number(((used / Math.max(10_000, cw)) * 100).toFixed(1)));
    return { used, cw, pct };
  }, [linkedConv, turns, status]);

  const modelSelectOptions = useMemo(() => {
    const list = status?.availableModels || [];
    return list.map((m) => ({
      value: m.id,
      label: m.label,
      description: `${m.provider} · ${m.tag} · ${formatNumber(m.contextWindow)} 上下文`,
    }));
  }, [status]);

  const disabled = config?.antigravity ? !config.antigravity.enabled : false;

  return (
    <div
      className="prism-studio relative flex h-[calc(100vh-88px)] min-h-[680px] flex-col overflow-hidden rounded-2xl border transition-colors"
      data-prism-theme={prismTheme}
      style={{
        background: 'var(--prism-canvas)',
        borderColor: 'var(--prism-border-strong)',
        color: 'var(--prism-text)',
        boxShadow: 'var(--prism-shadow)',
      }}
    >
      {/* Top Ambient Optical Rim Glow */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-28"
        style={{ background: 'var(--prism-glow)' }}
      />

      {/* =====================================================================
          1. TOP PRISM COMMAND BAR (Official Model Picker + Palette + Actions)
         ===================================================================== */}
      <header
        className="relative z-20 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5 backdrop-blur-md"
        style={{
          borderColor: 'var(--prism-border)',
          background: 'color-mix(in srgb, var(--prism-surface) 88%, transparent)',
        }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-xl border"
              style={{
                borderColor: 'var(--prism-border-strong)',
                background: 'var(--prism-accent-soft)',
                color: 'var(--prism-accent)',
              }}
            >
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight">Antigravity 协同工作室</span>
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                  style={{
                    background: status?.installed
                      ? 'rgba(16, 185, 129, 0.14)'
                      : 'rgba(244, 63, 94, 0.14)',
                    color: status?.installed ? '#10b981' : '#f43f5e',
                  }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: status?.installed ? '#10b981' : '#f43f5e' }}
                  />
                  {status?.installed ? status.version || 'agy 在线' : '未检测到 agy'}
                </span>
              </div>
              <div className="text-[11px]" style={{ color: 'var(--prism-text-dim)' }}>
                官方实时模型与额度 · 流式 Markdown &amp; Mermaid 流程图
              </div>
            </div>
          </div>

          {/* Official Model Quick-Switch */}
          <div className="flex items-center gap-2">
            <div className="w-60 sm:w-64">
              <Select
                value={status?.activeModel || ''}
                options={
                  modelSelectOptions.length
                    ? modelSelectOptions
                    : [{ value: '', label: '正在加载官方模型...' }]
                }
                onChange={(v) => void handleSwitchModel(v)}
                disabled={switchingModel || !status?.installed}
                size="sm"
              />
            </div>
            {status?.modelsSource === 'official' && (
              <span
                className="hidden items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium lg:inline-flex"
                style={{
                  borderColor: 'rgba(16,185,129,0.3)',
                  background: 'rgba(16,185,129,0.1)',
                  color: '#10b981',
                }}
                title="模型列表通过官方 agy models 实时获取"
              >
                官方接口
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Obsidian Prism 4-Palette Theme Switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setThemeMenuOpen((o) => !o)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition hover:opacity-90"
              style={{
                borderColor: 'var(--prism-border-strong)',
                background: 'var(--prism-surface-2)',
                color: 'var(--prism-text)',
              }}
              title="切换 Obsidian Prism 光学主题配色"
            >
              <Palette className="h-3.5 w-3.5" style={{ color: 'var(--prism-accent)' }} />
              <span className="hidden sm:inline">
                {PRISM_THEMES.find((t) => t.key === prismTheme)?.label}
              </span>
            </button>
            {themeMenuOpen && (
              <div
                className="absolute right-0 top-9 z-40 w-44 rounded-xl border p-1.5 shadow-xl"
                style={{
                  background: 'var(--prism-surface)',
                  borderColor: 'var(--prism-border-strong)',
                }}
              >
                {PRISM_THEMES.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => selectPrismTheme(t.key)}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:opacity-85"
                    style={{
                      background: prismTheme === t.key ? 'var(--prism-accent-soft)' : 'transparent',
                      color: prismTheme === t.key ? 'var(--prism-accent)' : 'var(--prism-text)',
                    }}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 rounded-full border"
                        style={{
                          background: t.swatch,
                          borderColor: 'var(--prism-border-strong)',
                        }}
                      />
                      {t.label}
                    </span>
                    {prismTheme === t.key && <Check className="h-3.5 w-3.5" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={refreshingOfficial || loadingStatus}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition hover:opacity-90 disabled:opacity-50"
            style={{
              borderColor: 'var(--prism-border-strong)',
              background: 'var(--prism-surface-2)',
              color: 'var(--prism-text)',
            }}
            title="调用官方 agy models 与 /usage 强制刷新模型列表与额度"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshingOfficial || loadingStatus ? 'animate-spin' : ''}`}
            />
            <span className="hidden sm:inline">同步官方数据</span>
          </button>

          <button
            type="button"
            onClick={() => void handleUpdateCli()}
            disabled={updatingCli || !status?.installed}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition hover:opacity-90 disabled:opacity-50"
            style={{
              borderColor: 'var(--prism-border-strong)',
              background: 'var(--prism-surface-2)',
              color: 'var(--prism-text)',
            }}
            title="运行 agy update 检查并更新 Antigravity CLI"
          >
            {updatingCli ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">更新 CLI</span>
          </button>
        </div>
      </header>

      {/* Disabled or Not Installed Banner */}
      {(disabled || (status && !status.installed)) && (
        <div className="relative z-10 flex items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-400">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              {disabled
                ? 'Antigravity 协同模块尚未启用，请前往「软件配置」开启。'
                : status?.installHint || '未检测到 agy 命令，请安装后重试。'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onJumpView('config')}
            className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 px-2.5 py-1 text-[11px] font-medium hover:bg-amber-500/15"
          >
            前往配置 <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* =====================================================================
          2. OFFICIAL QUOTA & TELEMETRY STRIP (Live /usage + /credits + Speed)
         ===================================================================== */}
      <section
        className="relative z-10 grid grid-cols-1 gap-2.5 border-b px-4 py-2.5 md:grid-cols-2 xl:grid-cols-4"
        style={{
          borderColor: 'var(--prism-border)',
          background: 'color-mix(in srgb, var(--prism-sidebar) 65%, transparent)',
        }}
      >
        {officialBuckets.length > 0 ? (
          officialBuckets.slice(0, 2).map((bucket) => {
            const { countdown, exact } = formatResetCountdown(bucket.resetTime, nowMs);
            const tone = getBucketTone(bucket.remainingPercent);
            const is5h = bucket.window === '5h' || bucket.id.includes('5h');
            return (
              <div
                key={bucket.id}
                className="flex flex-col justify-between rounded-xl border px-3 py-2"
                style={{
                  borderColor: 'var(--prism-border)',
                  background: 'var(--prism-surface)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="flex items-center gap-1.5 text-[11px] font-medium"
                    style={{ color: 'var(--prism-text-muted)' }}
                  >
                    <Clock className="h-3.5 w-3.5" style={{ color: tone }} />
                    <span>
                      {is5h
                        ? '5 小时窗口余量'
                        : bucket.window === 'weekly'
                          ? '每周窗口余量'
                          : bucket.name}
                    </span>
                  </div>
                  <span
                    className="rounded-md px-1.5 py-0.5 font-mono text-xs font-bold"
                    style={{ background: `${tone}1f`, color: tone }}
                  >
                    {bucket.remainingPercent.toFixed(1)}%
                  </span>
                </div>
                <div
                  className="my-1.5 h-1.5 w-full overflow-hidden rounded-full"
                  style={{ background: 'var(--prism-surface-2)' }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.max(2, bucket.remainingPercent)}%`,
                      background: `linear-gradient(90deg, ${tone}, color-mix(in srgb, ${tone} 70%, white))`,
                    }}
                  />
                </div>
                <div
                  className="flex items-center justify-between gap-2 text-[10.5px]"
                  style={{ color: 'var(--prism-text-dim)' }}
                >
                  <span className="truncate">{bucket.groupName}</span>
                  <span className="shrink-0 font-mono" title={`重置时间：${bucket.resetTime}`}>
                    {countdown}后重置 · {exact}
                  </span>
                </div>
              </div>
            );
          })
        ) : (
          <div
            className="col-span-1 flex items-center justify-between rounded-xl border px-3.5 py-2.5 md:col-span-2"
            style={{
              borderColor: 'var(--prism-border)',
              background: 'var(--prism-surface)',
            }}
          >
            <div className="text-xs" style={{ color: 'var(--prism-text-muted)' }}>
              {loadingStatus
                ? '正在通过官方 /usage 接口拉取实时余量与重置时间…'
                : status?.officialQuota?.error ||
                  '暂未获取到官方额度数据，点击右上角「同步官方数据」重试'}
            </div>
            <RefreshCw
              className={`h-3.5 w-3.5 shrink-0 ${loadingStatus ? 'animate-spin' : ''}`}
              style={{ color: 'var(--prism-text-dim)' }}
            />
          </div>
        )}

        {/* Official AI Credits + Today Token Telemetry */}
        <div
          className="flex flex-col justify-between rounded-xl border px-3 py-2"
          style={{
            borderColor: 'var(--prism-border)',
            background: 'var(--prism-surface)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="flex items-center gap-1.5 text-[11px] font-medium"
              style={{ color: 'var(--prism-text-muted)' }}
            >
              <Coins className="h-3.5 w-3.5 text-amber-400" />
              官方 AI Credits &amp; 今日消耗
            </span>
            {status?.officialQuota?.credits?.upgradeUri && (
              <a
                href={status.officialQuota.credits.upgradeUri}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 text-[10px] hover:underline"
                style={{ color: 'var(--prism-accent)' }}
              >
                套餐 <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
          </div>
          <div className="my-1 flex items-baseline justify-between gap-2">
            <span className="font-mono text-base font-bold">
              {status?.officialQuota?.credits
                ? `${status.officialQuota.credits.remainingCredits} Credits`
                : '—'}
            </span>
            <span className="font-mono text-[11px]" style={{ color: 'var(--prism-text-muted)' }}>
              今日 {formatNumber(status?.quota?.today?.totalTokens || 0)} tok
            </span>
          </div>
          <div
            className="flex items-center justify-between text-[10.5px]"
            style={{ color: 'var(--prism-text-dim)' }}
          >
            <span>输入 {formatNumber(status?.quota?.today?.inputTokens || 0)}</span>
            <span>输出 {formatNumber(status?.quota?.today?.outputTokens || 0)}</span>
            <span>思考 {formatNumber(status?.quota?.today?.thinkingTokens || 0)}</span>
          </div>
        </div>

        {/* Real-time Token Speed & TTFT */}
        <div
          className="flex flex-col justify-between rounded-xl border px-3 py-2"
          style={{
            borderColor: 'var(--prism-border)',
            background: 'var(--prism-surface)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="flex items-center gap-1.5 text-[11px] font-medium"
              style={{ color: 'var(--prism-text-muted)' }}
            >
              <Gauge className="h-3.5 w-3.5" style={{ color: 'var(--prism-accent)' }} />
              实时输出速度
            </span>
            <span className="font-mono text-[10.5px]" style={{ color: 'var(--prism-text-dim)' }}>
              TTFT{' '}
              {status?.quota?.speed?.avgTtftMs
                ? `${(status.quota.speed.avgTtftMs / 1000).toFixed(2)}s`
                : '—'}
            </span>
          </div>
          <div className="my-1 flex items-baseline justify-between gap-2">
            <span className="font-mono text-base font-bold">
              {streaming && turns.length > 0 && turns[turns.length - 1].tokensPerSec > 0
                ? turns[turns.length - 1].tokensPerSec
                : status?.quota?.speed?.currentTokPerSec || 0}{' '}
              <span className="text-[11px] font-normal" style={{ color: 'var(--prism-text-dim)' }}>
                tok/s
              </span>
            </span>
            <span className="font-mono text-[10.5px]" style={{ color: 'var(--prism-text-dim)' }}>
              均值 {status?.quota?.speed?.avgTokPerSec || 0} · 峰值{' '}
              {status?.quota?.speed?.peakTokPerSec || 0}
            </span>
          </div>
          <div className="flex h-3 items-end gap-1">
            {(status?.quota?.speed?.recentSeries || []).slice(-12).map((pt, i) => {
              const peak = Math.max(10, status?.quota?.speed?.peakTokPerSec || 10);
              const h = Math.max(18, Math.round((pt.tokPerSec / peak) * 100));
              return (
                <div
                  key={`${pt.taskId}-${i}`}
                  className="flex-1 rounded-sm transition-all"
                  style={{
                    height: `${h}%`,
                    background: 'var(--prism-accent)',
                    opacity: 0.45 + (i / 14) * 0.55,
                  }}
                  title={`${pt.tokPerSec} tok/s · ${formatNumber(pt.totalTokens)} tokens`}
                />
              );
            })}
            {!(status?.quota?.speed?.recentSeries || []).length && (
              <div
                className="h-1 w-full rounded-full"
                style={{ background: 'var(--prism-surface-2)' }}
              />
            )}
          </div>
        </div>
      </section>

      {/* =====================================================================
          3. MAIN SPLIT WORKSPACE (Obsidian Sidebar Rail + Live Chat Canvas)
         ===================================================================== */}
      <div className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
        {/* Left Sidebar Rail */}
        <aside
          className="hidden w-72 shrink-0 flex-col border-r lg:flex xl:w-80"
          style={{
            background: 'var(--prism-sidebar)',
            borderColor: 'var(--prism-border)',
          }}
        >
          {/* Sidebar Tabs + New Chat */}
          <div
            className="flex items-center justify-between gap-2 border-b p-2.5"
            style={{ borderColor: 'var(--prism-border)' }}
          >
            <div
              className="grid flex-1 grid-cols-2 rounded-lg p-0.5 text-[11px] font-medium"
              style={{ background: 'var(--prism-surface-2)' }}
            >
              <button
                type="button"
                onClick={() => setLeftTab('conversations')}
                className="flex items-center justify-center gap-1 rounded-md py-1 transition"
                style={{
                  background: leftTab === 'conversations' ? 'var(--prism-surface)' : 'transparent',
                  color:
                    leftTab === 'conversations' ? 'var(--prism-text)' : 'var(--prism-text-muted)',
                }}
              >
                <MessageSquare className="h-3 w-3" />
                会话 ({conversations.length})
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('history')}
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
              onClick={handleStartNewConversation}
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
              <div className="p-2.5 pb-1.5">
                <div
                  className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs"
                  style={{
                    borderColor: 'var(--prism-border)',
                    background: 'var(--prism-surface)',
                  }}
                >
                  <Search
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--prism-text-dim)' }}
                  />
                  <input
                    value={convSearch}
                    onChange={(e) => setConvSearch(e.target.value)}
                    placeholder="搜索本地 Antigravity 会话…"
                    className="w-full bg-transparent text-xs outline-none"
                    style={{ color: 'var(--prism-text)' }}
                  />
                </div>
              </div>
              <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5 pt-1">
                {filteredConversations.map((c) => {
                  const isLinked = linkedConv?.id === c.id;
                  const occTone =
                    c.occupancyPercent >= 80
                      ? '#f43f5e'
                      : c.occupancyPercent >= 50
                        ? '#f59e0b'
                        : 'var(--prism-accent)';
                  return (
                    <div
                      key={c.id}
                      onClick={() => {
                        setLinkedConv(c);
                        if (c.workspace) setWorkspace(c.workspace);
                        notify(`已链接会话：${c.title}`, 'info');
                      }}
                      className="group cursor-pointer rounded-xl border p-2.5 transition"
                      style={{
                        borderColor: isLinked ? 'var(--prism-accent)' : 'var(--prism-border)',
                        background: isLinked ? 'var(--prism-accent-soft)' : 'var(--prism-surface)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="line-clamp-1 text-xs font-medium">{c.title}</div>
                        {isLinked && (
                          <span
                            className="shrink-0 rounded px-1 py-0.5 text-[9.5px] font-semibold"
                            style={{
                              background: 'var(--prism-accent)',
                              color: '#fff',
                            }}
                          >
                            已链接
                          </span>
                        )}
                      </div>
                      <div
                        className="mt-1 flex items-center justify-between text-[10.5px]"
                        style={{ color: 'var(--prism-text-dim)' }}
                      >
                        <span className="truncate">
                          {c.stepCount} 步 · ~{formatNumber(c.estimatedTotalTokens)} tok
                        </span>
                        <span className="shrink-0">{formatRelTime(c.lastModifiedTime)}</span>
                      </div>
                      <div
                        className="mt-1.5 h-1 w-full overflow-hidden rounded-full"
                        style={{ background: 'var(--prism-surface-2)' }}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(3, c.occupancyPercent)}%`,
                            background: occTone,
                          }}
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-1.5">
                        <span
                          className="truncate font-mono text-[10px]"
                          style={{ color: 'var(--prism-text-dim)' }}
                          title={c.workspace}
                        >
                          {c.workspace ? c.workspace.split('/').pop() : '默认工作区'}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleCompressConversation(c.id, false);
                          }}
                          disabled={compressingId === c.id}
                          className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] transition hover:opacity-85"
                          style={{
                            borderColor: 'var(--prism-border-strong)',
                            background: 'var(--prism-surface-2)',
                            color: 'var(--prism-text-muted)',
                          }}
                          title="压缩此长会话生成交接摘要"
                        >
                          {compressingId === c.id ? (
                            <Loader2 className="h-2.5 w-2.5 animate-spin" />
                          ) : (
                            <Minimize2 className="h-2.5 w-2.5" />
                          )}
                          压缩
                        </button>
                      </div>
                    </div>
                  );
                })}
                {!filteredConversations.length && (
                  <div
                    className="py-10 text-center text-xs"
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    暂无匹配的本地 Antigravity 会话
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {tasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void handleOpenHistoryTask(t.id)}
                  className="w-full rounded-xl border p-2.5 text-left transition hover:opacity-90"
                  style={{
                    borderColor: 'var(--prism-border)',
                    background: 'var(--prism-surface)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[10.5px] font-medium">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          background:
                            t.status === 'completed'
                              ? '#10b981'
                              : t.status === 'running'
                                ? '#6366f1'
                                : '#f43f5e',
                        }}
                      />
                      <span className="font-mono" style={{ color: 'var(--prism-text-muted)' }}>
                        {t.model}
                      </span>
                    </span>
                    <span
                      className="font-mono text-[10px]"
                      style={{ color: 'var(--prism-text-dim)' }}
                    >
                      {formatDuration(t.durationMs)}
                    </span>
                  </div>
                  <div className="mt-1 line-clamp-2 text-xs">{t.prompt}</div>
                  <div
                    className="mt-1.5 flex items-center justify-between font-mono text-[10px]"
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    <span>{formatNumber(t.totalTokens)} tok</span>
                    <span>{t.tokensPerSec} tok/s</span>
                  </div>
                </button>
              ))}
              {!tasks.length && (
                <div
                  className="py-10 text-center text-xs"
                  style={{ color: 'var(--prism-text-dim)' }}
                >
                  暂无任务执行记录
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Right Live Conversation Canvas */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Conversation Sub-Header + 512K Context Vial */}
          <div
            className="relative flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2"
            style={{
              borderColor: 'var(--prism-border)',
              background: 'color-mix(in srgb, var(--prism-surface) 72%, transparent)',
            }}
          >
            <div className="flex min-w-0 items-center gap-2">
              {linkedConv ? (
                <>
                  <Link2
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--prism-accent)' }}
                  />
                  <span className="truncate text-xs font-semibold">{linkedConv.title}</span>
                  <span
                    className="hidden rounded-md px-1.5 py-0.5 font-mono text-[10px] sm:inline"
                    style={{
                      background: 'var(--prism-surface-2)',
                      color: 'var(--prism-text-dim)',
                    }}
                  >
                    {linkedConv.id.slice(0, 8)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLinkedConv(null)}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] transition hover:opacity-80"
                    style={{ color: 'var(--prism-text-dim)' }}
                    title="断开当前会话链接"
                  >
                    <Unlink className="h-3 w-3" />
                    断开
                  </button>
                </>
              ) : (
                <>
                  <Sparkles
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--prism-accent)' }}
                  />
                  <span
                    className="text-xs font-medium"
                    style={{ color: 'var(--prism-text-muted)' }}
                  >
                    新对话（首条消息发送后自动创建并链接会话）
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowWorkspaceBar((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition hover:opacity-90"
                style={{
                  borderColor: 'var(--prism-border)',
                  background: 'var(--prism-surface-2)',
                  color: 'var(--prism-text-muted)',
                }}
                title={workspace || '点击设置工作区目录'}
              >
                <FolderOpen className="h-3 w-3" style={{ color: 'var(--prism-accent)' }} />
                <span className="max-w-[160px] truncate font-mono">
                  {workspace ? workspace.split('/').pop() || workspace : '工作区'}
                </span>
              </button>

              {/* 512K Context Vial */}
              <div className="relative">
                <ContextVial
                  percent={activeContextInfo.pct}
                  usedTokens={activeContextInfo.used}
                  contextWindow={activeContextInfo.cw}
                  onClick={() => setVialPopoverOpen((o) => !o)}
                />
                {vialPopoverOpen && (
                  <div
                    className="absolute right-0 top-12 z-40 w-72 rounded-2xl border p-3.5 shadow-2xl"
                    style={{
                      background: 'var(--prism-surface)',
                      borderColor: 'var(--prism-border-strong)',
                    }}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold">上下文占用 &amp; 额度水位</span>
                      <button
                        type="button"
                        onClick={() => setVialPopoverOpen(false)}
                        style={{ color: 'var(--prism-text-dim)' }}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div
                      className="space-y-1.5 rounded-xl border p-2.5 text-[11px]"
                      style={{
                        borderColor: 'var(--prism-border)',
                        background: 'var(--prism-canvas)',
                      }}
                    >
                      <div className="flex justify-between">
                        <span style={{ color: 'var(--prism-text-dim)' }}>当前模型窗口</span>
                        <span className="font-mono font-medium">
                          {formatNumber(activeContextInfo.cw)} Tokens
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span style={{ color: 'var(--prism-text-dim)' }}>当前会话占用</span>
                        <span className="font-mono font-medium">
                          {formatNumber(activeContextInfo.used)} ({activeContextInfo.pct}%)
                        </span>
                      </div>
                      {officialBuckets.map((b) => (
                        <div key={b.id} className="flex justify-between">
                          <span style={{ color: 'var(--prism-text-dim)' }}>
                            {b.window === '5h' ? '5 小时官方余量' : '每周官方余量'}
                          </span>
                          <span
                            className="font-mono font-semibold"
                            style={{ color: getBucketTone(b.remainingPercent) }}
                          >
                            {b.remainingPercent.toFixed(1)}%
                          </span>
                        </div>
                      ))}
                    </div>
                    {linkedConv && (
                      <button
                        type="button"
                        onClick={() => void handleCompressConversation(linkedConv.id, false)}
                        disabled={compressingId === linkedConv.id}
                        className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-medium text-white transition hover:opacity-90"
                        style={{ background: 'var(--prism-accent)' }}
                      >
                        <Minimize2 className="h-3.5 w-3.5" />
                        一键压缩当前会话上下文
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {showWorkspaceBar && (
            <div
              className="flex items-center gap-2 border-b px-4 py-2 text-xs"
              style={{
                borderColor: 'var(--prism-border)',
                background: 'var(--prism-surface)',
              }}
            >
              <span className="shrink-0 font-medium" style={{ color: 'var(--prism-text-muted)' }}>
                目标工作区路径:
              </span>
              <input
                value={workspace}
                onChange={(e) => setWorkspace(e.target.value)}
                placeholder="/path/to/your/project"
                className="flex-1 rounded-lg border px-2.5 py-1 font-mono text-xs outline-none"
                style={{
                  borderColor: 'var(--prism-border-strong)',
                  background: 'var(--prism-canvas)',
                  color: 'var(--prism-text)',
                }}
              />
            </div>
          )}

          {/* Scrollable Chat Stream */}
          <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
            {turns.length === 0 ? (
              <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center py-6">
                <div
                  className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border"
                  style={{
                    borderColor: 'var(--prism-border-strong)',
                    background: 'var(--prism-accent-soft)',
                    color: 'var(--prism-accent)',
                  }}
                >
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="text-base font-semibold tracking-tight">
                  向本机 Antigravity 下发实时流式任务
                </h2>
                <p
                  className="mt-1 max-w-lg text-center text-xs leading-relaxed"
                  style={{ color: 'var(--prism-text-muted)' }}
                >
                  支持官方实时模型切换、5h/周额度与重置倒计时监控、流式 Markdown 富文本与 Mermaid
                  流程图渲染。点击下方场景快速体验：
                </p>

                <div className="mt-5 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {STARTER_PROMPTS.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => void handleSend(item.prompt)}
                      disabled={streaming || disabled || !status?.installed}
                      className="group rounded-2xl border p-3.5 text-left transition hover:-translate-y-0.5 disabled:opacity-50"
                      style={{
                        borderColor: 'var(--prism-border)',
                        background: 'var(--prism-surface)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">{item.title}</span>
                        <Play
                          className="h-3.5 w-3.5 opacity-50 transition group-hover:opacity-100"
                          style={{ color: 'var(--prism-accent)' }}
                        />
                      </div>
                      <p
                        className="mt-1 text-[11px] leading-relaxed"
                        style={{ color: 'var(--prism-text-dim)' }}
                      >
                        {item.desc}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-4xl space-y-6">
                {turns.map((turn) => {
                  const isRunning = turn.status === 'running';
                  const thinkingOpen = Boolean(expandedThinking[turn.id]);
                  return (
                    <div key={turn.id} className="space-y-3">
                      {/* User Prompt Bubble (Smoked Obsidian Faceted) */}
                      <div className="flex justify-end">
                        <div
                          className="max-w-[85%] rounded-2xl rounded-tr-sm border px-4 py-2.5 text-[13.5px] leading-relaxed"
                          style={{
                            background: 'var(--prism-bubble-user)',
                            borderColor: 'var(--prism-border-strong)',
                          }}
                        >
                          <div
                            className="mb-1 flex items-center gap-1.5 text-[10.5px]"
                            style={{ color: 'var(--prism-text-muted)' }}
                          >
                            <User className="h-3 w-3" />
                            <span>你</span>
                          </div>
                          <div className="whitespace-pre-wrap">{turn.prompt}</div>
                        </div>
                      </div>

                      {/* Assistant Obsidian Prism Response Card */}
                      <div
                        className="rounded-2xl border p-4 sm:p-5"
                        style={{
                          background: 'var(--prism-surface)',
                          borderColor: isRunning
                            ? 'var(--prism-accent)'
                            : 'var(--prism-border-strong)',
                        }}
                      >
                        {/* Turn Header */}
                        <div
                          className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-2.5 text-[11px]"
                          style={{ borderColor: 'var(--prism-border)' }}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className="flex h-6 w-6 items-center justify-center rounded-lg"
                              style={{
                                background: 'var(--prism-accent-soft)',
                                color: 'var(--prism-accent)',
                              }}
                            >
                              {isRunning ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Bot className="h-3.5 w-3.5" />
                              )}
                            </span>
                            <span className="font-mono font-semibold">{turn.model}</span>
                            {isRunning ? (
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                                style={{
                                  background: 'var(--prism-accent-soft)',
                                  color: 'var(--prism-accent)',
                                }}
                              >
                                <Activity className="h-2.5 w-2.5 animate-pulse" />
                                实时流式输出中…
                              </span>
                            ) : turn.status === 'completed' ? (
                              <span className="inline-flex items-center gap-1 text-[10.5px] text-emerald-500">
                                <CheckCircle2 className="h-3 w-3" /> 完成
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10.5px] text-rose-500">
                                <AlertCircle className="h-3 w-3" /> {turn.status}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {turn.tokensPerSec > 0 && (
                              <span
                                className="rounded-md px-1.5 py-0.5 font-mono text-[10.5px]"
                                style={{
                                  background: 'var(--prism-surface-2)',
                                  color: 'var(--prism-text-muted)',
                                }}
                              >
                                {turn.tokensPerSec} tok/s
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleCopyMarkdown(turn)}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:opacity-80"
                              style={{ color: 'var(--prism-text-muted)' }}
                              title="复制原始 Markdown"
                            >
                              {copiedTurnId === turn.id ? (
                                <Check className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              {copiedTurnId === turn.id ? '已复制' : 'MD'}
                            </button>
                            {!isRunning && (
                              <button
                                type="button"
                                onClick={() => void handleSend(turn.prompt)}
                                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:opacity-80"
                                style={{ color: 'var(--prism-text-muted)' }}
                                title="重新生成"
                              >
                                <RotateCcw className="h-3 w-3" />
                                重试
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Live Step Pills */}
                        {turn.steps.length > 0 && (
                          <div className="mb-3 flex flex-wrap gap-1.5">
                            {turn.steps.map((s) => (
                              <span
                                key={s.stepIndex}
                                className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px]"
                                style={{
                                  borderColor: 'var(--prism-border)',
                                  background: 'var(--prism-surface-2)',
                                  color: 'var(--prism-text-muted)',
                                }}
                              >
                                <Wrench
                                  className="h-2.5 w-2.5"
                                  style={{ color: 'var(--prism-accent)' }}
                                />
                                {s.toolName || s.stepType}
                                <span
                                  style={{
                                    color: s.state === 'DONE' ? '#10b981' : 'var(--prism-accent)',
                                  }}
                                >
                                  · {s.state}
                                </span>
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Collapsible Thinking Block */}
                        {turn.thinking && (
                          <div
                            className="mb-3 overflow-hidden rounded-xl border"
                            style={{
                              borderColor: 'var(--prism-border)',
                              background: 'var(--prism-canvas)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedThinking((prev) => ({
                                  ...prev,
                                  [turn.id]: !prev[turn.id],
                                }))
                              }
                              className="flex w-full items-center justify-between px-3 py-1.5 text-[11px] font-medium"
                              style={{ color: 'var(--prism-text-muted)' }}
                            >
                              <span className="flex items-center gap-1.5">
                                {thinkingOpen ? (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                                思考过程 (Chain of Thought)
                              </span>
                              {turn.usage.thinkingTokens > 0 && (
                                <span className="font-mono text-[10px]">
                                  {formatNumber(turn.usage.thinkingTokens)} tok
                                </span>
                              )}
                            </button>
                            {thinkingOpen && (
                              <div
                                className="border-t px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap"
                                style={{
                                  borderColor: 'var(--prism-border)',
                                  color: 'var(--prism-text-muted)',
                                }}
                              >
                                {turn.thinking}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Main Markdown + Mermaid Content */}
                        {turn.response ? (
                          <MarkdownRenderer
                            content={turn.response}
                            isDark={isPrismDark}
                            isStreaming={isRunning}
                          />
                        ) : isRunning ? (
                          <div
                            className="flex items-center gap-2 py-2 text-xs"
                            style={{ color: 'var(--prism-text-muted)' }}
                          >
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              style={{ color: 'var(--prism-accent)' }}
                            />
                            <span>正在连接 Antigravity 模型并等待首字响应…</span>
                          </div>
                        ) : null}

                        {/* Error / Stderr Notice */}
                        {turn.error && (
                          <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
                            {turn.error}
                          </div>
                        )}

                        {/* Official Token & Speed Telemetry Footer */}
                        {(!isRunning || turn.usage.totalTokens > 0) && (
                          <div
                            className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 font-mono text-[10.5px]"
                            style={{
                              borderColor: 'var(--prism-border)',
                              color: 'var(--prism-text-dim)',
                            }}
                          >
                            <div className="flex flex-wrap items-center gap-3">
                              <span>
                                输入{' '}
                                <strong style={{ color: 'var(--prism-text-muted)' }}>
                                  {formatNumber(turn.usage.inputTokens)}
                                </strong>
                              </span>
                              <span>
                                输出{' '}
                                <strong style={{ color: 'var(--prism-text-muted)' }}>
                                  {formatNumber(turn.usage.outputTokens)}
                                </strong>
                              </span>
                              {turn.usage.thinkingTokens > 0 && (
                                <span>
                                  思考{' '}
                                  <strong style={{ color: 'var(--prism-text-muted)' }}>
                                    {formatNumber(turn.usage.thinkingTokens)}
                                  </strong>
                                </span>
                              )}
                              {turn.usage.cacheReadTokens > 0 && (
                                <span>
                                  缓存命中{' '}
                                  <strong style={{ color: '#10b981' }}>
                                    {formatNumber(turn.usage.cacheReadTokens)}
                                  </strong>
                                </span>
                              )}
                              {turn.usageSource === 'official' && (
                                <span
                                  className="rounded px-1.5 py-0.2 text-[9.5px]"
                                  style={{
                                    background: 'rgba(16,185,129,0.12)',
                                    color: '#10b981',
                                  }}
                                >
                                  官方统计
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-3">
                              {turn.ttftMs !== null && (
                                <span>TTFT {(turn.ttftMs / 1000).toFixed(2)}s</span>
                              )}
                              {turn.durationMs > 0 && (
                                <span>耗时 {formatDuration(turn.durationMs)}</span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* =================================================================
              4. OBSIDIAN PRISM FLOATING COMPOSER
             ================================================================= */}
          <div
            className="border-t p-3 sm:px-5 sm:py-3.5"
            style={{
              borderColor: 'var(--prism-border)',
              background: 'color-mix(in srgb, var(--prism-surface) 88%, transparent)',
            }}
          >
            <div
              className="mx-auto max-w-4xl overflow-hidden rounded-2xl border transition focus-within:ring-1"
              style={{
                borderColor: 'var(--prism-border-strong)',
                background: 'var(--prism-canvas)',
              }}
            >
              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="输入开发指令、重构需求或要求绘制 Mermaid 流程图…（⌘/Ctrl + Enter 发送）"
                className="w-full resize-none bg-transparent px-4 pt-3 text-sm leading-relaxed outline-none"
                style={{ color: 'var(--prism-text)' }}
              />
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2"
                style={{
                  borderColor: 'var(--prism-border)',
                  background: 'var(--prism-surface)',
                }}
              >
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {/* Mode Selector */}
                  <div
                    className="inline-flex items-center rounded-lg border p-0.5"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-canvas)',
                    }}
                  >
                    {(['auto', 'plan', 'accept-edits'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setExecMode(m)}
                        className="rounded-md px-2 py-0.5 text-[10.5px] font-medium transition"
                        style={{
                          background: execMode === m ? 'var(--prism-accent-soft)' : 'transparent',
                          color: execMode === m ? 'var(--prism-accent)' : 'var(--prism-text-dim)',
                        }}
                      >
                        {m === 'auto' ? 'Auto' : m === 'plan' ? 'Plan' : 'Edit'}
                      </button>
                    ))}
                  </div>

                  {/* Effort Selector */}
                  <div
                    className="inline-flex items-center rounded-lg border p-0.5"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-canvas)',
                    }}
                    title="推理深度（--effort）"
                  >
                    {[
                      { k: '', l: '默认' },
                      { k: 'low', l: 'Low' },
                      { k: 'medium', l: 'Med' },
                      { k: 'high', l: 'High' },
                      { k: 'xhigh', l: 'XHigh' },
                    ].map((ef) => (
                      <button
                        key={ef.k || 'default'}
                        type="button"
                        onClick={() => setEffort(ef.k)}
                        className="rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition"
                        style={{
                          background: effort === ef.k ? 'var(--prism-accent-soft)' : 'transparent',
                          color: effort === ef.k ? 'var(--prism-accent)' : 'var(--prism-text-dim)',
                        }}
                      >
                        {ef.l}
                      </button>
                    ))}
                  </div>

                  {/* Auto-approve & Sandbox */}
                  <button
                    type="button"
                    onClick={() => setAutoApprove((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10.5px] transition"
                    style={{
                      borderColor: autoApprove ? 'rgba(245,158,11,0.5)' : 'var(--prism-border)',
                      background: autoApprove ? 'rgba(245,158,11,0.14)' : 'transparent',
                      color: autoApprove ? '#f59e0b' : 'var(--prism-text-dim)',
                    }}
                    title="--dangerously-skip-permissions 自动放行工具权限"
                  >
                    <Zap className="h-3 w-3" />
                    自动放行
                  </button>
                  <button
                    type="button"
                    onClick={() => setSandbox((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10.5px] transition"
                    style={{
                      borderColor: sandbox ? 'rgba(16,185,129,0.5)' : 'var(--prism-border)',
                      background: sandbox ? 'rgba(16,185,129,0.14)' : 'transparent',
                      color: sandbox ? '#10b981' : 'var(--prism-text-dim)',
                    }}
                    title="--sandbox 启用沙盒隔离"
                  >
                    <Shield className="h-3 w-3" />
                    沙盒
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="prism-keycap hidden sm:inline-flex">⌘↵</span>
                  {streaming ? (
                    <button
                      type="button"
                      onClick={() => void handleStopStream()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-semibold text-white transition hover:bg-rose-500"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      停止生成
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleSend()}
                      disabled={!prompt.trim() || disabled || !status?.installed}
                      className="inline-flex h-8 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-40"
                      style={{ background: 'var(--prism-accent)' }}
                    >
                      <Send className="h-3.5 w-3.5" />
                      发送
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          5. CONVERSATION COMPRESSION RESULT MODAL
         ===================================================================== */}
      {compressResult && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setCompressResult(null)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
            style={{
              background: 'var(--prism-surface)',
              borderColor: 'var(--prism-border-strong)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex items-center justify-between border-b px-4 py-3"
              style={{ borderColor: 'var(--prism-border)' }}
            >
              <div className="flex items-center gap-2">
                <Minimize2 className="h-4 w-4" style={{ color: 'var(--prism-accent)' }} />
                <span className="text-sm font-semibold">会话上下文压缩完成</span>
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-500">
                  释放 {compressResult.savedPercent}%
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCompressResult(null)}
                style={{ color: 'var(--prism-text-dim)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs">
                <div
                  className="rounded-xl border p-2.5"
                  style={{ borderColor: 'var(--prism-border)', background: 'var(--prism-canvas)' }}
                >
                  <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
                    压缩前估算
                  </div>
                  <div className="mt-0.5 font-bold">
                    {formatNumber(compressResult.originalTokens)}
                  </div>
                </div>
                <div
                  className="rounded-xl border p-2.5"
                  style={{ borderColor: 'var(--prism-border)', background: 'var(--prism-canvas)' }}
                >
                  <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
                    压缩后摘要
                  </div>
                  <div className="mt-0.5 font-bold text-emerald-500">
                    {formatNumber(compressResult.compressedTokens)}
                  </div>
                </div>
                <div
                  className="rounded-xl border p-2.5"
                  style={{ borderColor: 'var(--prism-border)', background: 'var(--prism-canvas)' }}
                >
                  <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
                    释放上下文
                  </div>
                  <div className="mt-0.5 font-bold" style={{ color: 'var(--prism-accent)' }}>
                    -{formatNumber(compressResult.savedTokens)}
                  </div>
                </div>
              </div>
              <div
                className="rounded-xl border p-3.5"
                style={{ borderColor: 'var(--prism-border)', background: 'var(--prism-canvas)' }}
              >
                <MarkdownRenderer content={compressResult.compressedSummary} isDark={isPrismDark} />
              </div>
            </div>
            <div
              className="flex items-center justify-end gap-2 border-t px-4 py-3"
              style={{ borderColor: 'var(--prism-border)' }}
            >
              <button
                type="button"
                onClick={() => setCompressResult(null)}
                className="rounded-xl border px-3.5 py-1.5 text-xs"
                style={{ borderColor: 'var(--prism-border-strong)' }}
              >
                关闭
              </button>
              <button
                type="button"
                onClick={() => {
                  setLinkedConv(null);
                  setTurns([]);
                  setPrompt(`${compressResult.compressedSummary}\n\n接下来请帮我：`);
                  if (compressResult.workspace) setWorkspace(compressResult.workspace);
                  setCompressResult(null);
                  notify('已载入压缩摘要到输入框，可开启全新轻量化会话', 'ok');
                }}
                className="rounded-xl px-4 py-1.5 text-xs font-semibold text-white"
                style={{ background: 'var(--prism-accent)' }}
              >
                带摘要开启新会话
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
