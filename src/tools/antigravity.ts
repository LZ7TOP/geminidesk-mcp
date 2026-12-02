import { randomUUID } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveExecutable, type ConfigStore } from '../config.js';
import { runProcess, startProcessStream, type StreamCommandHandle } from '../utils/exec.js';
import { runtimeLogger } from '../utils/logger.js';
import {
  assertFeatureEnabled,
  formatErrorResult,
  formatJsonResult,
  resolveAuthorizedPath,
} from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

export type AntigravityTaskStatus = 'running' | 'completed' | 'failed' | 'cancelled' | 'timeout';

export interface AntigravityModelPreset {
  id: string;
  label: string;
  provider: string;
  contextWindow: number;
  tag: string;
}

export const ANTIGRAVITY_MODEL_PRESETS: AntigravityModelPreset[] = [
  {
    id: 'gemini-3.1-pro-high',
    label: 'Gemini 3.1 Pro (High)',
    provider: 'Google',
    contextWindow: 1_000_000,
    tag: '旗舰推理',
  },
  {
    id: 'gemini-3.1-pro-low',
    label: 'Gemini 3.1 Pro (Low)',
    provider: 'Google',
    contextWindow: 1_000_000,
    tag: '均衡开发',
  },
  {
    id: 'gemini-3-flash',
    label: 'Gemini 3 Flash',
    provider: 'Google',
    contextWindow: 1_000_000,
    tag: '极速响应',
  },
  {
    id: 'claude-sonnet-4.6-thinking',
    label: 'Claude Sonnet 4.6 (Thinking)',
    provider: 'Anthropic',
    contextWindow: 200_000,
    tag: '深度编码',
  },
  {
    id: 'claude-opus-4.6-thinking',
    label: 'Claude Opus 4.6 (Thinking)',
    provider: 'Anthropic',
    contextWindow: 200_000,
    tag: '复杂重构',
  },
  {
    id: 'gpt-oss-120b-medium',
    label: 'GPT-OSS 120B (Medium)',
    provider: 'OpenAI',
    contextWindow: 128_000,
    tag: '通用协作',
  },
];

export interface AntigravityTaskRecord {
  id: string;
  prompt: string;
  workspace: string;
  addDirs: string[];
  continueLatest: boolean;
  conversationId?: string;
  model: string;
  autoApprove: boolean;
  sandbox: boolean;
  status: AntigravityTaskStatus;
  startedAt: string;
  finishedAt?: string;
  durationMs: number;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  error?: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  ttftMs: number | null;
  tokensPerSec: number;
}

export interface AntigravityConversationInfo {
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

interface DailyUsageBucket {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  tasks: number;
  successTasks: number;
}

interface PersistedUsageData {
  daily: Record<string, DailyUsageBucket>;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTasks: number;
  peakTokensPerSec: number;
}

const MAX_TASK_HISTORY = 60;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
const USAGE_FILE_PATH = path.join(
  os.homedir(),
  '.local-system-mcp',
  'logs',
  'antigravity-usage.json',
);

const taskHistory: AntigravityTaskRecord[] = [];
const activeHandles = new Map<string, StreamCommandHandle>();

export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjkCount = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount += 1;
    }
  }
  const otherCount = text.length - cjkCount;
  return Math.max(1, Math.round(cjkCount / 1.4 + otherCount / 4));
}

function getModelMeta(modelId: string): AntigravityModelPreset {
  return (
    ANTIGRAVITY_MODEL_PRESETS.find((m) => m.id === modelId) ?? {
      id: modelId || 'gemini-3.1-pro-high',
      label: modelId || 'Gemini 3.1 Pro (High)',
      provider: 'Custom',
      contextWindow: 1_000_000,
      tag: '自定义',
    }
  );
}

function getTodayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMonthPrefix(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}-`;
}

function loadUsageStore(): PersistedUsageData {
  try {
    if (fsSync.existsSync(USAGE_FILE_PATH)) {
      const raw = fsSync.readFileSync(USAGE_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedUsageData>;
      return {
        daily: parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : {},
        totalInputTokens: Number(parsed.totalInputTokens) || 0,
        totalOutputTokens: Number(parsed.totalOutputTokens) || 0,
        totalTasks: Number(parsed.totalTasks) || 0,
        peakTokensPerSec: Number(parsed.peakTokensPerSec) || 0,
      };
    }
  } catch {
    // ignore corrupt usage file
  }
  return {
    daily: {},
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalTasks: 0,
    peakTokensPerSec: 0,
  };
}

let usageStore: PersistedUsageData = loadUsageStore();

function saveUsageStore(): void {
  try {
    fsSync.mkdirSync(path.dirname(USAGE_FILE_PATH), { recursive: true });
    const keys = Object.keys(usageStore.daily).sort();
    if (keys.length > 90) {
      for (const oldKey of keys.slice(0, keys.length - 90)) {
        delete usageStore.daily[oldKey];
      }
    }
    fsSync.writeFileSync(USAGE_FILE_PATH, `${JSON.stringify(usageStore, null, 2)}\n`, 'utf8');
  } catch {
    // non-blocking
  }
}

function commitTaskUsage(task: AntigravityTaskRecord): void {
  const dayKey = getTodayKey();
  const bucket = usageStore.daily[dayKey] ?? {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    tasks: 0,
    successTasks: 0,
  };
  bucket.inputTokens += task.inputTokens;
  bucket.outputTokens += task.outputTokens;
  bucket.totalTokens += task.totalTokens;
  bucket.tasks += 1;
  if (task.status === 'completed') {
    bucket.successTasks += 1;
  }
  usageStore.daily[dayKey] = bucket;
  usageStore.totalInputTokens += task.inputTokens;
  usageStore.totalOutputTokens += task.outputTokens;
  usageStore.totalTasks += 1;
  if (task.tokensPerSec > usageStore.peakTokensPerSec) {
    usageStore.peakTokensPerSec = task.tokensPerSec;
  }
  saveUsageStore();
}

function buildQuotaAndMetrics(configStore: ConfigStore) {
  const agyCfg = configStore.get().antigravity;
  const todayKey = getTodayKey();
  const monthPrefix = getMonthPrefix();

  const savedToday = usageStore.daily[todayKey] ?? {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    tasks: 0,
    successTasks: 0,
  };

  let liveInput = 0;
  let liveOutput = 0;
  let liveTasks = 0;
  for (const t of taskHistory) {
    if (t.status === 'running') {
      liveInput += t.inputTokens;
      liveOutput += t.outputTokens;
      liveTasks += 1;
    }
  }

  const todayInputTokens = savedToday.inputTokens + liveInput;
  const todayOutputTokens = savedToday.outputTokens + liveOutput;
  const todayTotalTokens = todayInputTokens + todayOutputTokens;
  const todayTasks = savedToday.tasks + liveTasks;

  let monthTotalTokens = liveInput + liveOutput;
  let monthTasks = liveTasks;
  for (const [day, b] of Object.entries(usageStore.daily)) {
    if (day.startsWith(monthPrefix)) {
      monthTotalTokens += b.totalTokens;
      monthTasks += b.tasks;
    }
  }

  const dailyTokenLimit = Math.max(1000, agyCfg.dailyTokenLimit || 500_000);
  const monthlyTokenLimit = Math.max(10_000, agyCfg.monthlyTokenLimit || 10_000_000);
  const dailyTaskLimit = Math.max(1, agyCfg.dailyTaskLimit || 100);

  const speedTasks = taskHistory.filter((t) => t.tokensPerSec > 0);
  const currentRunning = taskHistory.find((t) => t.status === 'running');
  const currentTokPerSec = currentRunning
    ? currentRunning.tokensPerSec
    : (speedTasks[0]?.tokensPerSec ?? 0);
  const avgTokPerSec =
    speedTasks.length > 0
      ? Number(
          (speedTasks.reduce((sum, t) => sum + t.tokensPerSec, 0) / speedTasks.length).toFixed(1),
        )
      : 0;
  const peakTokPerSec = Number(
    Math.max(usageStore.peakTokensPerSec, ...speedTasks.map((t) => t.tokensPerSec), 0).toFixed(1),
  );

  const ttftTasks = taskHistory.filter((t) => t.ttftMs !== null && t.ttftMs > 0);
  const avgTtftMs =
    ttftTasks.length > 0
      ? Math.round(ttftTasks.reduce((sum, t) => sum + (t.ttftMs ?? 0), 0) / ttftTasks.length)
      : 0;

  const recentSeries = taskHistory
    .slice(0, 12)
    .reverse()
    .map((t) => ({
      taskId: t.id,
      tokPerSec: t.tokensPerSec,
      totalTokens: t.totalTokens,
      outputTokens: t.outputTokens,
      status: t.status,
    }));

  return {
    limits: {
      dailyTokenLimit,
      monthlyTokenLimit,
      dailyTaskLimit,
    },
    today: {
      date: todayKey,
      inputTokens: todayInputTokens,
      outputTokens: todayOutputTokens,
      totalTokens: todayTotalTokens,
      remainingTokens: Math.max(0, dailyTokenLimit - todayTotalTokens),
      tokenUsedPercent: Number(
        Math.min(100, (todayTotalTokens / dailyTokenLimit) * 100).toFixed(1),
      ),
      tasks: todayTasks,
      successTasks: savedToday.successTasks,
      remainingTasks: Math.max(0, dailyTaskLimit - todayTasks),
      taskUsedPercent: Number(Math.min(100, (todayTasks / dailyTaskLimit) * 100).toFixed(1)),
    },
    month: {
      month: monthPrefix.slice(0, 7),
      totalTokens: monthTotalTokens,
      tasks: monthTasks,
      remainingTokens: Math.max(0, monthlyTokenLimit - monthTotalTokens),
      tokenUsedPercent: Number(
        Math.min(100, (monthTotalTokens / monthlyTokenLimit) * 100).toFixed(1),
      ),
    },
    lifetime: {
      inputTokens: usageStore.totalInputTokens + liveInput,
      outputTokens: usageStore.totalOutputTokens + liveOutput,
      totalTokens:
        usageStore.totalInputTokens + usageStore.totalOutputTokens + liveInput + liveOutput,
      tasks: usageStore.totalTasks + liveTasks,
    },
    speed: {
      currentTokPerSec,
      avgTokPerSec,
      peakTokPerSec,
      avgTtftMs,
      recentSeries,
    },
  };
}

function parseWorkspaceUri(raw: string): string {
  try {
    const arr = JSON.parse(raw) as unknown;
    if (Array.isArray(arr) && typeof arr[0] === 'string') {
      return decodeURIComponent(arr[0].replace(/^file:\/\//, ''));
    }
  } catch {
    // ignore
  }
  return raw || '';
}

async function listAntigravityConversations(
  limit = 25,
  contextWindow = 1_000_000,
): Promise<AntigravityConversationInfo[]> {
  const dbPath = path.join(os.homedir(), '.gemini', 'antigravity', 'conversation_summaries.db');
  if (!fsSync.existsSync(dbPath)) {
    return [];
  }
  const sqlite = resolveExecutable('sqlite3');
  const safeLimit = Math.min(Math.max(1, limit), 100);
  const sql = `
    SELECT
      cs.conversation_id,
      cs.title,
      cs.preview,
      cs.step_count,
      cs.status,
      cs.workspace_uris,
      cs.last_modified_time,
      cs.parent_conversation_id,
      COALESCE(fts.user_chars, 0) AS user_chars,
      COALESCE(fts.agent_chars, 0) AS agent_chars
    FROM conversation_summaries cs
    LEFT JOIN (
      SELECT
        conversation_id,
        SUM(length(user_body)) AS user_chars,
        SUM(length(agent_body)) AS agent_chars
      FROM conversations_fts
      GROUP BY conversation_id
    ) fts ON cs.conversation_id = fts.conversation_id
    ORDER BY cs.last_modified_time DESC
    LIMIT ${safeLimit};
  `;

  try {
    const res = await runProcess(sqlite, ['-readonly', '-json', dbPath, sql], {
      timeoutMs: 8000,
      maxOutputBytes: 2 * 1024 * 1024,
    });
    if (res.exitCode !== 0 || !res.stdout.trim()) return [];
    const rows = JSON.parse(res.stdout) as Array<{
      conversation_id: string;
      title: string;
      preview: string;
      step_count: number;
      status: string;
      workspace_uris: string;
      last_modified_time: string;
      parent_conversation_id: string;
      user_chars: number;
      agent_chars: number;
    }>;

    return rows.map((r) => {
      const stepCount = Number(r.step_count) || 0;
      const userChars = Number(r.user_chars) || 0;
      const agentChars = Number(r.agent_chars) || 0;
      const estInput = userChars > 0 ? Math.round(userChars / 2.6) : Math.round(stepCount * 85);
      const estOutput = agentChars > 0 ? Math.round(agentChars / 2.6) : Math.round(stepCount * 140);
      const estTotal = estInput + estOutput;
      const occupancyPercent = Number(
        Math.min(100, (estTotal / Math.max(10_000, contextWindow)) * 100).toFixed(2),
      );
      return {
        id: r.conversation_id,
        title:
          r.title?.trim() ||
          r.preview?.trim().slice(0, 48) ||
          `会话 ${r.conversation_id.slice(0, 8)}`,
        preview: r.preview?.trim() || '',
        stepCount,
        status: r.status || 'IDLE',
        workspace: parseWorkspaceUri(r.workspace_uris),
        lastModifiedTime: r.last_modified_time || '',
        parentConversationId: r.parent_conversation_id?.trim() || null,
        estimatedInputTokens: estInput,
        estimatedOutputTokens: estOutput,
        estimatedTotalTokens: estTotal,
        contextWindow,
        occupancyPercent,
      };
    });
  } catch {
    return [];
  }
}

export function resolveAgyExecutable(configuredPath?: string): string {
  const custom = configuredPath?.trim();
  if (custom && custom !== 'agy') {
    return custom;
  }
  const home = os.homedir();
  const fallbacks =
    process.platform === 'win32'
      ? [
          path.join(home, '.local', 'bin', 'agy.exe'),
          path.join(home, '.local', 'bin', 'agy.cmd'),
          process.env.LOCALAPPDATA
            ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Antigravity', 'agy.exe')
            : '',
        ].filter(Boolean)
      : [path.join(home, '.local', 'bin', 'agy'), '/opt/homebrew/bin/agy', '/usr/local/bin/agy'];

  return resolveExecutable('agy', fallbacks);
}

function buildAgyPrintArgs(options: {
  prompt: string;
  timeoutSec: number;
  autoApprove: boolean;
  sandbox: boolean;
  continueLatest: boolean;
  conversationId?: string;
  addDirs: string[];
}): string[] {
  // CRITICAL: agy --print takes the prompt as its flag value (--print=<prompt>).
  // Place all other flags before --print=<prompt> so --print never swallows another flag.
  const cliArgs: string[] = ['--print-timeout', `${options.timeoutSec}s`];
  if (options.autoApprove) {
    cliArgs.push('--dangerously-skip-permissions');
  }
  if (options.sandbox) {
    cliArgs.push('--sandbox');
  }
  if (options.conversationId?.trim()) {
    cliArgs.push('--conversation', options.conversationId.trim());
  } else if (options.continueLatest) {
    cliArgs.push('--continue');
  }
  for (const dir of options.addDirs) {
    cliArgs.push('--add-dir', dir);
  }
  cliArgs.push(`--print=${options.prompt}`);
  return cliArgs;
}

function recordTask(task: AntigravityTaskRecord): void {
  taskHistory.unshift(task);
  if (taskHistory.length > MAX_TASK_HISTORY) {
    taskHistory.length = MAX_TASK_HISTORY;
  }
}

function summarizeTask(task: AntigravityTaskRecord) {
  return {
    id: task.id,
    status: task.status,
    workspace: task.workspace,
    model: task.model,
    conversationId: task.conversationId ?? null,
    promptPreview: task.prompt.length > 140 ? `${task.prompt.slice(0, 140)}...` : task.prompt,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt ?? null,
    durationMs:
      task.status === 'running' ? Date.now() - Date.parse(task.startedAt) : task.durationMs,
    exitCode: task.exitCode,
    outputLength: task.stdout.length,
    inputTokens: task.inputTokens,
    outputTokens: task.outputTokens,
    totalTokens: task.totalTokens,
    ttftMs: task.ttftMs,
    tokensPerSec: task.tokensPerSec,
    error: task.error ?? null,
  };
}

export function registerAntigravityTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  registry.register(
    server,
    {
      name: 'antigravity_status',
      title: 'Check Antigravity CLI Status & Quota Metrics',
      description:
        '检查本机 Antigravity CLI (agy) 的安装路径、版本、当前模型、配额余量、Token 用量与输出速度统计。',
      category: 'antigravity',
      auditCategory: 'read',
      inputSchema: {},
    },
    async () => {
      try {
        const config = configStore.get();
        const binPath = resolveAgyExecutable(config.antigravity.binaryPath);
        let installed = false;
        let version: string | null = null;
        let probeError: string | null = null;

        try {
          const res = await runProcess(binPath, ['--version'], {
            timeoutMs: 5000,
            maxOutputBytes: 4096,
          });
          if (res.exitCode === 0) {
            installed = true;
            version = (res.stdout || res.stderr).trim().split(/\r?\n/)[0] || 'unknown';
          } else {
            probeError = (res.stderr || res.stdout).trim() || `exit=${res.exitCode}`;
          }
        } catch (err) {
          probeError = err instanceof Error ? err.message : String(err);
        }

        let appInstalled = false;
        if (process.platform === 'darwin') {
          appInstalled = await fs
            .access('/Applications/Antigravity.app')
            .then(() => true)
            .catch(() => false);
        }

        const runningTasks = taskHistory.filter((t) => t.status === 'running').length;
        const activeModelMeta = getModelMeta(config.antigravity.activeModel);

        return formatJsonResult({
          enabled: config.antigravity.enabled,
          installed,
          binaryPath: installed ? binPath : null,
          configuredBinaryPath: config.antigravity.binaryPath,
          version,
          appInstalled,
          activeModel: config.antigravity.activeModel,
          activeModelMeta,
          availableModels: ANTIGRAVITY_MODEL_PRESETS,
          defaultWorkspace: config.antigravity.defaultWorkspace,
          defaultTimeoutSec: config.antigravity.defaultTimeoutSec,
          autoApprovePermissions: config.antigravity.autoApprovePermissions,
          sandbox: config.antigravity.sandbox,
          runningTasks,
          totalRecordedTasks: taskHistory.length,
          probeError,
          metrics: buildQuotaAndMetrics(configStore),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_switch_model',
      title: 'Switch Antigravity Active Model',
      description: '快速切换 Antigravity 协同使用的目标模型，并同步保存到配置文件。',
      category: 'antigravity',
      auditCategory: 'write',
      inputSchema: {
        model: z.string().min(1).describe('模型 ID（如 gemini-3.1-pro-high / gemini-3-flash）'),
        saveToFile: z
          .boolean()
          .optional()
          .default(true)
          .describe('是否持久化保存到 mcp-config.json'),
      },
    },
    async ({ model, saveToFile }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const nextModel = model.trim();
        configStore.update({ antigravity: { activeModel: nextModel } });
        const savedPath = saveToFile ? configStore.saveToFile() : undefined;
        return formatJsonResult({
          ok: true,
          activeModel: nextModel,
          modelMeta: getModelMeta(nextModel),
          savedPath,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_list_conversations',
      title: 'List Antigravity Conversations & Context Usage',
      description:
        '读取本机 Antigravity 多对话历史列表，展示每个对话的工作区、步数、估算 Token 消耗与上下文窗口占用率。',
      category: 'antigravity',
      auditCategory: 'read',
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional().default(25).describe('最大返回对话数'),
      },
    },
    async ({ limit }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const modelMeta = getModelMeta(config.antigravity.activeModel);
        const conversations = await listAntigravityConversations(limit, modelMeta.contextWindow);
        return formatJsonResult({
          total: conversations.length,
          activeModel: config.antigravity.activeModel,
          contextWindow: modelMeta.contextWindow,
          conversations,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_compress_conversation',
      title: 'Compress Antigravity Conversation Context',
      description:
        '一键压缩指定 Antigravity 长对话，生成高密度上下文交接摘要，并计算压缩前后 Token 释放比例。',
      category: 'antigravity',
      auditCategory: 'exec',
      inputSchema: {
        conversationId: z.string().min(1).describe('要压缩的 Antigravity 对话 ID'),
        workspace: z.string().optional().describe('工作区目录（可选）'),
        focus: z.string().optional().describe('可选重点保留方向（如“保留 API 接口与未完成待办”）'),
      },
    },
    async ({ conversationId, workspace, focus }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const convId = conversationId.trim();
        const modelMeta = getModelMeta(config.antigravity.activeModel);
        const conversations = await listAntigravityConversations(50, modelMeta.contextWindow);
        const targetConv = conversations.find((c) => c.id === convId);

        const targetWorkspace = await resolveAuthorizedPath(
          workspace ||
            targetConv?.workspace ||
            config.antigravity.defaultWorkspace ||
            config.terminal.defaultCwd,
          config,
        );
        const binPath = resolveAgyExecutable(config.antigravity.binaryPath);

        const compactPrompt = [
          '请将当前完整对话压缩为一份高密度、可直接衔接新会话的中文交接摘要，严格包含以下 4 个部分，不要修改任何代码文件：',
          '1. 核心目标与已完成改动（列出关键文件路径）',
          '2. 已确认的技术决策与约束',
          '3. 当前状态与遗留问题',
          '4. 下一步明确行动项',
          focus?.trim() ? `额外重点保留：${focus.trim()}` : '',
        ]
          .filter(Boolean)
          .join('\n');

        const cliArgs = buildAgyPrintArgs({
          prompt: compactPrompt,
          timeoutSec: 180,
          autoApprove: true,
          sandbox: true,
          continueLatest: false,
          conversationId: convId,
          addDirs: [],
        });

        const startedMs = Date.now();
        const res = await runProcess(binPath, cliArgs, {
          cwd: targetWorkspace,
          timeoutMs: 190_000,
          maxOutputBytes: 512 * 1024,
        });

        if (res.exitCode !== 0 && !res.stdout.trim()) {
          throw new Error(res.stderr.trim() || `对话压缩失败 (exitCode=${res.exitCode})`);
        }

        const summary = res.stdout.trim();
        const afterTokens = estimateTokens(summary);
        const beforeTokens = Math.max(
          afterTokens,
          targetConv?.estimatedTotalTokens ?? afterTokens * 4,
        );
        const savedTokens = Math.max(0, beforeTokens - afterTokens);
        const savedPercent =
          beforeTokens > 0 ? Number(((savedTokens / beforeTokens) * 100).toFixed(1)) : 0;

        return formatJsonResult({
          ok: true,
          conversationId: convId,
          title: targetConv?.title || convId,
          workspace: targetWorkspace,
          durationMs: Date.now() - startedMs,
          beforeTokens,
          afterTokens,
          savedTokens,
          savedPercent,
          summary,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_run_task',
      title: 'Dispatch Code Task to Antigravity',
      description:
        '指挥本机 Antigravity 内的 AI 模型执行编码、重构、调试或命令任务（使用 agy --print=<prompt> 非交互模式，支持多对话恢复、同步/异步执行与 Token 速度统计）。',
      category: 'antigravity',
      auditCategory: 'exec',
      inputSchema: {
        prompt: z.string().min(1).describe('发送给 Antigravity 模型的完整任务指令'),
        workspace: z
          .string()
          .optional()
          .describe('目标项目工作目录（留空使用 antigravity.defaultWorkspace）'),
        addDirs: z
          .array(z.string())
          .optional()
          .describe('附加工作区目录列表（对应 agy --add-dir）'),
        continueLatest: z
          .boolean()
          .optional()
          .default(false)
          .describe('是否延续 Antigravity 最近一次会话（--continue）'),
        conversationId: z
          .string()
          .optional()
          .describe('可选指定要恢复或链接的 Antigravity 会话 ID（--conversation）'),
        autoApprove: z
          .boolean()
          .optional()
          .describe('是否自动批准工具权限（--dangerously-skip-permissions），留空按服务端配置'),
        sandbox: z.boolean().optional().describe('是否在终端受限沙箱模式运行（--sandbox）'),
        timeoutSec: z
          .number()
          .int()
          .min(15)
          .max(1800)
          .optional()
          .describe('任务超时时间（秒，默认读取服务端配置 300 秒）'),
        async: z
          .boolean()
          .optional()
          .default(false)
          .describe('为 true 时立即返回 taskId 在后台执行，适合耗时较长的重构任务'),
      },
    },
    async ({
      prompt,
      workspace,
      addDirs,
      continueLatest,
      conversationId,
      autoApprove,
      sandbox,
      timeoutSec,
      async: runAsync,
    }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');

        const targetWorkspace = await resolveAuthorizedPath(
          workspace || config.antigravity.defaultWorkspace || config.terminal.defaultCwd,
          config,
        );
        const resolvedAddDirs = addDirs?.length
          ? await Promise.all(addDirs.map((d) => resolveAuthorizedPath(d, config)))
          : [];

        const binPath = resolveAgyExecutable(config.antigravity.binaryPath);
        const effectiveAutoApprove = autoApprove ?? config.antigravity.autoApprovePermissions;
        const effectiveSandbox = sandbox ?? config.antigravity.sandbox;
        const effectiveTimeoutSec = Math.min(
          Math.max(timeoutSec ?? config.antigravity.defaultTimeoutSec, 15),
          1800,
        );

        const cliArgs = buildAgyPrintArgs({
          prompt,
          timeoutSec: effectiveTimeoutSec,
          autoApprove: effectiveAutoApprove,
          sandbox: effectiveSandbox,
          continueLatest: Boolean(continueLatest),
          conversationId,
          addDirs: resolvedAddDirs,
        });

        const taskId = `agy_${randomUUID().slice(0, 12)}`;
        const startedMs = Date.now();
        const startedAt = new Date(startedMs).toISOString();
        const inputTokens = estimateTokens(prompt);
        let firstOutputMs: number | null = null;

        const task: AntigravityTaskRecord = {
          id: taskId,
          prompt,
          workspace: targetWorkspace,
          addDirs: resolvedAddDirs,
          continueLatest: Boolean(continueLatest),
          conversationId: conversationId?.trim() || undefined,
          model: config.antigravity.activeModel,
          autoApprove: effectiveAutoApprove,
          sandbox: effectiveSandbox,
          status: 'running',
          startedAt,
          durationMs: 0,
          exitCode: null,
          stdout: '',
          stderr: '',
          inputTokens,
          outputTokens: 0,
          totalTokens: inputTokens,
          ttftMs: null,
          tokensPerSec: 0,
        };
        recordTask(task);

        const recalcTokenSpeed = (nowMs: number) => {
          task.outputTokens = estimateTokens(task.stdout);
          task.totalTokens = task.inputTokens + task.outputTokens;
          if (task.outputTokens > 0 && firstOutputMs !== null) {
            const genSec = Math.max(0.15, (nowMs - firstOutputMs) / 1000);
            task.tokensPerSec = Number((task.outputTokens / genSec).toFixed(1));
          }
        };

        runtimeLogger.info(
          'antigravity',
          `[${taskId}] 派发任务 (cwd=${targetWorkspace}, model=${task.model}, async=${Boolean(runAsync)}): ${prompt.slice(0, 120)}`,
        );

        const handle = startProcessStream(binPath, cliArgs, {
          cwd: targetWorkspace,
          timeoutMs: (effectiveTimeoutSec + 10) * 1000,
          maxOutputBytes: MAX_OUTPUT_BYTES,
          runId: taskId,
          onChunk: (stream, text) => {
            if (stream === 'stdout') {
              const now = Date.now();
              if (firstOutputMs === null && text.trim().length > 0) {
                firstOutputMs = now;
                task.ttftMs = now - startedMs;
              }
              task.stdout += text;
              recalcTokenSpeed(now);
            } else {
              task.stderr += text;
            }
          },
        });
        activeHandles.set(taskId, handle);

        const finalizePromise = handle.promise
          .then((res) => {
            const endMs = Date.now();
            task.exitCode = res.exitCode;
            task.durationMs = res.durationMs;
            task.finishedAt = new Date(endMs).toISOString();
            if (!task.stdout && res.stdout) task.stdout = res.stdout;
            if (!task.stderr && res.stderr) task.stderr = res.stderr;
            if (firstOutputMs === null && task.stdout.trim().length > 0) {
              firstOutputMs = startedMs;
              task.ttftMs = res.durationMs;
            }
            recalcTokenSpeed(endMs);

            if (task.status === 'cancelled') {
              // preserve cancelled state
            } else if (res.timedOut) {
              task.status = 'timeout';
              task.error = `Antigravity 任务超时 (${effectiveTimeoutSec}s)`;
            } else if (res.exitCode === 0) {
              task.status = 'completed';
            } else {
              task.status = 'failed';
              task.error = res.stderr.trim() || `agy 进程异常退出 (exitCode=${res.exitCode})`;
            }
            commitTaskUsage(task);
            runtimeLogger.info(
              'antigravity',
              `[${taskId}] 结束 status=${task.status} tokens=${task.totalTokens} speed=${task.tokensPerSec}tok/s duration=${res.durationMs}ms`,
            );
          })
          .catch((err) => {
            task.finishedAt = new Date().toISOString();
            task.durationMs = Date.now() - startedMs;
            if (task.status !== 'cancelled') {
              task.status = 'failed';
              task.error = err instanceof Error ? err.message : String(err);
            }
            commitTaskUsage(task);
            runtimeLogger.error('antigravity', `[${taskId}] 执行异常: ${task.error ?? 'unknown'}`);
          })
          .finally(() => {
            activeHandles.delete(taskId);
          });

        if (runAsync) {
          return formatJsonResult({
            taskId: task.id,
            status: task.status,
            model: task.model,
            workspace: task.workspace,
            startedAt: task.startedAt,
            inputTokens: task.inputTokens,
            message:
              '任务已在后台派发给 Antigravity，请使用 antigravity_get_task 轮询进度、Token 用量与完整输出。',
          });
        }

        await finalizePromise;

        return formatJsonResult({
          taskId: task.id,
          status: task.status,
          model: task.model,
          workspace: task.workspace,
          durationMs: task.durationMs,
          exitCode: task.exitCode,
          inputTokens: task.inputTokens,
          outputTokens: task.outputTokens,
          totalTokens: task.totalTokens,
          ttftMs: task.ttftMs,
          tokensPerSec: task.tokensPerSec,
          output: task.stdout,
          stderr: task.stderr || undefined,
          error: task.error ?? undefined,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_get_task',
      title: 'Get Antigravity Task Status & Output',
      description: '查询指定 Antigravity 任务的实时状态、Token 用量、输出速度与完整输出内容。',
      category: 'antigravity',
      auditCategory: 'read',
      inputSchema: {
        taskId: z.string().min(1).describe('由 antigravity_run_task 返回的任务 ID'),
      },
    },
    async ({ taskId }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const task = taskHistory.find((t) => t.id === taskId.trim());
        if (!task) {
          throw new Error(`Antigravity task "${taskId}" not found.`);
        }
        return formatJsonResult({
          ...task,
          durationMs:
            task.status === 'running' ? Date.now() - Date.parse(task.startedAt) : task.durationMs,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_list_tasks',
      title: 'List Recent Antigravity Tasks',
      description:
        '查看近期通过 MCP 或 Web 控制台派发给 Antigravity 的任务列表、Token 用量与状态。',
      category: 'antigravity',
      auditCategory: 'read',
      inputSchema: {
        limit: z.number().int().min(1).max(60).optional().default(25).describe('最大返回条数'),
      },
    },
    async ({ limit }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const items = taskHistory.slice(0, limit).map(summarizeTask);
        return formatJsonResult({
          total: taskHistory.length,
          runningCount: taskHistory.filter((t) => t.status === 'running').length,
          tasks: items,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_cancel_task',
      title: 'Cancel Running Antigravity Task',
      description: '中止正在运行中的 Antigravity 任务进程。',
      category: 'antigravity',
      auditCategory: 'control',
      inputSchema: {
        taskId: z.string().min(1).describe('要中止的 Antigravity 任务 ID'),
      },
    },
    async ({ taskId }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const id = taskId.trim();
        const task = taskHistory.find((t) => t.id === id);
        const handle = activeHandles.get(id);
        if (!handle || !task) {
          return formatJsonResult({
            success: false,
            taskId: id,
            message: '任务不存在或已结束。',
          });
        }
        task.status = 'cancelled';
        task.error = '任务已被用户手动中止';
        const cancelled = handle.cancel('user-cancel');
        runtimeLogger.warn('antigravity', `[${id}] 任务已被手动中止`);
        return formatJsonResult({
          success: cancelled,
          taskId: id,
          status: task.status,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_update',
      title: 'Update Antigravity CLI',
      description:
        '检查并一键更新本机 Antigravity CLI (agy update)，返回更新前后版本号与输出日志。',
      category: 'antigravity',
      auditCategory: 'control',
      inputSchema: {},
    },
    async () => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const binPath = resolveAgyExecutable(config.antigravity.binaryPath);

        const beforeRes = await runProcess(binPath, ['--version'], {
          timeoutMs: 5000,
          maxOutputBytes: 4096,
        }).catch(() => null);
        const versionBefore =
          beforeRes && beforeRes.exitCode === 0
            ? (beforeRes.stdout || beforeRes.stderr).trim().split(/\r?\n/)[0] || null
            : null;

        const updateRes = await runProcess(binPath, ['update'], {
          timeoutMs: 120_000,
          maxOutputBytes: 512 * 1024,
        });

        const afterRes = await runProcess(binPath, ['--version'], {
          timeoutMs: 5000,
          maxOutputBytes: 4096,
        }).catch(() => null);
        const versionAfter =
          afterRes && afterRes.exitCode === 0
            ? (afterRes.stdout || afterRes.stderr).trim().split(/\r?\n/)[0] || null
            : null;

        return formatJsonResult({
          ok: updateRes.exitCode === 0,
          binaryPath: binPath,
          versionBefore,
          versionAfter,
          updated: Boolean(versionBefore && versionAfter && versionBefore !== versionAfter),
          exitCode: updateRes.exitCode,
          stdout: updateRes.stdout.trim(),
          stderr: updateRes.stderr.trim() || undefined,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
