import type { SanitizedConfig, ViewKey } from '../../types';

export type NavView = ViewKey;

export type PrismThemeKey = 'obsidian' | 'charcoal' | 'crystal' | 'alabaster';

export type ExecMode = 'auto' | 'plan' | 'accept-edits';

export interface OfficialModelInfo {
  id: string;
  label: string;
  provider: string;
  family: string;
  effort: string;
  contextWindow: number;
  tag: string;
  accent: 'cobalt' | 'iris' | 'amber' | 'emerald' | 'slate';
}

export interface ModelFamilyGroup {
  family: string;
  provider: string;
  contextWindow: number;
  variants: OfficialModelInfo[];
}

export interface OfficialQuotaBucket {
  id: string;
  name: string;
  description: string;
  window: string;
  remainingFraction: number;
  remainingPercent: number;
  resetTime: string;
}

export interface OfficialQuotaBucketWithGroup extends OfficialQuotaBucket {
  groupName: string;
}

export interface OfficialQuotaGroup {
  name: string;
  description: string;
  buckets: OfficialQuotaBucket[];
}

export interface OfficialSnapshot {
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
    credits?: {
      remainingCredits: number;
      upgradeUri: string | null;
    } | null;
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

export interface ConversationItem {
  id: string;
  title: string;
  preview: string;
  stepCount: number;
  status: string;
  workspace: string;
  lastModifiedTime: string;
  parentConversationId: string | null;
  source?: 'cli' | 'ide';
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedTotalTokens: number;
  contextWindow: number;
  occupancyPercent: number;
}

export interface TaskSummary {
  id: string;
  triggerSource?: 'mcp' | 'web';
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

export interface ProcessStep {
  stepIndex: number;
  stepType: string;
  state: string;
  toolName?: string;
  toolParameters?: Record<string, unknown>;
  toolOutput?: string;
  thinkingTokens?: number;
  durationSeconds?: number;
}

export interface TaskDetail extends TaskSummary {
  promptFull?: string;
  stdout: string;
  thinking?: string;
  stderr: string;
  steps?: ProcessStep[];
}

export interface ChatTurn {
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

export interface CompressResult {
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

export interface AntigravityPageProps {
  config: SanitizedConfig | null;
  onConfigUpdated?: (cfg: SanitizedConfig) => void;
  onJumpView: (view: NavView) => void;
  notify: (msg: string, type?: 'ok' | 'err' | 'info') => void;
}
