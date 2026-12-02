import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  History,
  Link2,
  Loader2,
  MessageSquare,
  Minimize2,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Shield,
  Sparkles,
  Square,
  Terminal,
  Unlink,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderPickerModal } from '../components/FolderPickerModal';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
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

interface OfficialSnapshot {
  installed: boolean;
  version: string | null;
  binaryPath: string;
  activeModel: string;
  activeModelMeta: OfficialModelInfo;
  defaultWorkspace: string;
  models: {
    source: 'official' | 'fallback';
    fetchedAt: string;
    models: OfficialModelInfo[];
    error?: string;
  };
  quota: {
    source: 'official' | 'unavailable';
    fetchedAt: string;
    description: string;
    groups: OfficialQuotaGroup[];
    error?: string;
  };
  telemetry: {
    today?: {
      date: string;
      inputTokens: number;
      outputTokens: number;
      thinkingTokens: number;
      cacheReadTokens: number;
      totalTokens: number;
      tasks: number;
      successTasks: number;
    };
    lifetime?: {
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
      recentSeries?: Array<{
        taskId: string;
        tokPerSec: number;
        totalTokens: number;
        outputTokens: number;
        status: string;
      }>;
    };
  };
  fromCache?: boolean;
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

interface ProcessStep {
  stepIndex: number;
  stepType: string;
  state: string;
  toolName?: string;
  toolParameters?: Record<string, unknown>;
  toolOutput?: string;
  thinkingTokens?: number;
  durationSeconds?: number;
}

interface TaskDetail extends TaskSummary {
  promptFull?: string;
  stdout: string;
  thinking?: string;
  stderr: string;
  steps?: ProcessStep[];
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
  steps: ProcessStep[];
  isHistory?: boolean;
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
  if (days > 0) return { countdown: `${days}d ${hours}h`, exact };
  if (hours > 0) return { countdown: `${hours}h ${mins}m`, exact };
  return { countdown: `${Math.max(1, mins)}m`, exact };
}

function formatRelTime(iso: string): string {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return iso;
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d`;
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

function summarizeToolTarget(step: ProcessStep): string {
  const params = step.toolParameters;
  if (!params) return '';
  const candidate =
    params.CommandLine ??
    params.command ??
    params.AbsolutePath ??
    params.TargetFile ??
    params.path ??
    params.DirectoryPath ??
    params.Query ??
    params.SearchPath ??
    params.Url;
  if (typeof candidate === 'string' && candidate.trim()) {
    return candidate.trim().slice(0, 96);
  }
  const firstKey = Object.keys(params)[0];
  if (firstKey && typeof params[firstKey] === 'string') {
    return String(params[firstKey]).slice(0, 80);
  }
  return '';
}

/** Obsidian Prism 512K 浅水上下文玻璃瓶（置入底部输入器旁，与 obsidian-prism 布局对齐） */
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
  const clamped = Math.max(5, Math.min(100, percent));
  const fillColor = percent >= 80 ? '#f43f5e' : percent >= 50 ? '#f59e0b' : 'var(--prism-accent)';
  const fillHeight = Math.round((clamped / 100) * 18);
  const fillY = 22 - fillHeight;

  return (
    <button
      type="button"
      onClick={onClick}
      title={`512K 上下文占用 ${percent}% (${formatNumber(usedTokens)} / ${formatNumber(contextWindow)}) — 点击查看详情或压缩`}
      className="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] transition hover:opacity-90"
      style={{
        borderColor: 'var(--prism-border-strong)',
        background: 'var(--prism-surface-2)',
        color: 'var(--prism-text)',
      }}
    >
      <svg width="13" height="20" viewBox="0 0 18 26" className="shrink-0">
        <defs>
          <clipPath id="prism-vial-clip">
            <rect x="3" y="4" width="12" height="18" rx="5" />
          </clipPath>
        </defs>
        <rect
          x="3"
          y="4"
          width="12"
          height="18"
          rx="5"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.3"
          strokeWidth="1.5"
        />
        <g clipPath="url(#prism-vial-clip)">
          <rect
            x="3"
            y={fillY}
            width="12"
            height={fillHeight + 2}
            fill={fillColor}
            fillOpacity="0.78"
          />
          <ellipse cx="9" cy={fillY} rx="6" ry="1.3" fill={fillColor} />
        </g>
        <rect x="6" y="1.5" width="6" height="2.2" rx="1" fill="currentColor" fillOpacity="0.35" />
      </svg>
      <span className="font-mono text-[10.5px] font-semibold">{percent.toFixed(1)}%</span>
    </button>
  );
}

/** Obsidian Prism 风格：思考过程 + 工具执行流程轨道 */
function ProcessTimeline({ turn, liveElapsedSec }: { turn: ChatTurn; liveElapsedSec: number }) {
  const isRunning = turn.status === 'running';
  const [timelineOpen, setTimelineOpen] = useState(isRunning);
  const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (isRunning) setTimelineOpen(true);
  }, [isRunning]);

  const toolSteps = turn.steps.filter((s) => s.stepType === 'tool' || s.toolName);
  const thinkingSteps = turn.steps.filter(
    (s) => s.stepType === 'thinking' || (s.thinkingTokens && s.thinkingTokens > 0),
  );
  const totalThinkTokens = Math.max(
    turn.usage.thinkingTokens || 0,
    thinkingSteps.reduce((acc, s) => acc + (s.thinkingTokens || 0), 0),
  );

  const hasProcess =
    isRunning || Boolean(turn.thinking) || toolSteps.length > 0 || totalThinkTokens > 0;
  if (!hasProcess) return null;

  const activeTool = toolSteps.find((s) => s.state === 'ACTIVE');
  const headerLabel = isRunning
    ? activeTool
      ? `正在执行工具 ${activeTool.toolName}…`
      : turn.response
        ? '正在流式生成回复…'
        : `正在深度思考与规划… ${liveElapsedSec.toFixed(1)}s`
    : [
        totalThinkTokens > 0 ? `思考 ${formatNumber(totalThinkTokens)} tok` : null,
        toolSteps.length > 0 ? `${toolSteps.length} 次工具调用` : null,
        turn.ttftMs ? `首字 ${(turn.ttftMs / 1000).toFixed(1)}s` : null,
      ]
        .filter(Boolean)
        .join(' · ') || '执行流程';

  return (
    <div
      className="mb-3 overflow-hidden rounded-xl border"
      style={{
        borderColor: isRunning ? 'var(--prism-accent)' : 'var(--prism-border)',
        background: 'var(--prism-canvas)',
      }}
    >
      <button
        type="button"
        onClick={() => setTimelineOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11.5px] transition hover:opacity-90"
        style={{ color: 'var(--prism-text-muted)' }}
      >
        <span className="flex items-center gap-2 font-medium">
          {isRunning ? (
            <Loader2
              className="h-3.5 w-3.5 animate-spin"
              style={{ color: 'var(--prism-accent)' }}
            />
          ) : (
            <Brain className="h-3.5 w-3.5" style={{ color: 'var(--prism-accent)' }} />
          )}
          <span style={{ color: isRunning ? 'var(--prism-text)' : 'var(--prism-text-muted)' }}>
            {headerLabel}
          </span>
        </span>
        <span className="flex items-center gap-1.5 text-[10.5px]">
          {turn.tokensPerSec > 0 && isRunning && (
            <span
              className="rounded px-1.5 py-0.5 font-mono"
              style={{ background: 'var(--prism-accent-soft)', color: 'var(--prism-accent)' }}
            >
              {turn.tokensPerSec} tok/s
            </span>
          )}
          {timelineOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </span>
      </button>

      {timelineOpen && (
        <div
          className="space-y-2 border-t px-3 py-2.5 text-xs"
          style={{ borderColor: 'var(--prism-border)' }}
        >
          {/* Thinking / Planning Step */}
          {(isRunning && !turn.response && toolSteps.length === 0) ||
          turn.thinking ||
          totalThinkTokens > 0 ? (
            <div className="flex items-start gap-2.5">
              <div
                className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md"
                style={{
                  background: 'var(--prism-accent-soft)',
                  color: 'var(--prism-accent)',
                }}
              >
                <Brain className="h-3 w-3" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium" style={{ color: 'var(--prism-text)' }}>
                    思考与推理规划
                  </span>
                  <span
                    className="font-mono text-[10.5px]"
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    {totalThinkTokens > 0
                      ? `${formatNumber(totalThinkTokens)} tokens`
                      : `${liveElapsedSec.toFixed(1)}s`}
                  </span>
                </div>
                {turn.thinking && (
                  <div
                    className="mt-1.5 max-h-48 overflow-y-auto rounded-lg border px-2.5 py-2 text-[11.5px] leading-relaxed whitespace-pre-wrap"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-surface)',
                      color: 'var(--prism-text-muted)',
                    }}
                  >
                    {turn.thinking}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* Tool / Command / File-Change Strips (Obsidian Prism Single-Frame Strips) */}
          {toolSteps.map((step) => {
            const isStepActive = step.state === 'ACTIVE';
            const target = summarizeToolTarget(step);
            const isExpanded = Boolean(expandedSteps[step.stepIndex]);
            const isCmd = step.toolName?.includes('command') || step.toolName?.includes('terminal');
            const isFile =
              step.toolName?.includes('file') ||
              step.toolName?.includes('dir') ||
              step.toolName?.includes('grep');
            const Icon = isCmd ? Terminal : isFile ? FileCode2 : Wrench;

            return (
              <div
                key={`step-${step.stepIndex}`}
                className="overflow-hidden rounded-lg border"
                style={{
                  borderColor: isStepActive ? 'var(--prism-accent)' : 'var(--prism-border)',
                  background: 'var(--prism-surface)',
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    setExpandedSteps((prev) => ({
                      ...prev,
                      [step.stepIndex]: !prev[step.stepIndex],
                    }))
                  }
                  className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] transition hover:opacity-90"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {isStepActive ? (
                      <Loader2
                        className="h-3 w-3 shrink-0 animate-spin"
                        style={{ color: 'var(--prism-accent)' }}
                      />
                    ) : (
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />
                    )}
                    <Icon className="h-3 w-3 shrink-0" style={{ color: 'var(--prism-text-dim)' }} />
                    <span
                      className="shrink-0 font-mono font-semibold"
                      style={{ color: 'var(--prism-text)' }}
                    >
                      {step.toolName || step.stepType}
                    </span>
                    {target && (
                      <span
                        className="truncate font-mono text-[10.5px]"
                        style={{ color: 'var(--prism-text-dim)' }}
                      >
                        {target}
                      </span>
                    )}
                  </div>
                  <div
                    className="flex shrink-0 items-center gap-1.5 font-mono text-[10px]"
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    {typeof step.durationSeconds === 'number' && (
                      <span>{step.durationSeconds.toFixed(2)}s</span>
                    )}
                    {(step.toolParameters || step.toolOutput) &&
                      (isExpanded ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      ))}
                  </div>
                </button>

                {isExpanded && (step.toolParameters || step.toolOutput) && (
                  <div
                    className="space-y-2 border-t p-2.5 font-mono text-[11px]"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-code-bg)',
                      color: '#cbd5e1',
                    }}
                  >
                    {step.toolParameters && (
                      <div>
                        <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-400">
                          参数
                        </div>
                        <pre className="m-0 max-h-36 overflow-auto whitespace-pre-wrap text-[11px] text-indigo-200">
                          {JSON.stringify(step.toolParameters, null, 2)}
                        </pre>
                      </div>
                    )}
                    {step.toolOutput && (
                      <div>
                        <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-400">
                          执行输出
                        </div>
                        <pre className="m-0 max-h-52 overflow-auto whitespace-pre-wrap text-[11px] text-slate-200">
                          {step.toolOutput}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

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

  const [official, setOfficial] = useState<OfficialSnapshot | null>(null);
  const [refreshingOfficial, setRefreshingOfficial] = useState(false);
  const [switchingModel, setSwitchingModel] = useState(false);
  const [updatingCli, setUpdatingCli] = useState(false);

  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [convSearch, setConvSearch] = useState('');
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [leftTab, setLeftTab] = useState<'conversations' | 'history'>('conversations');

  const [linkedConv, setLinkedConv] = useState<ConversationItem | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [streamStartMs, setStreamStartMs] = useState<number>(0);
  const [liveElapsedSec, setLiveElapsedSec] = useState<number>(0);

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

  // Popovers, Sidebar & Modals
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('geminidesk_prism_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [vialPopoverOpen, setVialPopoverOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const modelPickerRef = useRef<HTMLDivElement | null>(null);
  const vialRef = useRef<HTMLDivElement | null>(null);
  const statsRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef<HTMLDivElement | null>(null);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('geminidesk_prism_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Close popovers cleanly on outside click or Esc (never on clicking inside!)
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (modelPickerOpen && modelPickerRef.current && !modelPickerRef.current.contains(target)) {
        setModelPickerOpen(false);
      }
      if (vialPopoverOpen && vialRef.current && !vialRef.current.contains(target)) {
        setVialPopoverOpen(false);
      }
      if (statsOpen && statsRef.current && !statsRef.current.contains(target)) {
        setStatsOpen(false);
      }
      if (themeMenuOpen && themeRef.current && !themeRef.current.contains(target)) {
        setThemeMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModelPickerOpen(false);
        setVialPopoverOpen(false);
        setStatsOpen(false);
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [modelPickerOpen, vialPopoverOpen, statsOpen, themeMenuOpen]);

  const recentWorkspaces = useMemo(() => {
    const set = new Set<string>();
    if (workspace) set.add(workspace);
    if (official?.defaultWorkspace) set.add(official.defaultWorkspace);
    for (const c of conversations) {
      if (c.workspace) set.add(c.workspace);
    }
    for (const r of config?.allowedRoots || []) {
      if (r && r !== '/') set.add(r);
    }
    return Array.from(set);
  }, [workspace, official, conversations, config]);
  const [compressingId, setCompressingId] = useState<string | null>(null);
  const [compressResult, setCompressResult] = useState<CompressResult | null>(null);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);

  // Live clock for quota countdowns
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Live elapsed timer during streaming
  useEffect(() => {
    if (!streaming || !streamStartMs) return;
    const timer = setInterval(() => {
      setLiveElapsedSec((Date.now() - streamStartMs) / 1000);
    }, 200);
    return () => clearInterval(timer);
  }, [streaming, streamStartMs]);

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

  // 1. Fast non-blocking conversations loader (< 45ms)
  const loadConversations = useCallback(async () => {
    setLoadingConvs(true);
    try {
      const res = await apiFetch<{ ok: true; conversations: ConversationItem[] }>(
        '/api/antigravity/conversations?limit=50',
      );
      setConversations(res.conversations || []);
    } catch {
      // fallback via MCP tool if needed
      const fallback = await callTool<{ conversations: ConversationItem[] }>(
        'antigravity_list_conversations',
        { limit: 50 },
      ).catch(() => ({ conversations: [] }));
      setConversations(fallback.conversations || []);
    } finally {
      setLoadingConvs(false);
    }
  }, []);

  // 2. Fast in-memory task history loader (< 10ms)
  const loadTasks = useCallback(async () => {
    const res = await callTool<{ tasks: TaskSummary[] }>('antigravity_list_tasks', {
      limit: 40,
    }).catch(() => ({ tasks: [] }));
    setTasks(res.tasks || []);
  }, []);

  // 3. Official models & quota loader (instant disk cache first, then background live sync)
  const loadOfficial = useCallback(
    async (mode: 'cached' | 'background' | 'force') => {
      if (mode === 'force') setRefreshingOfficial(true);
      try {
        const query = mode === 'cached' ? '?cached=1' : mode === 'force' ? '?refresh=1' : '';
        const snap = await apiFetch<{ ok: true } & OfficialSnapshot>(
          `/api/antigravity/official${query}`,
        );
        setOfficial(snap);
        if (snap.defaultWorkspace) {
          setWorkspace((prev) => prev || snap.defaultWorkspace);
        }
        if (mode === 'force') {
          notify('已同步官方模型列表与实时额度', 'ok');
        }
      } catch (err) {
        if (mode === 'force') notify((err as Error).message, 'err');
      } finally {
        if (mode === 'force') setRefreshingOfficial(false);
      }
    },
    [notify],
  );

  // Instant progressive mount: conversations + tasks + cached official load in < 80ms!
  useEffect(() => {
    void loadConversations();
    void loadTasks();
    void loadOfficial('cached').then(() => {
      void loadOfficial('background');
    });
  }, [loadConversations, loadTasks, loadOfficial]);

  useEffect(() => {
    if (streaming) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [turns, streaming]);

  // Clicking a historical conversation immediately loads its full multi-turn messages!
  const handleSelectConversation = async (conv: ConversationItem) => {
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
        model: official?.activeModel || 'Antigravity',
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
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
      }, 60);
    } catch (err) {
      notify(`读取历史会话失败：${(err as Error).message}`, 'err');
      setTurns([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleSwitchModel = async (modelId: string) => {
    if (!modelId || modelId === official?.activeModel) return;
    setSwitchingModel(true);
    try {
      await callTool('antigravity_switch_model', { model: modelId, saveToFile: true });
      setOfficial((prev) => (prev ? { ...prev, activeModel: modelId } : prev));
      const freshCfg = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config').catch(
        () => null,
      );
      if (freshCfg?.config && onConfigUpdated) {
        onConfigUpdated(freshCfg.config);
      }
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
      }>('antigravity_update', {});
      notify(
        res.updated
          ? `CLI 已更新：${res.versionBefore} → ${res.versionAfter}`
          : `当前已是最新版本 (${res.versionAfter || res.versionBefore || 'agy'})`,
        'ok',
      );
      void loadOfficial('force');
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
    notify('已停止生成', 'info');
  };

  const handleSend = async (overridePrompt?: string) => {
    const text = (overridePrompt ?? prompt).trim();
    if (!text || streaming) return;

    if (!overridePrompt) setPrompt('');

    const turnId = `live_${Date.now()}`;
    const currentModel = official?.activeModel || official?.models?.models?.[0]?.id || 'default';
    const currentWorkspace = workspace.trim() || official?.defaultWorkspace || '';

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
                contextWindow: official?.activeModelMeta?.contextWindow || 512_000,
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
      void loadConversations();
      void loadTasks();
      void loadOfficial('background');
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

  const officialBuckets = useMemo(() => {
    const list: Array<OfficialQuotaBucket & { groupName: string }> = [];
    for (const g of official?.quota?.groups || []) {
      for (const b of g.buckets || []) {
        list.push({ ...b, groupName: g.name });
      }
    }
    return list;
  }, [official]);

  const activeContextInfo = useMemo(() => {
    const cw = official?.activeModelMeta?.contextWindow || 512_000;
    const latestTurnTokens = turns.length > 0 ? turns[turns.length - 1].usage.totalTokens : 0;
    const used = Math.max(linkedConv?.estimatedTotalTokens || 0, latestTurnTokens);
    const pct = Math.min(100, Number(((used / Math.max(10_000, cw)) * 100).toFixed(1)));
    return { used, cw, pct };
  }, [linkedConv, turns, official]);

  const EFFORT_ORDER = ['Low', 'Medium', 'High', 'XHigh', 'Max'];

  const modelFamilies = useMemo(() => {
    const list = official?.models?.models || [];
    const map = new Map<
      string,
      {
        family: string;
        provider: string;
        contextWindow: number;
        variants: OfficialModelInfo[];
      }
    >();
    for (const m of list) {
      const key = m.family || m.label;
      const group = map.get(key) ?? {
        family: key,
        provider: m.provider,
        contextWindow: m.contextWindow,
        variants: [],
      };
      group.variants.push(m);
      map.set(key, group);
    }
    return Array.from(map.values()).map((g) => ({
      ...g,
      variants: [...g.variants].sort(
        (a, b) =>
          (EFFORT_ORDER.indexOf(a.effort) === -1 ? 99 : EFFORT_ORDER.indexOf(a.effort)) -
          (EFFORT_ORDER.indexOf(b.effort) === -1 ? 99 : EFFORT_ORDER.indexOf(b.effort)),
      ),
    }));
  }, [official]);

  const activeModelObj = useMemo(() => {
    const list = official?.models?.models || [];
    return (
      list.find((m) => m.id === official?.activeModel) ??
      official?.activeModelMeta ??
      list[0] ??
      null
    );
  }, [official]);

  const activeFamilyGroup = useMemo(() => {
    if (!activeModelObj) return modelFamilies[0] ?? null;
    return (
      modelFamilies.find((g) => g.variants.some((v) => v.id === activeModelObj.id)) ??
      modelFamilies[0] ??
      null
    );
  }, [modelFamilies, activeModelObj]);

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
      {/* Subtle Top Optical Rim Glow */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-24"
        style={{ background: 'var(--prism-glow)' }}
      />

      {/* =====================================================================
          1. COMPACT OBSIDIAN PRISM TOP BAR (Model Picker + Inline Official Quotas + Theme)
         ===================================================================== */}
      <header
        className="relative z-20 flex flex-wrap items-center justify-between gap-2.5 border-b px-3.5 py-2 backdrop-blur-md"
        style={{
          borderColor: 'var(--prism-border)',
          background: 'color-mix(in srgb, var(--prism-surface) 90%, transparent)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          {/* Sidebar Collapse Toggle */}
          <button
            type="button"
            onClick={toggleSidebar}
            className="hidden h-7 w-7 items-center justify-center rounded-lg border transition hover:opacity-90 md:inline-flex"
            style={{
              borderColor: 'var(--prism-border-strong)',
              background: 'var(--prism-surface-2)',
              color: 'var(--prism-text-muted)',
            }}
            title={sidebarCollapsed ? '展开侧边会话历史' : '收起侧边会话历史'}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-3.5 w-3.5" />
            ) : (
              <PanelLeftClose className="h-3.5 w-3.5" />
            )}
          </button>

          {/* Brand Crest + Live CLI Status */}
          <div className="flex items-center gap-2">
            <span
              className="flex h-6 w-6 items-center justify-center rounded-lg border"
              style={{
                borderColor: 'var(--prism-border-strong)',
                background: 'var(--prism-accent-soft)',
                color: 'var(--prism-accent)',
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <span className="text-xs font-semibold tracking-tight">Antigravity</span>
            {official?.version && (
              <span
                className="hidden rounded px-1.5 py-0.5 font-mono text-[10px] sm:inline"
                style={{ background: 'var(--prism-surface-2)', color: 'var(--prism-text-dim)' }}
              >
                {official.version}
              </span>
            )}
          </div>

          {/* Inline Official Quota Pills (5h + Weekly + Reset Countdown, Zero Bloat) */}
          <div className="flex flex-wrap items-center gap-1.5">
            {officialBuckets.slice(0, 2).map((b) => {
              const { countdown, exact } = formatResetCountdown(b.resetTime, nowMs);
              const tone = getBucketTone(b.remainingPercent);
              const label = b.window === '5h' || b.id.includes('5h') ? '5h' : '周额度';
              return (
                <div
                  key={b.id}
                  title={`${b.groupName} · ${b.name} · 剩余 ${b.remainingPercent.toFixed(1)}% · ${countdown}后重置 (${exact})`}
                  className="inline-flex h-7 items-center gap-2 rounded-lg border px-2.5 text-[11px]"
                  style={{
                    borderColor: 'var(--prism-border)',
                    background: 'var(--prism-surface-2)',
                  }}
                >
                  <span style={{ color: 'var(--prism-text-dim)' }}>{label}</span>
                  <div
                    className="h-1.5 w-12 overflow-hidden rounded-full"
                    style={{ background: 'var(--prism-canvas)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${Math.max(3, b.remainingPercent)}%`, background: tone }}
                    />
                  </div>
                  <span className="font-mono font-semibold" style={{ color: tone }}>
                    {b.remainingPercent.toFixed(0)}%
                  </span>
                  <span
                    className="hidden items-center gap-0.5 font-mono text-[10px] xl:inline-flex"
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    <Clock className="h-2.5 w-2.5" />
                    {countdown}
                  </span>
                </div>
              );
            })}
            {official?.telemetry?.speed?.currentTokPerSec ? (
              <div
                className="hidden h-7 items-center gap-1 rounded-lg border px-2 font-mono text-[10.5px] 2xl:inline-flex"
                style={{
                  borderColor: 'var(--prism-border)',
                  background: 'var(--prism-surface-2)',
                  color: 'var(--prism-text-muted)',
                }}
                title="最近任务输出速度"
              >
                <Activity className="h-3 w-3" style={{ color: 'var(--prism-accent)' }} />
                {official.telemetry.speed.currentTokPerSec} tok/s
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Obsidian Prism Telemetry & Usage Stats Popover */}
          <div ref={statsRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setStatsOpen((o) => !o);
                setThemeMenuOpen(false);
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition hover:opacity-90"
              style={{
                borderColor: statsOpen ? 'var(--prism-accent)' : 'var(--prism-border-strong)',
                background: statsOpen ? 'var(--prism-accent-soft)' : 'var(--prism-surface-2)',
                color: statsOpen ? 'var(--prism-accent)' : 'var(--prism-text)',
              }}
              title="查看额度、输出速度、TTFT 与会话统计"
            >
              <BarChart3 className="h-3 w-3" style={{ color: 'var(--prism-accent)' }} />
              <span className="hidden sm:inline">统计</span>
            </button>

            {statsOpen && (
              <div
                className="prism-popover-enter absolute right-0 top-8 z-50 w-84 rounded-2xl border p-3.5 shadow-2xl backdrop-blur-xl"
                style={{
                  background: 'var(--prism-surface)',
                  borderColor: 'var(--prism-border-strong)',
                  boxShadow: 'var(--prism-shadow)',
                }}
              >
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-xs font-semibold">Antigravity 遥测与额度统计</span>
                  <button
                    type="button"
                    onClick={() => setStatsOpen(false)}
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Official Quota Buckets */}
                {officialBuckets.length > 0 && (
                  <div
                    className="mb-2.5 space-y-2 rounded-xl border p-2.5"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-canvas)',
                    }}
                  >
                    <div
                      className="text-[10.5px] font-medium"
                      style={{ color: 'var(--prism-text-dim)' }}
                    >
                      官方额度池（实时重置倒计时）
                    </div>
                    {officialBuckets.map((b) => {
                      const { countdown, exact } = formatResetCountdown(b.resetTime, nowMs);
                      const tone = getBucketTone(b.remainingPercent);
                      return (
                        <div key={b.id} className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span>{b.window === '5h' ? '5 小时窗口' : '每周窗口'}</span>
                            <span className="font-mono font-semibold" style={{ color: tone }}>
                              {b.remainingPercent.toFixed(1)}% · {countdown} ({exact})
                            </span>
                          </div>
                          <div
                            className="h-1.5 w-full overflow-hidden rounded-full"
                            style={{ background: 'var(--prism-surface-2)' }}
                          >
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.max(3, b.remainingPercent)}%`,
                                background: tone,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Throughput & Latency KPI Grid */}
                <div className="mb-2.5 grid grid-cols-3 gap-1.5 text-center font-mono">
                  <div
                    className="rounded-xl border p-2"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-canvas)',
                    }}
                  >
                    <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
                      平均速度
                    </div>
                    <div
                      className="mt-0.5 text-xs font-bold"
                      style={{ color: 'var(--prism-accent)' }}
                    >
                      {official?.telemetry?.speed?.avgTokPerSec || 0} tok/s
                    </div>
                  </div>
                  <div
                    className="rounded-xl border p-2"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-canvas)',
                    }}
                  >
                    <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
                      峰值速度
                    </div>
                    <div className="mt-0.5 text-xs font-bold">
                      {official?.telemetry?.speed?.peakTokPerSec || 0} tok/s
                    </div>
                  </div>
                  <div
                    className="rounded-xl border p-2"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-canvas)',
                    }}
                  >
                    <div className="text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
                      平均 TTFT
                    </div>
                    <div className="mt-0.5 text-xs font-bold">
                      {official?.telemetry?.speed?.avgTtftMs
                        ? `${(official.telemetry.speed.avgTtftMs / 1000).toFixed(2)}s`
                        : '—'}
                    </div>
                  </div>
                </div>

                {/* Speed Sparkline + Token Summary */}
                <div
                  className="space-y-2 rounded-xl border p-2.5 text-[11px]"
                  style={{ borderColor: 'var(--prism-border)', background: 'var(--prism-canvas)' }}
                >
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--prism-text-dim)' }}>近期输出速度曲线</span>
                    <span className="font-mono text-[10.5px]">
                      本地会话 {conversations.length} 个 · 累计任务{' '}
                      {official?.telemetry?.lifetime?.tasks || 0} 次
                    </span>
                  </div>
                  <div className="flex h-8 items-end gap-1">
                    {(official?.telemetry?.speed?.recentSeries || []).slice(-14).map((pt, idx) => {
                      const peak = Math.max(10, official?.telemetry?.speed?.peakTokPerSec || 10);
                      const h = Math.max(14, Math.round((pt.tokPerSec / peak) * 100));
                      return (
                        <div
                          key={`${pt.taskId}-${idx}`}
                          className="flex-1 rounded-sm"
                          style={{
                            height: `${h}%`,
                            background: 'var(--prism-accent)',
                            opacity: 0.4 + (idx / 16) * 0.6,
                          }}
                          title={`${pt.tokPerSec} tok/s · ${formatNumber(pt.totalTokens)} tok`}
                        />
                      );
                    })}
                    {!(official?.telemetry?.speed?.recentSeries || []).length && (
                      <div
                        className="flex h-full w-full items-center justify-center text-[10.5px]"
                        style={{ color: 'var(--prism-text-dim)' }}
                      >
                        发送对话后自动记录实时吞吐曲线
                      </div>
                    )}
                  </div>
                  <div
                    className="flex items-center justify-between border-t pt-2 font-mono text-[10.5px]"
                    style={{ borderColor: 'var(--prism-border)', color: 'var(--prism-text-muted)' }}
                  >
                    <span>输入 {formatNumber(official?.telemetry?.today?.inputTokens || 0)}</span>
                    <span>输出 {formatNumber(official?.telemetry?.today?.outputTokens || 0)}</span>
                    <span>
                      思考 {formatNumber(official?.telemetry?.today?.thinkingTokens || 0)}
                    </span>
                    <span style={{ color: '#10b981' }}>
                      缓存 {formatNumber(official?.telemetry?.today?.cacheReadTokens || 0)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 4-Palette Obsidian Prism Switcher */}
          <div ref={themeRef} className="relative">
            <button
              type="button"
              onClick={() => setThemeMenuOpen((o) => !o)}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition hover:opacity-90"
              style={{
                borderColor: 'var(--prism-border-strong)',
                background: 'var(--prism-surface-2)',
                color: 'var(--prism-text)',
              }}
              title="切换 Obsidian Prism 光学配色"
            >
              <Palette className="h-3 w-3" style={{ color: 'var(--prism-accent)' }} />
              <span className="hidden sm:inline">
                {PRISM_THEMES.find((t) => t.key === prismTheme)?.label}
              </span>
            </button>
            {themeMenuOpen && (
              <div
                className="absolute right-0 top-8 z-40 w-44 rounded-xl border p-1.5 shadow-2xl"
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
            onClick={() => {
              void loadConversations();
              void loadOfficial('force');
            }}
            disabled={refreshingOfficial}
            className="inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition hover:opacity-90 disabled:opacity-50"
            style={{
              borderColor: 'var(--prism-border-strong)',
              background: 'var(--prism-surface-2)',
              color: 'var(--prism-text)',
            }}
            title="刷新官方模型、额度与会话列表"
          >
            <RefreshCw className={`h-3 w-3 ${refreshingOfficial ? 'animate-spin' : ''}`} />
            <span className="hidden md:inline">同步</span>
          </button>

          <button
            type="button"
            onClick={() => void handleUpdateCli()}
            disabled={updatingCli || (official ? !official.installed : false)}
            className="inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition hover:opacity-90 disabled:opacity-50"
            style={{
              borderColor: 'var(--prism-border-strong)',
              background: 'var(--prism-surface-2)',
              color: 'var(--prism-text)',
            }}
            title="运行 agy update 检查并更新 CLI"
          >
            {updatingCli ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Download className="h-3 w-3" />
            )}
            <span className="hidden lg:inline">更新 CLI</span>
          </button>
        </div>
      </header>

      {/* Disabled Warning */}
      {(disabled || (official && !official.installed)) && (
        <div className="relative z-10 flex items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-400">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>
              {disabled
                ? 'Antigravity 协同模块尚未启用，请前往「软件配置」开启。'
                : '未检测到 agy 命令，请先安装 Antigravity CLI 或在「软件配置」中指定路径。'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onJumpView('config')}
            className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 px-2 py-0.5 text-[11px] font-medium hover:bg-amber-500/15"
          >
            前往配置 <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* =====================================================================
          2. MAIN OBSIDIAN PRISM SPLIT WORKSPACE (Left Rail + Editorial Stream)
         ===================================================================== */}
      <div className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
        {/* Left Smoked Obsidian Rail (Collapsible with Obsidian Prism Spring Curve) */}
        <aside
          className={`prism-sidebar-transition hidden shrink-0 flex-col border-r md:flex ${
            sidebarCollapsed
              ? 'w-0 overflow-hidden border-r-0 opacity-0'
              : 'w-68 opacity-100 xl:w-76'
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
              <div className="p-2 pb-1">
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
                        onClick={() => void handleSelectConversation(c)}
                        className="group relative cursor-pointer rounded-xl border px-2.5 py-2 transition"
                        style={{
                          borderColor: isLinked ? 'var(--prism-accent)' : 'transparent',
                          background: isLinked ? 'var(--prism-accent-soft)' : 'transparent',
                        }}
                      >
                        {/* Obsidian Prism Chapter Tick */}
                        {isLinked && (
                          <span
                            className="absolute left-0 top-2.5 bottom-2.5 w-0.5 rounded-full"
                            style={{ background: 'var(--prism-accent)' }}
                          />
                        )}
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-[12px] font-medium">{c.title}</span>
                          <span
                            className="shrink-0 font-mono text-[10px]"
                            style={{ color: 'var(--prism-text-dim)' }}
                          >
                            {formatRelTime(c.lastModifiedTime)}
                          </span>
                        </div>
                        <div
                          className="mt-1 flex items-center justify-between gap-1.5 text-[10.5px]"
                          style={{ color: 'var(--prism-text-dim)' }}
                        >
                          <span className="truncate font-mono">
                            {c.workspace ? c.workspace.split('/').pop() : '默认'} · {c.stepCount}步
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleCompressConversation(c.id, false);
                            }}
                            disabled={compressingId === c.id}
                            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] opacity-0 transition group-hover:opacity-100"
                            style={{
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
                        </div>
                        <div
                          className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full"
                          style={{ background: 'var(--prism-surface-2)' }}
                        >
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(2, c.occupancyPercent)}%`,
                              background: occTone,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
                {!loadingConvs && !filteredConversations.length && (
                  <div
                    className="py-10 text-center text-xs"
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    暂无匹配的本地会话
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 space-y-1 overflow-y-auto p-2">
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
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span
                      className="flex items-center gap-1.5 font-mono"
                      style={{ color: 'var(--prism-text-muted)' }}
                    >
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
                      {t.model}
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
                    className="mt-1 flex items-center justify-between font-mono text-[10px]"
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
                  暂无本次启动后的任务记录
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Right Editorial Conversation Canvas */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Minimal Linked Conversation Strip */}
          {linkedConv && (
            <div
              className="flex items-center justify-between gap-2 border-b px-4 py-1.5 text-xs"
              style={{
                borderColor: 'var(--prism-border)',
                background: 'color-mix(in srgb, var(--prism-surface) 75%, transparent)',
              }}
            >
              <div className="flex min-w-0 items-center gap-2">
                <Link2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--prism-accent)' }} />
                <span className="truncate font-medium">{linkedConv.title}</span>
                <span
                  className="hidden rounded px-1.5 py-0.5 font-mono text-[10px] sm:inline"
                  style={{ background: 'var(--prism-surface-2)', color: 'var(--prism-text-dim)' }}
                >
                  {linkedConv.id.slice(0, 8)}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCompressConversation(linkedConv.id, false)}
                  disabled={compressingId === linkedConv.id}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:opacity-80"
                  style={{ color: 'var(--prism-text-muted)' }}
                >
                  <Minimize2 className="h-3 w-3" />
                  压缩
                </button>
                <button
                  type="button"
                  onClick={handleStartNewConversation}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:opacity-80"
                  style={{ color: 'var(--prism-text-dim)' }}
                >
                  <Unlink className="h-3 w-3" />
                  新对话
                </button>
              </div>
            </div>
          )}

          {/* Centered Scrollable Message Stream (Obsidian Prism Editorial Measure, Zero Horizontal Overflow) */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-6">
            {loadingHistory ? (
              <div
                className="flex h-full items-center justify-center gap-2 text-xs"
                style={{ color: 'var(--prism-text-muted)' }}
              >
                <Loader2
                  className="h-4 w-4 animate-spin"
                  style={{ color: 'var(--prism-accent)' }}
                />
                正在读取历史会话消息…
              </div>
            ) : turns.length === 0 ? (
              /* Clean Minimal Obsidian Prism Empty State */
              <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center text-center">
                <div
                  className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-2xl border"
                  style={{
                    borderColor: 'var(--prism-border-strong)',
                    background: 'var(--prism-accent-soft)',
                    color: 'var(--prism-accent)',
                  }}
                >
                  <Sparkles className="h-5 w-5" />
                </div>
                <div className="text-sm font-semibold tracking-tight">
                  Antigravity · {activeModelObj?.label || official?.activeModel || '已就绪'}
                </div>
                <p
                  className="mt-1.5 text-xs leading-relaxed"
                  style={{ color: 'var(--prism-text-dim)' }}
                >
                  选择左侧历史会话回放并续聊，或点击下方指定工作区文件夹后直接输入指令
                </p>
                <button
                  type="button"
                  onClick={() => setFolderPickerOpen(true)}
                  className="mt-3.5 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11.5px] transition hover:opacity-90"
                  style={{
                    borderColor: 'var(--prism-border-strong)',
                    background: 'var(--prism-surface)',
                    color: 'var(--prism-text-muted)',
                  }}
                >
                  <FolderOpen className="h-3.5 w-3.5" style={{ color: 'var(--prism-accent)' }} />
                  <span className="max-w-[320px] truncate">
                    {workspace || '选择新对话打开的文件夹…'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="mx-auto max-w-[820px] min-w-0 space-y-5">
                {turns.map((turn) => {
                  const isRunning = turn.status === 'running';
                  return (
                    <div key={turn.id} className="min-w-0 space-y-2.5">
                      {/* Right-Aligned Compact Smoked Obsidian User Bubble */}
                      <div className="flex justify-end">
                        <div
                          className="max-w-[82%] min-w-0 rounded-2xl rounded-tr-sm border px-4 py-2.5 text-[13.5px] leading-relaxed"
                          style={{
                            background: 'var(--prism-bubble-user)',
                            borderColor: 'var(--prism-border-strong)',
                          }}
                        >
                          <div className="break-words whitespace-pre-wrap">{turn.prompt}</div>
                        </div>
                      </div>

                      {/* Assistant Obsidian Prism Faceted Response Card */}
                      <div
                        className="min-w-0 rounded-2xl border p-4 sm:p-5"
                        style={{
                          background: 'var(--prism-surface)',
                          borderColor: isRunning ? 'var(--prism-accent)' : 'var(--prism-border)',
                        }}
                      >
                        <div
                          className="mb-2.5 flex items-center justify-between gap-2 border-b pb-2 text-[11px]"
                          style={{ borderColor: 'var(--prism-border)' }}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md"
                              style={{
                                background: 'var(--prism-accent-soft)',
                                color: 'var(--prism-accent)',
                              }}
                            >
                              <Bot className="h-3 w-3" />
                            </span>
                            <span className="truncate font-mono font-semibold">
                              {turn.isHistory ? 'Antigravity' : turn.model}
                            </span>
                            {turn.isHistory ? (
                              <span
                                className="rounded px-1.5 py-0.5 text-[10px]"
                                style={{
                                  background: 'var(--prism-surface-2)',
                                  color: 'var(--prism-text-dim)',
                                }}
                              >
                                历史记录
                              </span>
                            ) : isRunning ? (
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]"
                                style={{
                                  background: 'var(--prism-accent-soft)',
                                  color: 'var(--prism-accent)',
                                }}
                              >
                                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                                实时输出
                              </span>
                            ) : null}
                          </div>
                          {!isRunning && turn.response && (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleCopyMarkdown(turn)}
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] transition hover:opacity-80"
                                style={{ color: 'var(--prism-text-dim)' }}
                              >
                                {copiedTurnId === turn.id ? (
                                  <Check className="h-3 w-3 text-emerald-500" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                {copiedTurnId === turn.id ? '已复制' : '复制'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSend(turn.prompt)}
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] transition hover:opacity-80"
                                style={{ color: 'var(--prism-text-dim)' }}
                              >
                                <RotateCcw className="h-3 w-3" />
                                重试
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Thinking & Tool Execution Process Timeline */}
                        <ProcessTimeline turn={turn} liveElapsedSec={liveElapsedSec} />

                        {/* Main Markdown + Mermaid Output */}
                        {turn.response ? (
                          <MarkdownRenderer
                            content={turn.response}
                            isDark={isPrismDark}
                            isStreaming={isRunning}
                          />
                        ) : null}

                        {turn.error && (
                          <div className="mt-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
                            {turn.error}
                          </div>
                        )}

                        {/* Subtle Single-Line Telemetry Footer */}
                        {!turn.isHistory && (!isRunning || turn.usage.totalTokens > 0) && (
                          <div
                            className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2 font-mono text-[10.5px]"
                            style={{
                              borderColor: 'var(--prism-border)',
                              color: 'var(--prism-text-dim)',
                            }}
                          >
                            {turn.usage.totalTokens > 0 && (
                              <>
                                <span>输入 {formatNumber(turn.usage.inputTokens)}</span>
                                <span>输出 {formatNumber(turn.usage.outputTokens)}</span>
                                {turn.usage.thinkingTokens > 0 && (
                                  <span>思考 {formatNumber(turn.usage.thinkingTokens)}</span>
                                )}
                                {turn.usage.cacheReadTokens > 0 && (
                                  <span style={{ color: '#10b981' }}>
                                    缓存 {formatNumber(turn.usage.cacheReadTokens)}
                                  </span>
                                )}
                              </>
                            )}
                            {turn.tokensPerSec > 0 && <span>{turn.tokensPerSec} tok/s</span>}
                            {turn.ttftMs !== null && (
                              <span>TTFT {(turn.ttftMs / 1000).toFixed(2)}s</span>
                            )}
                            {turn.durationMs > 0 && <span>{formatDuration(turn.durationMs)}</span>}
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
              3. OBSIDIAN PRISM COMPOSER CARD (Model Crystal Picker + Effort Slider + Context Vial)
             ================================================================= */}
          <div className="px-4 pb-3.5 pt-1 sm:px-6">
            <div className="prism-composer-card mx-auto max-w-[820px] rounded-2xl transition">
              {showWorkspaceBar && (
                <div
                  className="flex items-center gap-2 border-b px-3.5 py-2 text-xs"
                  style={{ borderColor: 'var(--prism-border)' }}
                >
                  <FolderOpen
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--prism-accent)' }}
                  />
                  <input
                    value={workspace}
                    onChange={(e) => setWorkspace(e.target.value)}
                    placeholder="/path/to/workspace"
                    className="flex-1 bg-transparent font-mono text-xs outline-none"
                    style={{ color: 'var(--prism-text)' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowWorkspaceBar(false)}
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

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
                placeholder="输入指令… 支持 Markdown 文档与 Mermaid 流程图（⌘/Ctrl + Enter 发送）"
                className="w-full resize-none bg-transparent px-4 pt-3 text-[13.5px] leading-relaxed outline-none"
                style={{ color: 'var(--prism-text)' }}
              />

              {/* Obsidian Prism Composer Footer */}
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2"
                style={{ borderColor: 'var(--prism-border)' }}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {/* 1. Obsidian Prism Model Picker + Cut-Crystal Effort Slider Popover */}
                  <div ref={modelPickerRef} className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setModelPickerOpen((o) => !o);
                        setVialPopoverOpen(false);
                      }}
                      disabled={switchingModel}
                      className="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition hover:opacity-90"
                      style={{
                        borderColor: modelPickerOpen
                          ? 'var(--prism-accent)'
                          : 'var(--prism-border-strong)',
                        background: 'var(--prism-surface-2)',
                        color: 'var(--prism-text)',
                      }}
                      title="点击切换官方模型与推理强度"
                    >
                      <Sparkles
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--prism-accent)' }}
                      />
                      <span className="max-w-[150px] truncate">
                        {activeModelObj?.family || activeModelObj?.label || '加载官方模型…'}
                      </span>
                      {activeModelObj?.effort && (
                        <span
                          className="rounded px-1.5 py-0.2 font-mono text-[10px] font-semibold"
                          style={{
                            background: 'var(--prism-accent-soft)',
                            color: 'var(--prism-accent)',
                          }}
                        >
                          {activeModelObj.effort}
                        </span>
                      )}
                      <ChevronDown
                        className={`h-3 w-3 transition-transform duration-200 ${modelPickerOpen ? 'rotate-180' : ''}`}
                        style={{ color: 'var(--prism-text-dim)' }}
                      />
                    </button>

                    {modelPickerOpen && (
                      <div
                        className="prism-popover-enter absolute bottom-9 left-0 z-50 w-80 rounded-2xl border p-3 shadow-2xl backdrop-blur-xl"
                        style={{
                          background: 'var(--prism-surface)',
                          borderColor: 'var(--prism-border-strong)',
                          boxShadow: 'var(--prism-shadow)',
                        }}
                      >
                        <div className="mb-2 flex items-center justify-between">
                          <span
                            className="text-[11px] font-semibold tracking-wide"
                            style={{ color: 'var(--prism-text-muted)' }}
                          >
                            官方模型选择 (
                            {official?.models?.source === 'official' ? 'agy 实时' : '缓存'})
                          </span>
                          <button
                            type="button"
                            onClick={() => setModelPickerOpen(false)}
                            style={{ color: 'var(--prism-text-dim)' }}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {/* Model Family List */}
                        <div className="space-y-1">
                          {modelFamilies.map((fam) => {
                            const isCurrentFamily = activeFamilyGroup?.family === fam.family;
                            const targetVariant =
                              fam.variants.find((v) => v.effort === activeModelObj?.effort) ??
                              fam.variants[Math.min(2, fam.variants.length - 1)] ??
                              fam.variants[0];
                            return (
                              <button
                                key={fam.family}
                                type="button"
                                onClick={() => {
                                  if (targetVariant) void handleSwitchModel(targetVariant.id);
                                }}
                                className="flex w-full items-center justify-between rounded-xl border px-2.5 py-2 text-left transition"
                                style={{
                                  borderColor: isCurrentFamily
                                    ? 'var(--prism-accent)'
                                    : 'var(--prism-border)',
                                  background: isCurrentFamily
                                    ? 'var(--prism-accent-soft)'
                                    : 'var(--prism-canvas)',
                                }}
                              >
                                <div className="flex items-center gap-2">
                                  <span
                                    className="flex h-6 w-6 items-center justify-center rounded-lg"
                                    style={{
                                      background: 'var(--prism-surface-2)',
                                      color: 'var(--prism-accent)',
                                    }}
                                  >
                                    <Sparkles className="h-3.5 w-3.5" />
                                  </span>
                                  <div>
                                    <div className="text-xs font-semibold">{fam.family}</div>
                                    <div
                                      className="font-mono text-[10px]"
                                      style={{ color: 'var(--prism-text-dim)' }}
                                    >
                                      {fam.provider} · {formatNumber(fam.contextWindow)} 上下文
                                    </div>
                                  </div>
                                </div>
                                {isCurrentFamily && (
                                  <Check
                                    className="h-3.5 w-3.5"
                                    style={{ color: 'var(--prism-accent)' }}
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {/* Obsidian Prism Cut-Crystal Effort Slider */}
                        {activeFamilyGroup && activeFamilyGroup.variants.length > 1 && (
                          <div
                            className="mt-3 rounded-xl border p-2.5"
                            style={{
                              borderColor: 'var(--prism-border)',
                              background: 'var(--prism-canvas)',
                            }}
                          >
                            <div className="mb-2 flex items-center justify-between text-[11px]">
                              <span style={{ color: 'var(--prism-text-muted)' }}>
                                推理深度 (Reasoning Effort)
                              </span>
                              <span
                                className="font-mono font-semibold"
                                style={{ color: 'var(--prism-accent)' }}
                              >
                                {activeModelObj?.effort || 'High'}
                              </span>
                            </div>

                            {(() => {
                              const variants = activeFamilyGroup.variants;
                              const activeIdx = Math.max(
                                0,
                                variants.findIndex((v) => v.id === activeModelObj?.id),
                              );
                              const pct =
                                variants.length > 1
                                  ? (activeIdx / (variants.length - 1)) * 100
                                  : 100;
                              return (
                                <>
                                  {/* Prismatic Track + Glowing Ticks + Spring Optical Knob */}
                                  <div className="relative my-3 px-2">
                                    <div
                                      className="relative h-2 w-full rounded-full"
                                      style={{ background: 'var(--prism-surface-2)' }}
                                    >
                                      <div
                                        className="prism-effort-fill h-full rounded-full"
                                        style={{
                                          width: `${pct}%`,
                                          background: 'var(--prism-effort-track)',
                                        }}
                                      />
                                      {/* Tick Marks */}
                                      {variants.map((v, i) => {
                                        const tickLeft =
                                          variants.length > 1
                                            ? (i / (variants.length - 1)) * 100
                                            : 50;
                                        return (
                                          <button
                                            key={`tick-${v.id}`}
                                            type="button"
                                            onClick={() => {
                                              void handleSwitchModel(v.id);
                                              setEffort('');
                                            }}
                                            aria-label={v.effort}
                                            className="absolute top-1/2 h-2.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity hover:scale-125"
                                            style={{
                                              left: `${tickLeft}%`,
                                              background:
                                                i <= activeIdx
                                                  ? 'rgba(255,255,255,0.85)'
                                                  : 'var(--prism-border-strong)',
                                            }}
                                          />
                                        );
                                      })}
                                      {/* Spring Optical Knob */}
                                      <span
                                        className="prism-effort-knob pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow-md"
                                        style={{
                                          left: `${pct}%`,
                                          background: 'var(--prism-surface)',
                                          borderColor: 'var(--prism-accent)',
                                          boxShadow:
                                            '0 0 0 3px var(--prism-accent-soft), 0 2px 6px rgba(0,0,0,0.35)',
                                        }}
                                      />
                                    </div>
                                  </div>

                                  {/* Animated Sliding Pill Segmented Effort Buttons (Never Closes Popover!) */}
                                  <div
                                    className="relative grid rounded-xl p-0.5"
                                    style={{
                                      background: 'var(--prism-surface-2)',
                                      gridTemplateColumns: `repeat(${variants.length}, minmax(0, 1fr))`,
                                    }}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className="prism-effort-pill pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 rounded-lg"
                                      style={{
                                        width: `calc((100% - 4px) / ${variants.length})`,
                                        transform: `translateX(${activeIdx * 100}%)`,
                                        background: 'var(--prism-surface)',
                                        boxShadow: '0 1px 4px rgba(0,0,0,0.16)',
                                      }}
                                    />
                                    {variants.map((v) => {
                                      const selected = v.id === activeModelObj?.id;
                                      return (
                                        <button
                                          key={v.id}
                                          type="button"
                                          onClick={() => {
                                            void handleSwitchModel(v.id);
                                            setEffort('');
                                          }}
                                          className="relative z-10 rounded-lg py-1 text-center font-mono text-[10.5px] font-semibold transition-colors duration-200"
                                          style={{
                                            color: selected
                                              ? 'var(--prism-accent)'
                                              : 'var(--prism-text-dim)',
                                          }}
                                        >
                                          {v.effort}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 2. Compact Single Mode Cycle Pill */}
                  <button
                    type="button"
                    onClick={() =>
                      setExecMode((m) =>
                        m === 'auto' ? 'plan' : m === 'plan' ? 'accept-edits' : 'auto',
                      )
                    }
                    className="inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition hover:opacity-90"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-canvas)',
                      color: 'var(--prism-text-muted)',
                    }}
                    title="点击切换执行模式（Auto / Plan / Edit）"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        background:
                          execMode === 'auto'
                            ? '#10b981'
                            : execMode === 'plan'
                              ? '#669df6'
                              : '#f59e0b',
                      }}
                    />
                    <span>
                      {execMode === 'auto' ? 'Auto' : execMode === 'plan' ? 'Plan' : 'Edit'}
                    </span>
                  </button>

                  {/* 3. Workspace Folder Picker Pill */}
                  <button
                    type="button"
                    onClick={() => setFolderPickerOpen(true)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] transition hover:opacity-90"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-canvas)',
                      color: 'var(--prism-text-muted)',
                    }}
                    title={`当前工作区：${workspace || '未设置'}（点击浏览选择文件夹）`}
                  >
                    <FolderOpen className="h-3 w-3" style={{ color: 'var(--prism-accent)' }} />
                    <span className="max-w-[125px] truncate font-mono">
                      {workspace ? workspace.split('/').pop() || workspace : '选择文件夹'}
                    </span>
                  </button>

                  {/* 4. Auto-approve & Sandbox Icon Toggles */}
                  <button
                    type="button"
                    onClick={() => setAutoApprove((v) => !v)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border transition"
                    style={{
                      borderColor: autoApprove ? 'rgba(245,158,11,0.5)' : 'var(--prism-border)',
                      background: autoApprove ? 'rgba(245,158,11,0.14)' : 'transparent',
                      color: autoApprove ? '#f59e0b' : 'var(--prism-text-dim)',
                    }}
                    title={
                      autoApprove ? '已开启：自动放行工具权限' : '自动放行工具权限（点击开启）'
                    }
                  >
                    <Zap className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSandbox((v) => !v)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border transition"
                    style={{
                      borderColor: sandbox ? 'rgba(16,185,129,0.5)' : 'var(--prism-border)',
                      background: sandbox ? 'rgba(16,185,129,0.14)' : 'transparent',
                      color: sandbox ? '#10b981' : 'var(--prism-text-dim)',
                    }}
                    title={sandbox ? '已开启：沙盒模式' : '沙盒隔离模式（点击开启）'}
                  >
                    <Shield className="h-3 w-3" />
                  </button>
                </div>

                {/* Right Side (Obsidian Prism Signature: 512K Context Vial + Keycap + Send/Stop) */}
                <div className="flex items-center gap-2">
                  <div ref={vialRef} className="relative">
                    <ContextVial
                      percent={activeContextInfo.pct}
                      usedTokens={activeContextInfo.used}
                      contextWindow={activeContextInfo.cw}
                      onClick={() => {
                        setVialPopoverOpen((o) => !o);
                        setModelPickerOpen(false);
                      }}
                    />
                    {vialPopoverOpen && (
                      <div
                        className="absolute bottom-9 right-0 z-50 w-68 rounded-2xl border p-3 shadow-2xl"
                        style={{
                          background: 'var(--prism-surface)',
                          borderColor: 'var(--prism-border-strong)',
                        }}
                      >
                        <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                          <span>512K 上下文水位</span>
                          <button
                            type="button"
                            onClick={() => setVialPopoverOpen(false)}
                            style={{ color: 'var(--prism-text-dim)' }}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div
                          className="space-y-1.5 rounded-xl border p-2.5 font-mono text-[11px]"
                          style={{
                            borderColor: 'var(--prism-border)',
                            background: 'var(--prism-canvas)',
                          }}
                        >
                          <div className="flex justify-between">
                            <span style={{ color: 'var(--prism-text-dim)' }}>上下文占用</span>
                            <span>
                              {formatNumber(activeContextInfo.used)} /{' '}
                              {formatNumber(activeContextInfo.cw)}
                            </span>
                          </div>
                          {officialBuckets.map((b) => (
                            <div key={b.id} className="flex justify-between">
                              <span style={{ color: 'var(--prism-text-dim)' }}>
                                {b.window === '5h' ? '5h 余量' : '周余量'}
                              </span>
                              <span style={{ color: getBucketTone(b.remainingPercent) }}>
                                {b.remainingPercent.toFixed(1)}%
                              </span>
                            </div>
                          ))}
                        </div>
                        {linkedConv && (
                          <button
                            type="button"
                            onClick={() => void handleCompressConversation(linkedConv.id, false)}
                            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-medium text-white"
                            style={{ background: 'var(--prism-accent)' }}
                          >
                            <Minimize2 className="h-3 w-3" />
                            压缩当前会话上下文
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <span className="prism-keycap hidden sm:inline-flex">⌘↵</span>
                  {streaming ? (
                    <button
                      type="button"
                      onClick={() => void handleStopStream()}
                      className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white transition hover:bg-rose-500"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      停止
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleSend()}
                      disabled={
                        !prompt.trim() || disabled || (official ? !official.installed : false)
                      }
                      className="inline-flex h-7 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-40"
                      style={{ background: 'var(--prism-accent)' }}
                    >
                      <Send className="h-3 w-3" />
                      发送
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Folder Picker Modal for New / Existing Conversations */}
      <FolderPickerModal
        open={folderPickerOpen}
        initialPath={workspace}
        recentWorkspaces={recentWorkspaces}
        onSelect={(picked) => {
          setWorkspace(picked);
          notify(`已切换工作区：${picked}`, 'ok');
        }}
        onClose={() => setFolderPickerOpen(false)}
      />

      {/* Compression Result Modal */}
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
