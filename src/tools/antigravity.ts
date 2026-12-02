import { randomUUID } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { fileExistsSync, resolveExecutable, type ConfigStore } from '../config.js';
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

export interface AntigravityModelInfo {
  id: string;
  label: string;
  provider: string;
  family: string;
  effort: string;
  contextWindow: number;
  tag: string;
  accent: 'cobalt' | 'iris' | 'amber' | 'emerald' | 'slate';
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

export interface OfficialQuotaGroup {
  name: string;
  description: string;
  buckets: OfficialQuotaBucket[];
}

export interface OfficialQuotaInfo {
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

export interface OfficialModelsResult {
  source: 'official' | 'fallback';
  fetchedAt: string;
  models: AntigravityModelInfo[];
  error?: string;
}

export interface AntigravityStepEvent {
  stepIndex: number;
  stepType: string;
  state: string;
  toolName?: string;
  textDelta?: string;
  thinkingDelta?: string;
  durationSeconds?: number;
}

export interface AntigravityTaskRecord {
  id: string;
  triggerSource?: 'mcp' | 'web';
  prompt: string;
  workspace: string;
  addDirs: string[];
  continueLatest: boolean;
  conversationId?: string;
  model: string;
  effort?: string;
  mode?: string;
  autoApprove: boolean;
  sandbox: boolean;
  status: AntigravityTaskStatus;
  startedAt: string;
  finishedAt?: string;
  durationMs: number;
  exitCode: number | null;
  stdout: string;
  thinking: string;
  stderr: string;
  error?: string;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
  usageSource: 'official' | 'estimated';
  ttftMs: number | null;
  tokensPerSec: number;
  steps: Array<{
    stepIndex: number;
    stepType: string;
    state: string;
    toolName?: string;
    toolParameters?: Record<string, unknown>;
    toolOutput?: string;
    thinkingTokens?: number;
    durationSeconds?: number;
  }>;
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
  source?: 'cli' | 'ide';
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedTotalTokens: number;
  contextWindow: number;
  occupancyPercent: number;
}

interface DailyUsageBucket {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
  tasks: number;
  successTasks: number;
}

interface PersistedUsageData {
  daily: Record<string, DailyUsageBucket>;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalThinkingTokens: number;
  totalCacheReadTokens: number;
  totalTasks: number;
  peakTokensPerSec: number;
}

export const FALLBACK_MODEL_PRESETS: AntigravityModelInfo[] = [
  {
    id: 'gemini-4-neon-high',
    label: 'Gemini 4 Neon (High)',
    provider: 'Google',
    family: 'Gemini 4 Neon',
    effort: 'High',
    contextWindow: 1_000_000,
    tag: '深度推理',
    accent: 'cobalt',
  },
  {
    id: 'gemini-4-neon-xhigh',
    label: 'Gemini 4 Neon (XHigh)',
    provider: 'Google',
    family: 'Gemini 4 Neon',
    effort: 'XHigh',
    contextWindow: 1_000_000,
    tag: '极限推理',
    accent: 'iris',
  },
  {
    id: 'gemini-4-neon-medium',
    label: 'Gemini 4 Neon (Medium)',
    provider: 'Google',
    family: 'Gemini 4 Neon',
    effort: 'Medium',
    contextWindow: 1_000_000,
    tag: '均衡开发',
    accent: 'emerald',
  },
  {
    id: 'gemini-4-neon-low',
    label: 'Gemini 4 Neon (Low)',
    provider: 'Google',
    family: 'Gemini 4 Neon',
    effort: 'Low',
    contextWindow: 1_000_000,
    tag: '极速响应',
    accent: 'amber',
  },
];

const MAX_TASK_HISTORY = 60;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
const MODELS_CACHE_TTL_MS = 180_000;
const QUOTA_CACHE_TTL_MS = 90_000;
const USAGE_FILE_PATH = path.join(
  os.homedir(),
  '.local-system-mcp',
  'logs',
  'antigravity-usage.json',
);
const OFFICIAL_CACHE_PATH = path.join(
  os.homedir(),
  '.local-system-mcp',
  'logs',
  'antigravity-official-cache.json',
);
const TASKS_STORE_PATH = path.join(
  os.homedir(),
  '.local-system-mcp',
  'logs',
  'antigravity-tasks.json',
);

const taskHistory: AntigravityTaskRecord[] = [];
const activeHandles = new Map<string, StreamCommandHandle>();

let cachedModels: { expiresAt: number; data: OfficialModelsResult } | null = null;
let cachedQuota: { expiresAt: number; data: OfficialQuotaInfo } | null = null;

function loadTaskHistoryFromDisk(): void {
  try {
    if (!fsSync.existsSync(TASKS_STORE_PATH)) return;
    const parsed = JSON.parse(fsSync.readFileSync(TASKS_STORE_PATH, 'utf8')) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed.slice(0, MAX_TASK_HISTORY)) {
        if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
          const rec = item as AntigravityTaskRecord;
          if (rec.status === 'running') rec.status = 'cancelled';
          taskHistory.push(rec);
        }
      }
    }
  } catch {
    // ignore corrupt task store
  }
}

function saveTaskHistoryToDisk(): void {
  try {
    fsSync.mkdirSync(path.dirname(TASKS_STORE_PATH), { recursive: true });
    const snapshot = taskHistory.slice(0, MAX_TASK_HISTORY).map((t) => ({
      ...t,
      stdout: t.stdout.length > 24_000 ? `${t.stdout.slice(0, 24_000)}\n…(已截断)` : t.stdout,
      thinking:
        t.thinking.length > 12_000 ? `${t.thinking.slice(0, 12_000)}\n…(已截断)` : t.thinking,
      stderr: t.stderr.length > 4_000 ? t.stderr.slice(-4_000) : t.stderr,
    }));
    fsSync.writeFileSync(TASKS_STORE_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  } catch {
    // non-blocking
  }
}

function loadOfficialDiskCache(): void {
  try {
    if (!fsSync.existsSync(OFFICIAL_CACHE_PATH)) return;
    const raw = JSON.parse(fsSync.readFileSync(OFFICIAL_CACHE_PATH, 'utf8')) as {
      models?: OfficialModelsResult;
      quota?: OfficialQuotaInfo;
    };
    const now = Date.now();
    if (raw.models && Array.isArray(raw.models.models) && raw.models.models.length > 0) {
      cachedModels = {
        expiresAt: now + MODELS_CACHE_TTL_MS,
        data: {
          ...raw.models,
          models: raw.models.models.map((m) => classifyModelInfo(m.id, m.label)),
        },
      };
    }
    if (raw.quota && Array.isArray(raw.quota.groups) && raw.quota.groups.length > 0) {
      cachedQuota = { expiresAt: now + QUOTA_CACHE_TTL_MS, data: raw.quota };
    }
  } catch {
    // ignore corrupt disk cache
  }
}

function saveOfficialDiskCache(): void {
  try {
    fsSync.mkdirSync(path.dirname(OFFICIAL_CACHE_PATH), { recursive: true });
    fsSync.writeFileSync(
      OFFICIAL_CACHE_PATH,
      `${JSON.stringify({ models: cachedModels?.data ?? null, quota: cachedQuota?.data ?? null }, null, 2)}\n`,
      'utf8',
    );
  } catch {
    // non-blocking
  }
}

loadOfficialDiskCache();
loadTaskHistoryFromDisk();

export function invalidateOfficialCache(): void {
  cachedQuota = null;
}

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

function classifyModelInfo(id: string, rawLabel?: string): AntigravityModelInfo {
  const cleanId = id.trim();
  const label = (rawLabel || cleanId).trim();
  const lower = cleanId.toLowerCase();

  let provider = 'Google';
  if (lower.includes('claude')) provider = 'Anthropic';
  else if (lower.includes('gpt') || /(?:^|[-_])o[34](?:$|[-_])/i.test(lower)) provider = 'OpenAI';

  const parenMatch = label.match(/\(([^)]+)\)\s*$/);
  const parenText = parenMatch ? parenMatch[1].trim() : '';
  const parenLower = parenText.toLowerCase();
  const idEffortMatch = lower.match(/(?:^|[-_\s])(xhigh|max|high|medium|low)(?:$|[-_\s])/i);

  let effort = 'Standard';
  if (['xhigh', 'max', 'high', 'medium', 'low'].includes(parenLower)) {
    effort =
      parenLower === 'xhigh'
        ? 'XHigh'
        : parenLower === 'max'
          ? 'Max'
          : parenLower === 'high'
            ? 'High'
            : parenLower === 'medium'
              ? 'Medium'
              : 'Low';
  } else if (parenText) {
    effort = parenText;
  } else if (idEffortMatch) {
    const token = idEffortMatch[1].toLowerCase();
    effort =
      token === 'xhigh'
        ? 'XHigh'
        : token === 'max'
          ? 'Max'
          : token === 'high'
            ? 'High'
            : token === 'medium'
              ? 'Medium'
              : 'Low';
  } else if (/(?:^|[-_])flash(?:$|[-_])/i.test(lower) || /(?:^|[-_])mini(?:$|[-_])/i.test(lower)) {
    effort = 'Low';
  } else if (/(?:^|[-_])thinking(?:$|[-_])/i.test(lower)) {
    effort = 'High';
  }

  let tag = '通用模型';
  let accent: AntigravityModelInfo['accent'] = 'slate';
  const effortLower = effort.toLowerCase();
  if (effortLower === 'xhigh' || effortLower === 'max') {
    tag = '极限推理';
    accent = 'iris';
  } else if (effortLower === 'high' || effortLower === 'neon') {
    tag = '深度推理';
    accent = 'cobalt';
  } else if (effortLower === 'medium' || effortLower === 'carbon') {
    tag = '均衡开发';
    accent = 'emerald';
  } else if (effortLower === 'low' || effortLower === 'argon') {
    tag = '极速响应';
    accent = 'amber';
  }

  let contextWindow = 1_000_000;
  if (lower.includes('gemini')) contextWindow = 1_000_000;
  else if (lower.includes('claude')) contextWindow = 200_000;
  else if (lower.includes('gpt-4.1')) contextWindow = 1_000_000;
  else if (lower.includes('gpt') || /(?:^|[-_])o[34](?:$|[-_])/i.test(lower))
    contextWindow = 200_000;
  else contextWindow = 128_000;

  const family = label.replace(/\s*\([^)]*\)\s*$/, '').trim() || cleanId;

  return {
    id: cleanId,
    label,
    provider,
    family,
    effort,
    contextWindow,
    tag,
    accent,
  };
}

function getModelMeta(modelId: string): AntigravityModelInfo {
  const pool = cachedModels?.data.models.length ? cachedModels.data.models : FALLBACK_MODEL_PRESETS;
  return (
    pool.find((m) => m.id === modelId) ??
    classifyModelInfo(modelId || pool[0]?.id || 'gemini-4-neon-high')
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
        totalThinkingTokens: Number(parsed.totalThinkingTokens) || 0,
        totalCacheReadTokens: Number(parsed.totalCacheReadTokens) || 0,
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
    totalThinkingTokens: 0,
    totalCacheReadTokens: 0,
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
    thinkingTokens: 0,
    cacheReadTokens: 0,
    totalTokens: 0,
    tasks: 0,
    successTasks: 0,
  };
  bucket.inputTokens += task.inputTokens;
  bucket.outputTokens += task.outputTokens;
  bucket.thinkingTokens = (bucket.thinkingTokens || 0) + task.thinkingTokens;
  bucket.cacheReadTokens = (bucket.cacheReadTokens || 0) + task.cacheReadTokens;
  bucket.totalTokens += task.totalTokens;
  bucket.tasks += 1;
  if (task.status === 'completed') {
    bucket.successTasks += 1;
  }
  usageStore.daily[dayKey] = bucket;
  usageStore.totalInputTokens += task.inputTokens;
  usageStore.totalOutputTokens += task.outputTokens;
  usageStore.totalThinkingTokens += task.thinkingTokens;
  usageStore.totalCacheReadTokens += task.cacheReadTokens;
  usageStore.totalTasks += 1;
  if (task.tokensPerSec > usageStore.peakTokensPerSec) {
    usageStore.peakTokensPerSec = task.tokensPerSec;
  }
  saveUsageStore();
  saveTaskHistoryToDisk();
}

export function resolveAgyExecutable(configuredPath: string): string {
  const custom = configuredPath.trim();
  if (custom && custom !== 'agy') {
    if (path.isAbsolute(custom) && fileExistsSync(custom)) {
      return custom;
    }
    const resolvedCustom = resolveExecutable(custom);
    if (resolvedCustom !== custom) {
      return resolvedCustom;
    }
  }

  const fromPath = resolveExecutable('agy');
  if (fromPath !== 'agy' && fileExistsSync(fromPath)) {
    return fromPath;
  }

  const home = os.homedir();
  const candidates =
    process.platform === 'win32'
      ? [
          process.env.LOCALAPPDATA
            ? path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe')
            : '',
          path.join(home, 'AppData', 'Local', 'agy', 'bin', 'agy.exe'),
          path.join(home, '.local', 'bin', 'agy.exe'),
          path.join(home, '.gemini', 'bin', 'agy.exe'),
          path.join(home, 'AppData', 'Local', 'Programs', 'Antigravity', 'bin', 'agy.exe'),
        ].filter(Boolean)
      : [
          path.join(home, '.local', 'bin', 'agy'),
          path.join(home, '.gemini', 'bin', 'agy'),
          '/usr/local/bin/agy',
          '/opt/homebrew/bin/agy',
          '/Applications/Antigravity.app/Contents/Resources/app/bin/agy',
          '/Applications/Antigravity IDE.app/Contents/Resources/app/bin/agy',
        ];

  for (const candidate of candidates) {
    try {
      if (fileExistsSync(candidate)) {
        return candidate;
      }
    } catch {
      // ignore
    }
  }

  return custom || 'agy';
}

export async function fetchOfficialModels(
  binaryPath: string,
  forceRefresh = false,
): Promise<OfficialModelsResult> {
  const now = Date.now();
  if (!forceRefresh && cachedModels && cachedModels.expiresAt > now) {
    return cachedModels.data;
  }

  try {
    const res = await runProcess(binaryPath, ['models'], {
      timeoutMs: 20_000,
      maxOutputBytes: 64 * 1024,
    });
    const combined = `${res.stdout}\n${res.stderr}`;
    const models: AntigravityModelInfo[] = [];
    const seen = new Set<string>();

    for (const rawLine of combined.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.toLowerCase().startsWith('fetching') || line.startsWith('Usage')) {
        continue;
      }
      const tabParts = line
        .split('\t')
        .map((s) => s.trim())
        .filter(Boolean);
      if (tabParts.length >= 2) {
        const [id, label] = tabParts;
        if (!seen.has(id)) {
          seen.add(id);
          models.push(classifyModelInfo(id, label));
        }
        continue;
      }
      const multiSpace = line
        .split(/\s{2,}/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (multiSpace.length >= 2 && /^[a-z0-9._-]+$/i.test(multiSpace[0])) {
        const [id, label] = multiSpace;
        if (!seen.has(id)) {
          seen.add(id);
          models.push(classifyModelInfo(id, label));
        }
      }
    }

    if (models.length > 0) {
      const data: OfficialModelsResult = {
        source: 'official',
        fetchedAt: new Date().toISOString(),
        models,
      };
      cachedModels = { expiresAt: now + MODELS_CACHE_TTL_MS, data };
      saveOfficialDiskCache();
      return data;
    }

    return {
      source: 'fallback',
      fetchedAt: new Date().toISOString(),
      models: FALLBACK_MODEL_PRESETS,
      error: res.stderr.trim() || '未能从 agy models 解析到模型列表',
    };
  } catch (err) {
    return {
      source: 'fallback',
      fetchedAt: new Date().toISOString(),
      models: FALLBACK_MODEL_PRESETS,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function extractFirstJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    // find line starting with '{'
    for (const line of trimmed.split(/\r?\n/)) {
      const t = line.trim();
      if (t.startsWith('{') && t.endsWith('}')) {
        try {
          return JSON.parse(t) as Record<string, unknown>;
        } catch {
          // continue
        }
      }
    }
  }
  return null;
}

function parseAgyUsageTsv(raw: string): OfficialQuotaGroup[] {
  const groupMap = new Map<string, OfficialQuotaBucket[]>();
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split('\t').map((s) => s.trim());
    if (parts.length < 3) continue;
    const [groupName, bucketName, pctRaw, resetTime = ''] = parts;
    const pctNum = Number(pctRaw.replace(/%$/, ''));
    if (!Number.isFinite(pctNum)) continue;
    const clampedPct = Math.max(0, Math.min(100, pctNum));
    const lowerName = bucketName.toLowerCase();
    const win = lowerName.includes('five') || lowerName.includes('5h') ? '5h' : 'weekly';
    const prefix = groupName.toLowerCase().includes('claude') ? '3p' : 'gemini';
    const buckets = groupMap.get(groupName) ?? [];
    buckets.push({
      id: `${prefix}-${win}`,
      name: bucketName,
      description: '',
      window: win,
      remainingFraction: clampedPct / 100,
      remainingPercent: Number(clampedPct.toFixed(1)),
      resetTime,
    });
    groupMap.set(groupName, buckets);
  }
  return Array.from(groupMap.entries()).map(([name, buckets]) => ({
    name,
    description: '',
    buckets,
  }));
}

export async function fetchOfficialQuota(
  binaryPath: string,
  forceRefresh = false,
): Promise<OfficialQuotaInfo> {
  const now = Date.now();
  if (!forceRefresh && cachedQuota && cachedQuota.expiresAt > now) {
    return cachedQuota.data;
  }

  try {
    const [usageRes, creditsRes] = await Promise.all([
      runProcess(
        binaryPath,
        ['--print-timeout', '30s', '--output-format', 'json', '--print=/usage'],
        { timeoutMs: 35_000, maxOutputBytes: 128 * 1024 },
      ).catch((e) => ({
        exitCode: 1,
        stdout: '',
        stderr: e instanceof Error ? e.message : String(e),
      })),
      Promise.resolve(null),
    ]);

    const usageJson = extractFirstJsonObject(usageRes.stdout);
    const commandData = (
      usageJson?.command as { data?: { description?: string; groups?: unknown[] } } | undefined
    )?.data;

    let groups: OfficialQuotaGroup[] = [];
    if (Array.isArray(commandData?.groups)) {
      for (const g of commandData.groups) {
        const groupObj = g as {
          name?: string;
          description?: string;
          buckets?: Array<{
            id?: string;
            name?: string;
            description?: string;
            window?: string;
            remaining_fraction?: number;
            reset_time?: string;
          }>;
        };
        const buckets: OfficialQuotaBucket[] = [];
        if (Array.isArray(groupObj.buckets)) {
          for (const b of groupObj.buckets) {
            const frac =
              typeof b.remaining_fraction === 'number'
                ? Math.max(0, Math.min(1, b.remaining_fraction))
                : 0;
            buckets.push({
              id: String(b.id || b.window || 'bucket'),
              name: String(b.name || b.id || 'Limit'),
              description: String(b.description || ''),
              window: String(b.window || ''),
              remainingFraction: frac,
              remainingPercent: Number((frac * 100).toFixed(1)),
              resetTime: String(b.reset_time || ''),
            });
          }
        }
        groups.push({
          name: String(groupObj.name || 'Models'),
          description: String(groupObj.description || ''),
          buckets,
        });
      }
    }

    let description = String(commandData?.description || '');
    let fallbackErr = '';
    if (groups.length < 2) {
      const tsvRes = await runProcess(binaryPath, ['usage'], {
        timeoutMs: 15_000,
        maxOutputBytes: 64 * 1024,
      }).catch((e) => ({
        exitCode: 1,
        stdout: '',
        stderr: e instanceof Error ? e.message : String(e),
      }));
      if (tsvRes.exitCode === 0 && tsvRes.stdout.trim()) {
        const tsvGroups = parseAgyUsageTsv(tsvRes.stdout);
        const existingNames = new Set(groups.map((g) => g.name));
        for (const tg of tsvGroups) {
          if (!existingNames.has(tg.name)) {
            groups.push(tg);
          }
        }
      } else if (tsvRes.stderr?.trim()) {
        fallbackErr = tsvRes.stderr.trim();
      }
      if (!description && typeof usageJson?.response === 'string') {
        description = '';
      }
    }

    let credits: OfficialQuotaInfo['credits'] = null;
    void creditsRes;

    if (groups.length > 0) {
      const data: OfficialQuotaInfo = {
        source: 'official',
        fetchedAt: new Date().toISOString(),
        description,
        groups,
        credits,
      };
      cachedQuota = { expiresAt: now + QUOTA_CACHE_TTL_MS, data };
      saveOfficialDiskCache();
      return data;
    }

    return (
      cachedQuota?.data ?? {
        source: 'unavailable',
        fetchedAt: new Date().toISOString(),
        description: '',
        groups: [],
        credits: null,
        error: fallbackErr || usageRes.stderr?.trim() || '官方 /usage 接口未返回额度分组',
      }
    );
  } catch (err) {
    return (
      cachedQuota?.data ?? {
        source: 'unavailable',
        fetchedAt: new Date().toISOString(),
        description: '',
        groups: [],
        credits: null,
        error: err instanceof Error ? err.message : String(err),
      }
    );
  }
}

export async function getOfficialAntigravitySnapshot(
  configStore: ConfigStore,
  forceRefresh = false,
  cachedOnly = false,
) {
  const cfg = configStore.get();
  const binPath = resolveAgyExecutable(cfg.antigravity.binaryPath);

  if (cachedOnly) {
    const modelsRes: OfficialModelsResult = cachedModels?.data ?? {
      source: 'fallback',
      fetchedAt: '',
      models: FALLBACK_MODEL_PRESETS,
    };
    const quotaRes: OfficialQuotaInfo = cachedQuota?.data ?? {
      source: 'unavailable',
      fetchedAt: '',
      description: '',
      groups: [],
      credits: null,
    };
    let activeModel = cfg.antigravity.activeModel || '';
    if (
      modelsRes.models.length > 0 &&
      (!activeModel || !modelsRes.models.some((m) => m.id === activeModel))
    ) {
      activeModel = modelsRes.models[0].id;
    }
    return {
      installed: fileExistsSync(binPath),
      version: null as string | null,
      binaryPath: binPath,
      activeModel,
      activeModelMeta: getModelMeta(activeModel),
      defaultWorkspace: cfg.antigravity.defaultWorkspace || cfg.terminal.defaultCwd,
      models: modelsRes,
      quota: quotaRes,
      telemetry: buildLocalTelemetry(configStore),
      fromCache: true,
    };
  }

  const [modelsRes, quotaRes, versionRes] = await Promise.all([
    fetchOfficialModels(binPath, forceRefresh),
    fetchOfficialQuota(binPath, forceRefresh),
    runProcess(binPath, ['--version'], { timeoutMs: 4000, maxOutputBytes: 4096 }).catch(() => null),
  ]);

  let activeModel = cfg.antigravity.activeModel || '';
  if (
    modelsRes.models.length > 0 &&
    (!activeModel || !modelsRes.models.some((m) => m.id === activeModel))
  ) {
    activeModel = modelsRes.models[0].id;
  }

  const installed = Boolean(versionRes && versionRes.exitCode === 0);
  const version = installed
    ? (versionRes!.stdout || versionRes!.stderr).trim().split(/\r?\n/)[0]
    : null;

  return {
    installed,
    version,
    binaryPath: binPath,
    activeModel,
    activeModelMeta: getModelMeta(activeModel),
    defaultWorkspace: cfg.antigravity.defaultWorkspace || cfg.terminal.defaultCwd,
    models: modelsRes,
    quota: quotaRes,
    telemetry: buildLocalTelemetry(configStore),
    fromCache: false,
  };
}

function buildLocalTelemetry(configStore: ConfigStore) {
  const agyCfg = configStore.get().antigravity;
  const todayKey = getTodayKey();
  const monthPrefix = getMonthPrefix();

  const savedToday = usageStore.daily[todayKey] ?? {
    inputTokens: 0,
    outputTokens: 0,
    thinkingTokens: 0,
    cacheReadTokens: 0,
    totalTokens: 0,
    tasks: 0,
    successTasks: 0,
  };

  let liveInput = 0;
  let liveOutput = 0;
  let liveThinking = 0;
  let liveCacheRead = 0;
  let liveTasks = 0;
  for (const t of taskHistory) {
    if (t.status === 'running') {
      liveInput += t.inputTokens;
      liveOutput += t.outputTokens;
      liveThinking += t.thinkingTokens;
      liveCacheRead += t.cacheReadTokens;
      liveTasks += 1;
    }
  }

  const todayInputTokens = savedToday.inputTokens + liveInput;
  const todayOutputTokens = savedToday.outputTokens + liveOutput;
  const todayThinkingTokens = (savedToday.thinkingTokens || 0) + liveThinking;
  const todayCacheReadTokens = (savedToday.cacheReadTokens || 0) + liveCacheRead;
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
    .slice(0, 14)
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
      thinkingTokens: todayThinkingTokens,
      cacheReadTokens: todayCacheReadTokens,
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
      thinkingTokens: usageStore.totalThinkingTokens + liveThinking,
      cacheReadTokens: usageStore.totalCacheReadTokens + liveCacheRead,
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
  const convertUri = (uri: string): string => {
    const trimmed = uri.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('file://')) {
      try {
        return fileURLToPath(trimmed);
      } catch {
        const decoded = decodeURIComponent(trimmed.replace(/^file:\/\//i, ''));
        if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(decoded)) {
          return decoded.slice(1).replace(/\//g, '\\');
        }
        return decoded;
      }
    }
    return trimmed;
  };
  try {
    const arr = JSON.parse(raw) as unknown;
    if (Array.isArray(arr) && typeof arr[0] === 'string') {
      return convertUri(arr[0]);
    }
  } catch {
    // ignore
  }
  return convertUri(raw || '');
}

const TITLES_FILE_PATH = path.join(
  os.homedir(),
  '.local-system-mcp',
  'logs',
  'antigravity-titles.json',
);

function loadCustomTitles(): Record<string, string> {
  try {
    if (!fsSync.existsSync(TITLES_FILE_PATH)) return {};
    const parsed = JSON.parse(fsSync.readFileSync(TITLES_FILE_PATH, 'utf8')) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {
    // ignore corrupt titles store
  }
  return {};
}

let customTitlesStore: Record<string, string> = loadCustomTitles();

function saveCustomTitles(): void {
  try {
    fsSync.mkdirSync(path.dirname(TITLES_FILE_PATH), { recursive: true });
    fsSync.writeFileSync(
      TITLES_FILE_PATH,
      `${JSON.stringify(customTitlesStore, null, 2)}\n`,
      'utf8',
    );
  } catch {
    // non-blocking
  }
}

export function renameAntigravityConversation(
  conversationId: string,
  title: string,
): { conversationId: string; title: string } {
  const id = conversationId.trim();
  const cleanTitle = title.trim().slice(0, 120);
  if (!id) throw new Error('conversationId 不能为空');
  if (cleanTitle) {
    customTitlesStore[id] = cleanTitle;
  } else {
    delete customTitlesStore[id];
  }
  saveCustomTitles();
  return { conversationId: id, title: cleanTitle };
}

function getConversationDbSources(): Array<{ source: 'cli' | 'ide'; dbPath: string }> {
  const home = os.homedir();
  const candidates: Array<{ source: 'cli' | 'ide'; dbPath: string }> = [
    {
      source: 'cli',
      dbPath: path.join(home, '.gemini', 'antigravity-cli', 'conversation_summaries.db'),
    },
    {
      source: 'ide',
      dbPath: path.join(home, '.gemini', 'antigravity', 'conversation_summaries.db'),
    },
  ];
  return candidates.filter((c) => fsSync.existsSync(c.dbPath));
}

type NodeSqliteDatabaseSync = {
  exec(sql: string): void;
  prepare(sql: string): { all(): unknown[] };
  close(): void;
};

async function runSqliteJsonQuery<T>(
  sqlite: string,
  dbPath: string,
  sql: string,
  timeoutMs = 8000,
  maxOutputBytes = 2 * 1024 * 1024,
): Promise<T[]> {
  // Prefer Node.js built-in node:sqlite (Node 22+) so Windows/Linux work without external sqlite3 CLI
  try {
    const mod = (await import('node:sqlite' as string)) as {
      DatabaseSync?: new (p: string, opts?: { readOnly?: boolean }) => NodeSqliteDatabaseSync;
    };
    if (mod.DatabaseSync) {
      const db = new mod.DatabaseSync(dbPath, { readOnly: true });
      try {
        db.exec('PRAGMA busy_timeout = 3000;');
        const rows = db.prepare(sql).all();
        return rows.map((r) =>
          r && typeof r === 'object' ? { ...(r as Record<string, unknown>) } : r,
        ) as T[];
      } finally {
        try {
          db.close();
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // Fall back to sqlite3 CLI if node:sqlite is unavailable or fails
  }

  // Use PRAGMA query_only = ON with normal file path so SQLite reads -wal/-shm cleanly
  // without ever writing to the DB (file:...?mode=ro fails on WAL when -shm is absent)
  const res = await runProcess(
    sqlite,
    ['-json', '-cmd', '.timeout 3000', dbPath, `PRAGMA query_only = ON; ${sql}`],
    {
      timeoutMs,
      maxOutputBytes,
    },
  ).catch(() => null);
  if (res && res.exitCode === 0) {
    const trimmed = res.stdout.trim();
    if (!trimmed) return [];
    try {
      return JSON.parse(trimmed) as T[];
    } catch {
      // fall through
    }
  }
  // Fallback to immutable mode if locked by active IDE/CLI process
  const immUri = `file:${dbPath}?mode=ro&immutable=1`;
  const fallback = await runProcess(sqlite, ['-json', immUri, sql], {
    timeoutMs,
    maxOutputBytes,
  }).catch(() => null);
  if (fallback && fallback.exitCode === 0 && fallback.stdout.trim()) {
    try {
      return JSON.parse(fallback.stdout) as T[];
    } catch {
      return [];
    }
  }
  return [];
}

function deriveFallbackTitle(rawTitle: string, preview: string, firstUserBody: string): string {
  const t = (rawTitle || '').trim();
  if (t) return t;
  const src = (preview || firstUserBody || '').replace(/\s+/g, ' ').trim();
  if (!src) return '未命名会话';
  return src.length > 42 ? `${src.slice(0, 42)}…` : src;
}

export async function listAntigravityConversations(
  limit = 25,
  contextWindow = 512_000,
): Promise<AntigravityConversationInfo[]> {
  const sources = getConversationDbSources();
  if (!sources.length) return [];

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
      COALESCE(fts.agent_chars, 0) AS agent_chars,
      COALESCE(fts.first_user_body, '') AS first_user_body
    FROM conversation_summaries cs
    LEFT JOIN (
      SELECT
        conversation_id,
        SUM(length(user_body)) AS user_chars,
        SUM(length(agent_body)) AS agent_chars,
        MAX(CASE WHEN length(user_body) > 0 THEN user_body ELSE '' END) AS first_user_body
      FROM conversations_fts
      GROUP BY conversation_id
    ) fts ON cs.conversation_id = fts.conversation_id
    WHERE cs.step_count > 0
       OR length(COALESCE(cs.title, '')) > 0
       OR length(COALESCE(cs.preview, '')) > 0
       OR COALESCE(fts.user_chars, 0) > 0
       OR COALESCE(fts.agent_chars, 0) > 0
    ORDER BY cs.last_modified_time DESC
    LIMIT ${safeLimit};
  `;

  type Row = {
    conversation_id: string;
    title: string;
    preview: string;
    step_count: number;
    status: string;
    workspace_uris: string;
    last_modified_time: string;
    parent_conversation_id: string | null;
    user_chars: number;
    agent_chars: number;
    first_user_body: string;
  };

  const results = await Promise.all(
    sources.map(async ({ source, dbPath }) => {
      const rows = await runSqliteJsonQuery<Row>(sqlite, dbPath, sql, 8000, 2 * 1024 * 1024);
      return rows.map((r): AntigravityConversationInfo => {
        const stepCount = Number(r.step_count) || 0;
        const estInput = Math.max(Math.round((Number(r.user_chars) || 0) / 2.2), stepCount * 220);
        const estOutput = Math.max(Math.round((Number(r.agent_chars) || 0) / 2.2), stepCount * 380);
        const estTotal = estInput + estOutput;
        const occupancyPercent = Number(
          Math.min(100, (estTotal / Math.max(10_000, contextWindow)) * 100).toFixed(2),
        );
        const customTitle = customTitlesStore[r.conversation_id];
        return {
          id: r.conversation_id,
          title: customTitle || deriveFallbackTitle(r.title, r.preview, r.first_user_body || ''),
          preview: (r.preview || r.first_user_body || '').trim().slice(0, 160),
          stepCount,
          status: r.status || 'UNKNOWN',
          workspace: parseWorkspaceUri(r.workspace_uris || ''),
          lastModifiedTime: r.last_modified_time || '',
          parentConversationId: r.parent_conversation_id || null,
          source,
          estimatedInputTokens: estInput,
          estimatedOutputTokens: estOutput,
          estimatedTotalTokens: estTotal,
          contextWindow,
          occupancyPercent,
        };
      });
    }),
  );

  // Merge entries from cli and ide for the same conversation ID, preferring richer metadata
  const merged = new Map<string, AntigravityConversationInfo>();
  for (const list of results) {
    for (const item of list) {
      const existing = merged.get(item.id);
      if (!existing) {
        merged.set(item.id, item);
        continue;
      }
      const pickTitle =
        customTitlesStore[item.id] ||
        (existing.title && existing.title !== '未命名会话' ? existing.title : item.title);
      const pickPreview = existing.preview || item.preview;
      const pickStepCount = Math.max(existing.stepCount, item.stepCount);
      const pickEstTotal = Math.max(existing.estimatedTotalTokens, item.estimatedTotalTokens);
      const pickLastModified =
        item.lastModifiedTime > existing.lastModifiedTime
          ? item.lastModifiedTime
          : existing.lastModifiedTime;
      merged.set(item.id, {
        ...existing,
        title: pickTitle || '未命名会话',
        preview: pickPreview,
        stepCount: pickStepCount,
        status: existing.status !== 'UNKNOWN' ? existing.status : item.status,
        workspace: existing.workspace || item.workspace,
        lastModifiedTime: pickLastModified,
        parentConversationId: existing.parentConversationId || item.parentConversationId,
        estimatedInputTokens: Math.max(existing.estimatedInputTokens, item.estimatedInputTokens),
        estimatedOutputTokens: Math.max(existing.estimatedOutputTokens, item.estimatedOutputTokens),
        estimatedTotalTokens: pickEstTotal,
        occupancyPercent: Math.max(existing.occupancyPercent, item.occupancyPercent),
      });
    }
  }

  return Array.from(merged.values())
    .sort((a, b) => b.lastModifiedTime.localeCompare(a.lastModifiedTime))
    .slice(0, safeLimit);
}

export interface AntigravityHistoryTurn {
  stepIndex: number;
  prompt: string;
  response: string;
}

function sliceBodyByByteOffsets(
  body: string,
  offsetsJson: string,
): Array<{ step: number; text: string }> {
  if (!body) return [];
  let pairs: Array<[number, number]> = [];
  try {
    const parsed = JSON.parse(offsetsJson || '[]') as unknown;
    if (Array.isArray(parsed)) {
      pairs = parsed
        .filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2)
        .map((p): [number, number] => [Number(p[0]) || 0, Number(p[1]) || 0])
        .sort((a, b) => a[1] - b[1]);
    }
  } catch {
    // fallback
  }
  if (!pairs.length) {
    return [{ step: 0, text: body.trim() }].filter((x) => x.text.length > 0);
  }
  const buf = Buffer.from(body, 'utf8');
  const out: Array<{ step: number; text: string }> = [];
  for (let i = 0; i < pairs.length; i += 1) {
    const [step, start] = pairs[i];
    const end = i + 1 < pairs.length ? pairs[i + 1][1] : buf.length;
    if (start >= buf.length || end <= start) continue;
    const text = buf.subarray(start, Math.min(end, buf.length)).toString('utf8').trim();
    if (text) {
      out.push({ step, text });
    }
  }
  return out;
}

async function readTranscriptTurnsFallback(
  conversationId: string,
): Promise<AntigravityHistoryTurn[]> {
  const candidates = [
    path.join(
      os.homedir(),
      '.gemini',
      'antigravity',
      'brain',
      conversationId,
      '.system_generated',
      'logs',
      'transcript.jsonl',
    ),
    path.join(
      os.homedir(),
      '.gemini',
      'antigravity-cli',
      'brain',
      conversationId,
      '.system_generated',
      'logs',
      'transcript.jsonl',
    ),
  ];

  for (const filePath of candidates) {
    if (!fsSync.existsSync(filePath)) continue;
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const turns: AntigravityHistoryTurn[] = [];
      let currentTurn: AntigravityHistoryTurn | null = null;
      for (const line of raw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        let rec: {
          step_index?: number;
          source?: string;
          type?: string;
          content?: string;
        };
        try {
          rec = JSON.parse(line) as typeof rec;
        } catch {
          continue;
        }
        const stepIdx = Number(rec.step_index ?? 0);
        if (rec.type === 'USER_INPUT' || rec.source === 'USER_EXPLICIT') {
          let text = String(rec.content || '');
          const reqMatch = text.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
          if (reqMatch) text = reqMatch[1].trim();
          if (text.trim()) {
            currentTurn = { stepIndex: stepIdx, prompt: text.trim(), response: '' };
            turns.push(currentTurn);
          }
        } else if (
          rec.source === 'MODEL' &&
          (rec.type === 'FINAL_RESPONSE' || rec.type === 'ASSISTANT_RESPONSE') &&
          typeof rec.content === 'string' &&
          rec.content.trim()
        ) {
          if (!currentTurn) {
            currentTurn = {
              stepIndex: stepIdx,
              prompt: '（历史会话上下文）',
              response: rec.content.trim(),
            };
            turns.push(currentTurn);
          } else {
            currentTurn.response = currentTurn.response
              ? `${currentTurn.response}\n\n${rec.content.trim()}`
              : rec.content.trim();
          }
        }
      }
      if (turns.length > 0) return turns;
    } catch {
      // ignore unreadable transcript
    }
  }
  return [];
}

/**
 * 读取指定 Antigravity 会话的完整历史多轮对话（基于 conversations_fts + step byte offsets，耗时 < 50ms）
 */
export async function getAntigravityConversationMessages(conversationId: string): Promise<{
  conversationId: string;
  title: string;
  workspace: string;
  stepCount: number;
  lastModifiedTime: string;
  source: 'cli' | 'ide';
  turns: AntigravityHistoryTurn[];
} | null> {
  const sources = getConversationDbSources();
  if (!sources.length) return null;

  const trimmedId = conversationId.trim();
  const safeId = trimmedId.replace(/'/g, "''");
  const sqlite = resolveExecutable('sqlite3');

  const metaSql = `
    SELECT conversation_id, title, preview, workspace_uris, step_count, last_modified_time
    FROM conversation_summaries
    WHERE conversation_id = '${safeId}'
    LIMIT 1;
  `;
  const ftsSql = `
    SELECT chunk_index, chunk_first_step, chunk_last_step, user_step_byte_offsets, agent_step_byte_offsets, user_body, agent_body
    FROM conversations_fts
    WHERE conversation_id = '${safeId}'
    ORDER BY chunk_index ASC;
  `;

  type MetaRow = {
    conversation_id: string;
    title: string;
    preview: string;
    workspace_uris: string;
    step_count: number;
    last_modified_time: string;
  };
  type FtsRow = {
    chunk_index: number;
    chunk_first_step: number;
    chunk_last_step: number;
    user_step_byte_offsets: string;
    agent_step_byte_offsets: string;
    user_body: string;
    agent_body: string;
  };

  let bestTurns: AntigravityHistoryTurn[] = [];
  let bestSource: 'cli' | 'ide' | null = null;
  let mergedTitle = '';
  let mergedPreview = '';
  let mergedWorkspace = '';
  let mergedStepCount = 0;
  let mergedLastModified = '';
  let foundAnyMeta = false;

  for (const { source, dbPath } of sources) {
    const [metaRows, ftsRows] = await Promise.all([
      runSqliteJsonQuery<MetaRow>(sqlite, dbPath, metaSql, 6000, 64 * 1024),
      runSqliteJsonQuery<FtsRow>(sqlite, dbPath, ftsSql, 8000, 4 * 1024 * 1024),
    ]);
    if (!metaRows.length && !ftsRows.length) continue;

    foundAnyMeta = true;
    const meta = metaRows[0];
    if (meta) {
      if (!mergedTitle && meta.title?.trim()) mergedTitle = meta.title.trim();
      if (!mergedPreview && meta.preview?.trim()) mergedPreview = meta.preview.trim();
      if (!mergedWorkspace && meta.workspace_uris) {
        mergedWorkspace = parseWorkspaceUri(meta.workspace_uris);
      }
      mergedStepCount = Math.max(mergedStepCount, Number(meta.step_count) || 0);
      if ((meta.last_modified_time || '') > mergedLastModified) {
        mergedLastModified = meta.last_modified_time || '';
      }
    }

    const events: Array<{ step: number; role: 'user' | 'agent'; text: string }> = [];
    for (const row of ftsRows) {
      for (const u of sliceBodyByByteOffsets(
        row.user_body || '',
        row.user_step_byte_offsets || '',
      )) {
        events.push({ step: u.step, role: 'user', text: u.text });
      }
      for (const a of sliceBodyByByteOffsets(
        row.agent_body || '',
        row.agent_step_byte_offsets || '',
      )) {
        events.push({ step: a.step, role: 'agent', text: a.text });
      }
    }

    events.sort((a, b) => a.step - b.step || (a.role === 'user' ? -1 : 1));

    const turns: AntigravityHistoryTurn[] = [];
    let currentTurn: AntigravityHistoryTurn | null = null;
    for (const ev of events) {
      if (ev.role === 'user') {
        currentTurn = { stepIndex: ev.step, prompt: ev.text, response: '' };
        turns.push(currentTurn);
      } else {
        if (!currentTurn) {
          currentTurn = { stepIndex: ev.step, prompt: '（历史会话上下文）', response: ev.text };
          turns.push(currentTurn);
        } else {
          currentTurn.response = currentTurn.response
            ? `${currentTurn.response}\n\n${ev.text}`
            : ev.text;
        }
      }
    }

    if (turns.length > bestTurns.length || bestSource === null) {
      bestTurns = turns;
      bestSource = source;
    }
  }

  if (bestTurns.length === 0) {
    const transcriptTurns = await readTranscriptTurnsFallback(trimmedId);
    if (transcriptTurns.length > 0) {
      bestTurns = transcriptTurns;
      bestSource = bestSource ?? 'ide';
      foundAnyMeta = true;
    }
  }

  if (!foundAnyMeta || !bestSource) return null;

  const customTitle = customTitlesStore[trimmedId];
  return {
    conversationId: trimmedId,
    title:
      customTitle || deriveFallbackTitle(mergedTitle, mergedPreview, bestTurns[0]?.prompt || ''),
    workspace: mergedWorkspace,
    stepCount: mergedStepCount,
    lastModifiedTime: mergedLastModified,
    source: bestSource,
    turns: bestTurns,
  };
}

async function readConversationContentForCompress(conversationId: string): Promise<{
  title: string;
  preview: string;
  stepCount: number;
  workspace: string;
  userBody: string;
  agentBody: string;
} | null> {
  const sources = getConversationDbSources();
  if (!sources.length) return null;

  const safeId = conversationId.replace(/'/g, "''");
  const sqlite = resolveExecutable('sqlite3');
  const sql = `
    SELECT
      cs.title,
      cs.preview,
      cs.step_count,
      cs.workspace_uris,
      COALESCE((SELECT group_concat(user_body, char(10)) FROM conversations_fts WHERE conversation_id = '${safeId}'), '') AS user_body,
      COALESCE((SELECT group_concat(agent_body, char(10)) FROM conversations_fts WHERE conversation_id = '${safeId}'), '') AS agent_body
    FROM conversation_summaries cs
    WHERE cs.conversation_id = '${safeId}'
    LIMIT 1;
  `;
  type Row = {
    title: string;
    preview: string;
    step_count: number;
    workspace_uris: string;
    user_body: string;
    agent_body: string;
  };
  let best: {
    title: string;
    preview: string;
    stepCount: number;
    workspace: string;
    userBody: string;
    agentBody: string;
  } | null = null;
  for (const { dbPath } of sources) {
    const rows = await runSqliteJsonQuery<Row>(sqlite, dbPath, sql, 8000, 1024 * 1024);
    if (!rows.length) continue;
    const row = rows[0];
    const candidate = {
      title:
        customTitlesStore[conversationId] ||
        deriveFallbackTitle(row.title, row.preview, row.user_body),
      preview: row.preview || '',
      stepCount: Number(row.step_count) || 0,
      workspace: parseWorkspaceUri(row.workspace_uris || ''),
      userBody: row.user_body || '',
      agentBody: row.agent_body || '',
    };
    const candidateLen = candidate.userBody.length + candidate.agentBody.length;
    const bestLen = best ? best.userBody.length + best.agentBody.length : -1;
    if (!best || candidateLen > bestLen) {
      best = candidate;
    }
  }
  return best;
}

function recordTask(task: AntigravityTaskRecord): void {
  taskHistory.unshift(task);
  if (taskHistory.length > MAX_TASK_HISTORY) {
    taskHistory.length = MAX_TASK_HISTORY;
  }
  saveTaskHistoryToDisk();
}

function summarizeTask(task: AntigravityTaskRecord) {
  return {
    id: task.id,
    triggerSource: task.triggerSource || 'mcp',
    prompt: task.prompt.length > 200 ? `${task.prompt.slice(0, 200)}...` : task.prompt,
    workspace: task.workspace,
    addDirs: task.addDirs,
    continueLatest: task.continueLatest,
    conversationId: task.conversationId ?? null,
    model: task.model,
    effort: task.effort ?? null,
    mode: task.mode ?? null,
    autoApprove: task.autoApprove,
    sandbox: task.sandbox,
    status: task.status,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt ?? null,
    durationMs: task.durationMs,
    exitCode: task.exitCode,
    outputLength: task.stdout.length,
    inputTokens: task.inputTokens,
    outputTokens: task.outputTokens,
    thinkingTokens: task.thinkingTokens,
    cacheReadTokens: task.cacheReadTokens,
    totalTokens: task.totalTokens,
    usageSource: task.usageSource,
    ttftMs: task.ttftMs,
    tokensPerSec: task.tokensPerSec,
    outputPreview: task.stdout.length > 400 ? `${task.stdout.slice(0, 400)}...` : task.stdout,
    error: task.error ?? null,
  };
}

/**
 * 构建 agy CLI 非交互执行参数（支持 --output-format stream-json、--model、--effort、--mode）
 * 注意：--print=<prompt> 必须绑定等号格式并放在末尾，避免 agy 把后续 flag 误识别为 prompt。
 */
export function buildAgyPrintArgs(opts: {
  prompt: string;
  timeoutSec: number;
  model?: string;
  effort?: string;
  mode?: string;
  outputFormat?: 'text' | 'json' | 'stream-json';
  autoApprove: boolean;
  sandbox: boolean;
  continueLatest: boolean;
  conversationId?: string;
  addDirs: string[];
}): string[] {
  const args: string[] = ['--print-timeout', `${opts.timeoutSec}s`];

  if (opts.outputFormat) {
    args.push('--output-format', opts.outputFormat);
  }
  if (opts.model && opts.model.trim()) {
    args.push('--model', opts.model.trim());
  }
  if (opts.effort && opts.effort.trim()) {
    args.push('--effort', opts.effort.trim());
  }
  if (opts.mode && opts.mode.trim()) {
    args.push('--mode', opts.mode.trim());
  }
  if (opts.autoApprove) {
    args.push('--dangerously-skip-permissions');
  }
  if (opts.sandbox) {
    args.push('--sandbox');
  }
  if (opts.conversationId && opts.conversationId.trim()) {
    args.push('--conversation', opts.conversationId.trim());
  } else if (opts.continueLatest) {
    args.push('--continue');
  }
  for (const dir of opts.addDirs) {
    args.push('--add-dir', dir);
  }

  args.push(`--print=${opts.prompt}`);
  return args;
}

export interface StreamTaskOptions {
  prompt: string;
  triggerSource?: 'mcp' | 'web';
  workspace?: string;
  addDirs?: string[];
  model?: string;
  effort?: string;
  mode?: string;
  continueLatest?: boolean;
  conversationId?: string;
  autoApprove?: boolean;
  sandbox?: boolean;
  timeoutSec?: number;
}

export interface StreamTaskCallbacks {
  onStart?: (payload: {
    taskId: string;
    model: string;
    workspace: string;
    startedAt: string;
  }) => void;
  onInit?: (payload: {
    taskId: string;
    conversationId: string;
    model: string;
    toolsCount: number;
    permissionMode: string;
  }) => void;
  onDelta?: (payload: {
    taskId: string;
    stepIndex: number;
    stepType: string;
    state: string;
    textDelta?: string;
    thinkingDelta?: string;
    toolName?: string;
    toolParameters?: Record<string, unknown>;
    toolOutput?: string;
    durationSeconds?: number;
    tokensPerSec: number;
    ttftMs: number | null;
    usage?: {
      inputTokens: number;
      outputTokens: number;
      thinkingTokens: number;
      cacheReadTokens: number;
      totalTokens: number;
    };
  }) => void;
  onStderr?: (payload: { taskId: string; text: string }) => void;
  onDone?: (task: AntigravityTaskRecord) => void;
}

export async function startAntigravityTaskStream(
  configStore: ConfigStore,
  options: StreamTaskOptions,
  callbacks: StreamTaskCallbacks = {},
): Promise<{ task: AntigravityTaskRecord; handle: StreamCommandHandle }> {
  const config = configStore.get();
  assertFeatureEnabled(config.antigravity.enabled, 'antigravity');

  const binPath = resolveAgyExecutable(config.antigravity.binaryPath);
  const targetWorkspace = await resolveAuthorizedPath(
    options.workspace || config.antigravity.defaultWorkspace || config.terminal.defaultCwd,
    config,
  );
  const workspaceStat = await fs.stat(targetWorkspace);
  if (!workspaceStat.isDirectory()) {
    throw new Error(`工作区路径不是文件夹: ${targetWorkspace}`);
  }

  const resolvedAddDirs: string[] = [];
  for (const dir of options.addDirs || []) {
    if (!dir || !dir.trim()) continue;
    const authDir = await resolveAuthorizedPath(dir, config);
    resolvedAddDirs.push(authDir);
  }

  const effectiveTimeoutSec = Math.min(
    Math.max(10, Math.round(options.timeoutSec ?? config.antigravity.defaultTimeoutSec ?? 300)),
    1800,
  );
  const effectiveAutoApprove = options.autoApprove ?? config.antigravity.autoApprovePermissions;
  const effectiveSandbox = options.sandbox ?? config.antigravity.sandbox;
  const effectiveModel = (options.model?.trim() || config.antigravity.activeModel || '').trim();
  const effectiveEffort = options.effort?.trim() || undefined;
  const effectiveMode = options.mode?.trim() || undefined;

  let effectivePrompt = options.prompt;
  let effectiveConversationId = options.conversationId?.trim() || undefined;

  if (effectiveConversationId) {
    const cliConvDir = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'conversations');
    const cliConvDb = path.join(cliConvDir, `${effectiveConversationId}.db`);
    const cliConvPb = path.join(cliConvDir, `${effectiveConversationId}.pb`);
    if (!fsSync.existsSync(cliConvDb) && !fsSync.existsSync(cliConvPb)) {
      // IDE-only conversation: carry recent turns as compact context so CLI can seamlessly continue
      const ideHistory = await getAntigravityConversationMessages(effectiveConversationId).catch(
        () => null,
      );
      if (ideHistory && ideHistory.turns.length > 0) {
        const recent = ideHistory.turns.slice(-4);
        const contextBlock = recent
          .map(
            (t, idx) =>
              `[历史轮次 ${idx + 1}]\n用户：${t.prompt.slice(0, 600)}\n助手：${t.response.slice(0, 1000)}`,
          )
          .join('\n\n');
        effectivePrompt = `以下是你与用户此前在 Antigravity 中的历史对话摘录（请无缝延续上下文回答最新指令）：\n\n${contextBlock}\n\n---\n最新用户指令：\n${options.prompt}`;
      }
      effectiveConversationId = undefined;
    }
  }

  const cliArgs = buildAgyPrintArgs({
    prompt: effectivePrompt,
    timeoutSec: effectiveTimeoutSec,
    model: effectiveModel || undefined,
    effort: effectiveEffort,
    mode: effectiveMode,
    outputFormat: 'stream-json',
    autoApprove: effectiveAutoApprove,
    sandbox: effectiveSandbox,
    continueLatest: Boolean(options.continueLatest),
    conversationId: effectiveConversationId,
    addDirs: resolvedAddDirs,
  });

  const taskId = `agy_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const startedMs = Date.now();
  const task: AntigravityTaskRecord = {
    id: taskId,
    triggerSource: options.triggerSource ?? 'mcp',
    prompt: options.prompt,
    workspace: targetWorkspace,
    addDirs: resolvedAddDirs,
    continueLatest: Boolean(options.continueLatest),
    conversationId: options.conversationId?.trim() || undefined,
    model: effectiveModel || 'default',
    effort: effectiveEffort,
    mode: effectiveMode,
    autoApprove: effectiveAutoApprove,
    sandbox: effectiveSandbox,
    status: 'running',
    startedAt: new Date(startedMs).toISOString(),
    durationMs: 0,
    exitCode: null,
    stdout: '',
    thinking: '',
    stderr: '',
    inputTokens: estimateTokens(options.prompt),
    outputTokens: 0,
    thinkingTokens: 0,
    cacheReadTokens: 0,
    totalTokens: estimateTokens(options.prompt),
    usageSource: 'estimated',
    ttftMs: null,
    tokensPerSec: 0,
    steps: [],
  };
  recordTask(task);

  runtimeLogger.info(
    'antigravity',
    `[${taskId}] 启动流式任务 model=${task.model} cwd=${targetWorkspace} prompt=${options.prompt.slice(0, 80)}`,
  );

  callbacks.onStart?.({
    taskId,
    model: task.model,
    workspace: targetWorkspace,
    startedAt: task.startedAt,
  });

  let lineBuffer = '';
  let firstTokenAt: number | null = null;
  let sawStreamJson = false;

  const processNdjsonLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('{')) {
      // Plain text fallback if CLI emits non-JSON diagnostic
      if (!sawStreamJson) {
        if (firstTokenAt === null) {
          firstTokenAt = Date.now();
          task.ttftMs = firstTokenAt - startedMs;
        }
        task.stdout += `${line}\n`;
        task.outputTokens = estimateTokens(task.stdout);
        task.totalTokens = task.inputTokens + task.outputTokens;
        const elapsedSec = Math.max(0.1, (Date.now() - firstTokenAt) / 1000);
        task.tokensPerSec = Number((task.outputTokens / elapsedSec).toFixed(1));
        callbacks.onDelta?.({
          taskId,
          stepIndex: 0,
          stepType: 'agent_response',
          state: 'ACTIVE',
          textDelta: `${line}\n`,
          tokensPerSec: task.tokensPerSec,
          ttftMs: task.ttftMs,
        });
      }
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }
    sawStreamJson = true;

    const eventType = String(parsed.event || '');
    if (eventType === 'init') {
      const convId = String(parsed.conversation_id || '');
      const initObj = (parsed.init || {}) as {
        model?: string;
        tools?: unknown[];
        permission_mode?: string;
      };
      if (convId) task.conversationId = convId;
      if (initObj.model) task.model = initObj.model;
      callbacks.onInit?.({
        taskId,
        conversationId: convId,
        model: task.model,
        toolsCount: Array.isArray(initObj.tools) ? initObj.tools.length : 0,
        permissionMode: String(initObj.permission_mode || ''),
      });
      return;
    }

    if (eventType === 'step_update') {
      const su = (parsed.step_update || {}) as {
        conversation_id?: string;
        step_index?: number;
        state?: string;
        step_type?: string;
        text_delta?: string;
        thinking_delta?: string;
        tool_name?: string;
        tool_info?: {
          name?: string;
          parameters?: Record<string, unknown>;
          output?: string;
        };
        duration_seconds?: number;
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
          thinking_tokens?: number;
          cache_read_tokens?: number;
          total_tokens?: number;
        };
      };
      if (su.conversation_id) task.conversationId = su.conversation_id;

      const stepIndex = Number(su.step_index ?? 0);
      const stepType = String(su.step_type || '');
      const state = String(su.state || '');
      const textDelta = typeof su.text_delta === 'string' ? su.text_delta : undefined;
      const thinkingDelta = typeof su.thinking_delta === 'string' ? su.thinking_delta : undefined;
      const toolName =
        typeof su.tool_name === 'string'
          ? su.tool_name
          : typeof su.tool_info?.name === 'string'
            ? su.tool_info.name
            : undefined;
      const toolParameters =
        su.tool_info?.parameters && typeof su.tool_info.parameters === 'object'
          ? su.tool_info.parameters
          : undefined;
      const toolOutput =
        typeof su.tool_info?.output === 'string' ? su.tool_info.output.slice(0, 6000) : undefined;
      const durationSeconds =
        typeof su.duration_seconds === 'number' ? su.duration_seconds : undefined;

      if (textDelta) {
        if (firstTokenAt === null) {
          firstTokenAt = Date.now();
          task.ttftMs = firstTokenAt - startedMs;
        }
        task.stdout += textDelta;
      }
      if (thinkingDelta) {
        if (firstTokenAt === null) {
          firstTokenAt = Date.now();
          task.ttftMs = firstTokenAt - startedMs;
        }
        task.thinking += thinkingDelta;
      }

      if (su.usage && typeof su.usage.total_tokens === 'number' && su.usage.total_tokens > 0) {
        task.inputTokens = Number(su.usage.input_tokens) || 0;
        task.outputTokens = Number(su.usage.output_tokens) || 0;
        task.thinkingTokens = Number(su.usage.thinking_tokens) || 0;
        task.cacheReadTokens = Number(su.usage.cache_read_tokens) || 0;
        task.totalTokens = Number(su.usage.total_tokens) || task.inputTokens + task.outputTokens;
        task.usageSource = 'official';
      } else if (textDelta || thinkingDelta) {
        task.outputTokens = estimateTokens(task.stdout + task.thinking);
        task.totalTokens = task.inputTokens + task.outputTokens;
      }

      if (firstTokenAt !== null && task.outputTokens > 0) {
        const genSec = Math.max(0.1, (Date.now() - firstTokenAt) / 1000);
        task.tokensPerSec = Number((task.outputTokens / genSec).toFixed(1));
      }

      // Record or update rich step summary (thinking phases + tool calls + output)
      const effectiveStepType =
        stepType === 'agent_response' && !textDelta && (su.usage?.thinking_tokens ?? 0) > 0
          ? 'thinking'
          : stepType;
      const existingStep = task.steps.find((s) => s.stepIndex === stepIndex);
      if (existingStep) {
        existingStep.state = state || existingStep.state;
        if (effectiveStepType) existingStep.stepType = effectiveStepType;
        if (toolName) existingStep.toolName = toolName;
        if (toolParameters) existingStep.toolParameters = toolParameters;
        if (toolOutput) existingStep.toolOutput = toolOutput;
        if (su.usage?.thinking_tokens) existingStep.thinkingTokens = su.usage.thinking_tokens;
        if (durationSeconds !== undefined) existingStep.durationSeconds = durationSeconds;
      } else if (effectiveStepType && effectiveStepType !== 'user_input') {
        task.steps.push({
          stepIndex,
          stepType: effectiveStepType,
          state,
          toolName,
          toolParameters,
          toolOutput,
          thinkingTokens: su.usage?.thinking_tokens,
          durationSeconds,
        });
      }

      callbacks.onDelta?.({
        taskId,
        stepIndex,
        stepType: effectiveStepType,
        state,
        textDelta,
        thinkingDelta,
        toolName,
        toolParameters,
        toolOutput,
        durationSeconds,
        tokensPerSec: task.tokensPerSec,
        ttftMs: task.ttftMs,
        usage:
          su.usage && typeof su.usage.total_tokens === 'number'
            ? {
                inputTokens: task.inputTokens,
                outputTokens: task.outputTokens,
                thinkingTokens: task.thinkingTokens,
                cacheReadTokens: task.cacheReadTokens,
                totalTokens: task.totalTokens,
              }
            : undefined,
      });
      return;
    }

    if (eventType === 'result') {
      const resObj = (parsed.result || {}) as {
        conversation_id?: string;
        status?: string;
        response?: string;
        duration_seconds?: number;
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
          thinking_tokens?: number;
          cache_read_tokens?: number;
          total_tokens?: number;
        };
      };
      if (resObj.conversation_id) task.conversationId = resObj.conversation_id;
      if (typeof resObj.response === 'string' && resObj.response.length > task.stdout.length) {
        task.stdout = resObj.response;
      }
      if (resObj.usage && typeof resObj.usage.total_tokens === 'number') {
        task.inputTokens = Number(resObj.usage.input_tokens) || 0;
        task.outputTokens = Number(resObj.usage.output_tokens) || 0;
        task.thinkingTokens = Number(resObj.usage.thinking_tokens) || 0;
        task.cacheReadTokens = Number(resObj.usage.cache_read_tokens) || 0;
        task.totalTokens =
          Number(resObj.usage.total_tokens) || task.inputTokens + task.outputTokens;
        task.usageSource = 'official';
      }
      if (typeof resObj.duration_seconds === 'number' && resObj.duration_seconds > 0) {
        const genSec = Math.max(
          0.1,
          firstTokenAt !== null ? (Date.now() - firstTokenAt) / 1000 : resObj.duration_seconds,
        );
        if (task.outputTokens > 0) {
          task.tokensPerSec = Number((task.outputTokens / genSec).toFixed(1));
        }
      }
    }
  };

  const handle = startProcessStream(binPath, cliArgs, {
    cwd: targetWorkspace,
    timeoutMs: (effectiveTimeoutSec + 20) * 1000,
    maxOutputBytes: MAX_OUTPUT_BYTES,
    runId: taskId,
    onChunk: (stream, text) => {
      if (stream === 'stdout') {
        lineBuffer += text;
        const lines = lineBuffer.split(/\r?\n/);
        lineBuffer = lines.pop() ?? '';
        for (const line of lines) {
          processNdjsonLine(line);
        }
      } else {
        task.stderr += text;
        callbacks.onStderr?.({ taskId, text });
      }
    },
  });

  activeHandles.set(taskId, handle);

  void handle.promise
    .then((result) => {
      activeHandles.delete(taskId);
      if (lineBuffer.trim()) {
        processNdjsonLine(lineBuffer);
        lineBuffer = '';
      }
      task.durationMs = result.durationMs;
      task.exitCode = result.exitCode;
      task.finishedAt = new Date().toISOString();

      if (task.usageSource !== 'official') {
        task.outputTokens = estimateTokens(task.stdout + task.thinking);
        task.totalTokens = task.inputTokens + task.outputTokens;
      }

      if (task.outputTokens > 0 && task.tokensPerSec === 0) {
        const effectiveGenSec = Math.max(
          0.1,
          firstTokenAt !== null ? (Date.now() - firstTokenAt) / 1000 : result.durationMs / 1000,
        );
        task.tokensPerSec = Number((task.outputTokens / effectiveGenSec).toFixed(1));
      }

      if (task.status === 'cancelled') {
        // preserve
      } else if (result.timedOut) {
        task.status = 'timeout';
        task.error = `任务执行超时（>${effectiveTimeoutSec}s）`;
      } else if (result.exitCode === 0) {
        task.status = 'completed';
      } else {
        task.status = 'failed';
        task.error = task.stderr.trim() || `agy 进程异常退出（exitCode=${result.exitCode}）`;
      }

      commitTaskUsage(task);
      invalidateOfficialCache();
      runtimeLogger.info(
        'antigravity',
        `[${taskId}] 任务结束 status=${task.status} tokens=${task.totalTokens}(${task.usageSource}) speed=${task.tokensPerSec}tok/s duration=${result.durationMs}ms`,
      );
      callbacks.onDone?.(task);
    })
    .catch((err) => {
      activeHandles.delete(taskId);
      task.status = 'failed';
      task.finishedAt = new Date().toISOString();
      task.error = err instanceof Error ? err.message : String(err);
      commitTaskUsage(task);
      callbacks.onDone?.(task);
    });

  return { task, handle };
}

export function cancelAntigravityTaskById(taskId: string): {
  success: boolean;
  taskId: string;
  status?: AntigravityTaskStatus;
  message?: string;
} {
  const id = taskId.trim();
  const task = taskHistory.find((t) => t.id === id);
  const handle = activeHandles.get(id);
  if (!handle || !task) {
    return {
      success: false,
      taskId: id,
      message: '任务不存在或已结束。',
    };
  }
  task.status = 'cancelled';
  task.error = '任务已被用户手动中止';
  const cancelled = handle.cancel('user-cancel');
  runtimeLogger.warn('antigravity', `[${id}] 任务已被手动中止`);
  return {
    success: cancelled,
    taskId: id,
    status: task.status,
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
      title: 'Check Antigravity CLI Status, Official Models & Quota',
      description:
        '检查本机 Antigravity CLI (agy) 的安装路径、版本、官方可用模型列表、官方余量与重置时间、AI Credits、Token 用量与输出速度统计。',
      category: 'antigravity',
      auditCategory: 'read',
      inputSchema: {
        forceRefresh: z
          .boolean()
          .optional()
          .default(false)
          .describe('是否强制刷新官方模型与额度缓存'),
      },
    },
    async ({ forceRefresh }) => {
      try {
        const config = configStore.get();
        const binPath = resolveAgyExecutable(config.antigravity.binaryPath);
        const versionRes = await runProcess(binPath, ['--version'], {
          timeoutMs: 5000,
          maxOutputBytes: 4096,
        }).catch(() => null);

        const installed = Boolean(versionRes && versionRes.exitCode === 0);
        const versionText = installed
          ? (versionRes!.stdout || versionRes!.stderr).trim().split(/\r?\n/)[0]
          : null;

        const [officialModels, officialQuota] = installed
          ? await Promise.all([
              fetchOfficialModels(binPath, forceRefresh),
              fetchOfficialQuota(binPath, forceRefresh),
            ])
          : [
              {
                source: 'fallback' as const,
                fetchedAt: new Date().toISOString(),
                models: FALLBACK_MODEL_PRESETS,
              },
              {
                source: 'unavailable' as const,
                fetchedAt: new Date().toISOString(),
                description: '',
                groups: [],
                credits: null,
              },
            ];

        let activeModel = config.antigravity.activeModel || '';
        if (
          officialModels.models.length > 0 &&
          (!activeModel || !officialModels.models.some((m) => m.id === activeModel))
        ) {
          activeModel = officialModels.models[0].id;
        }
        const activeModelMeta = getModelMeta(activeModel);
        const conversations = await listAntigravityConversations(15, activeModelMeta.contextWindow);

        return formatJsonResult({
          enabled: config.antigravity.enabled,
          installed,
          binaryPath: binPath,
          version: versionText,
          activeModel,
          activeModelMeta,
          availableModels: officialModels.models,
          modelsSource: officialModels.source,
          officialQuota,
          defaultWorkspace: config.antigravity.defaultWorkspace || config.terminal.defaultCwd,
          defaultTimeoutSec: config.antigravity.defaultTimeoutSec,
          autoApprove: config.antigravity.autoApprovePermissions,
          sandbox: config.antigravity.sandbox,
          runningTasks: taskHistory.filter((t) => t.status === 'running').length,
          recentTaskCount: taskHistory.length,
          conversationCount: conversations.length,
          quota: buildLocalTelemetry(configStore),
          installHint: installed
            ? null
            : '未检测到 agy 命令。请先安装 Antigravity CLI，或在「软件配置」中填写 agy 可执行文件完整路径。',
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
      title: 'Switch Active Antigravity Model',
      description: '快速切换 Antigravity 协同使用的官方目标模型，并同步保存到配置文件。',
      category: 'antigravity',
      auditCategory: 'control',
      inputSchema: {
        model: z.string().min(1).describe('官方模型 ID，如 gemini-4-hydrogen-high'),
        saveToFile: z
          .boolean()
          .optional()
          .default(true)
          .describe('是否同步持久化到 mcp-config.json（默认 true）'),
      },
    },
    async ({ model, saveToFile }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const nextModel = model.trim();
        configStore.update({
          antigravity: {
            activeModel: nextModel,
          },
        });
        if (saveToFile) {
          await configStore.saveToFile();
        }
        const meta = getModelMeta(nextModel);
        runtimeLogger.info('antigravity', `模型已切换为: ${nextModel}`);
        return formatJsonResult({
          success: true,
          activeModel: nextModel,
          modelMeta: meta,
          saved: saveToFile,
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
      title: 'List Antigravity Conversations & Context Occupancy',
      description:
        '读取本机 Antigravity 多对话历史列表，展示每个对话的工作区、步数、估算 Token 消耗与上下文窗口占用率。',
      category: 'antigravity',
      auditCategory: 'read',
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional().default(30).describe('返回会话条数上限'),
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
          activeModel: modelMeta.id,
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
      auditCategory: 'control',
      inputSchema: {
        conversationId: z.string().min(1).describe('要压缩的 Antigravity 会话 ID'),
        useAiSummary: z
          .boolean()
          .optional()
          .default(false)
          .describe('是否调用 agy 生成深度 AI 摘要（默认 false 使用极速本地结构化压缩）'),
      },
    },
    async ({ conversationId, useAiSummary }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const conv = await readConversationContentForCompress(conversationId.trim());
        if (!conv) {
          return formatJsonResult({
            success: false,
            conversationId,
            message: '未在本地 Antigravity 会话库中找到该对话 ID。',
          });
        }

        const rawText = `${conv.userBody}\n${conv.agentBody}`;
        const originalTokens = Math.max(estimateTokens(rawText), conv.stepCount * 600);

        const userLines = conv.userBody
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length > 2)
          .slice(0, 8);
        const agentLines = conv.agentBody
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length > 4)
          .slice(-8);

        let compressedSummary = [
          `# 会话上下文交接摘要（已压缩）`,
          `- 原会话 ID：\`${conversationId.trim()}\``,
          `- 会话标题：${conv.title}`,
          `- 工作区：\`${conv.workspace || '未指定'}\``,
          `- 历史步数：${conv.stepCount} 步（原估算约 ${originalTokens.toLocaleString()} Tokens）`,
          '',
          `## 关键用户诉求`,
          ...(userLines.length
            ? userLines.map((l, idx) => `${idx + 1}. ${l.slice(0, 180)}`)
            : [`1. ${conv.preview || conv.title}`]),
          '',
          `## 最新进展与结论`,
          ...(agentLines.length
            ? agentLines.map((l) => `- ${l.slice(0, 220)}`)
            : [`- ${conv.preview || '请基于上述工作区继续推进。'}`]),
          '',
          `> 请基于以上精简上下文继续处理我的下一条指令。`,
        ].join('\n');

        let mode: 'local-structured' | 'ai-distilled' = 'local-structured';

        if (useAiSummary) {
          const binPath = resolveAgyExecutable(config.antigravity.binaryPath);
          const aiPrompt = `请将以下历史对话极度精炼为不超过 300 字的结构化上下文交接摘要（包含：目标、已完成改动、关键文件路径、待办事项），直接输出 Markdown：\n\n标题：${conv.title}\n工作区：${conv.workspace}\n内容片段：\n${rawText.slice(0, 8000)}`;
          const args = buildAgyPrintArgs({
            prompt: aiPrompt,
            timeoutSec: 60,
            model: config.antigravity.activeModel || undefined,
            outputFormat: 'json',
            autoApprove: false,
            sandbox: true,
            continueLatest: false,
            addDirs: [],
          });
          const aiRes = await runProcess(binPath, args, {
            cwd:
              conv.workspace && fsSync.existsSync(conv.workspace)
                ? conv.workspace
                : config.terminal.defaultCwd,
            timeoutMs: 65_000,
            maxOutputBytes: 256 * 1024,
          }).catch(() => null);

          if (aiRes && aiRes.exitCode === 0) {
            const parsed = extractFirstJsonObject(aiRes.stdout);
            const respText =
              typeof parsed?.response === 'string' && parsed.response.trim()
                ? parsed.response.trim()
                : aiRes.stdout.trim();
            if (respText) {
              compressedSummary = respText;
              mode = 'ai-distilled';
            }
          }
        }

        const compressedTokens = estimateTokens(compressedSummary);
        const savedTokens = Math.max(0, originalTokens - compressedTokens);
        const savedPercent =
          originalTokens > 0 ? Number(((savedTokens / originalTokens) * 100).toFixed(1)) : 0;

        runtimeLogger.info(
          'antigravity',
          `压缩会话 ${conversationId.slice(0, 8)}: ${originalTokens} -> ${compressedTokens} tokens (释放 ${savedPercent}%)`,
        );

        return formatJsonResult({
          success: true,
          conversationId: conversationId.trim(),
          title: conv.title,
          workspace: conv.workspace,
          mode,
          originalTokens,
          compressedTokens,
          savedTokens,
          savedPercent,
          compressedSummary,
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
      title: 'Run Coding Task via Antigravity CLI',
      description:
        '指挥本机 Antigravity 内的 AI 模型执行编码、重构、调试或命令任务（使用 agy --output-format stream-json --print=<prompt> 非交互模式，支持官方模型切换、多对话恢复、同步/异步执行与官方精确 Token 统计）。',
      category: 'antigravity',
      auditCategory: 'exec',
      inputSchema: {
        prompt: z.string().min(1).describe('下发给 Antigravity 模型的完整任务指令'),
        workspace: z
          .string()
          .optional()
          .describe(
            '任务执行的目标项目工作区目录（须在允许目录白名单内，默认使用配置的默认工作区）',
          ),
        addDirs: z
          .array(z.string())
          .optional()
          .default([])
          .describe('可选额外加入上下文的目录列表（对应 agy --add-dir）'),
        model: z.string().optional().describe('可选指定官方模型 ID（不传则使用当前激活模型）'),
        effort: z
          .enum(['low', 'medium', 'high', 'xhigh', 'max'])
          .optional()
          .describe('可选推理强度（low|medium|high|xhigh|max）'),
        mode: z
          .enum(['accept-edits', 'auto', 'plan'])
          .optional()
          .describe('可选执行模式（accept-edits|auto|plan）'),
        continueLatest: z
          .boolean()
          .optional()
          .default(false)
          .describe('是否续接该工作区最近一次 Antigravity 对话（对应 --continue）'),
        conversationId: z
          .string()
          .optional()
          .describe('可选指定历史对话 ID 以恢复上下文（对应 --conversation）'),
        autoApprove: z
          .boolean()
          .optional()
          .describe('是否自动放行工具权限请求（对应 --dangerously-skip-permissions）'),
        sandbox: z.boolean().optional().describe('是否在受限沙盒模式下运行（对应 --sandbox）'),
        timeoutSec: z
          .number()
          .int()
          .min(10)
          .max(1800)
          .optional()
          .describe('超时时间（秒），范围 10~1800，默认读取配置'),
        background: z
          .boolean()
          .optional()
          .default(false)
          .describe('是否立即异步返回 taskId 并在后台运行（适合长耗时任务）'),
      },
    },
    async ({
      prompt,
      workspace,
      addDirs,
      model,
      effort,
      mode,
      continueLatest,
      conversationId,
      autoApprove,
      sandbox,
      timeoutSec,
      background,
    }) => {
      try {
        const { task, handle } = await startAntigravityTaskStream(configStore, {
          prompt,
          workspace,
          addDirs,
          model,
          effort,
          mode,
          continueLatest,
          conversationId,
          autoApprove,
          sandbox,
          timeoutSec,
        });

        if (background) {
          return formatJsonResult({
            taskId: task.id,
            status: 'running',
            background: true,
            workspace: task.workspace,
            model: task.model,
            startedAt: task.startedAt,
            message:
              '任务已在后台启动，请使用 antigravity_get_task 查询实时进度、Token 用量与输出。',
          });
        }

        await handle.promise;
        return formatJsonResult({
          taskId: task.id,
          status: task.status,
          conversationId: task.conversationId ?? null,
          workspace: task.workspace,
          model: task.model,
          exitCode: task.exitCode,
          durationMs: task.durationMs,
          inputTokens: task.inputTokens,
          outputTokens: task.outputTokens,
          thinkingTokens: task.thinkingTokens,
          cacheReadTokens: task.cacheReadTokens,
          totalTokens: task.totalTokens,
          usageSource: task.usageSource,
          ttftMs: task.ttftMs,
          tokensPerSec: task.tokensPerSec,
          stdout: task.stdout,
          thinking: task.thinking || undefined,
          stderr: task.stderr || undefined,
          error: task.error ?? null,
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
      description: '查询指定 Antigravity 任务的实时状态、官方 Token 用量、输出速度与完整输出内容。',
      category: 'antigravity',
      auditCategory: 'read',
      inputSchema: {
        taskId: z.string().min(1).describe('antigravity_run_task 返回的任务 ID'),
        tailChars: z
          .number()
          .int()
          .min(200)
          .max(200_000)
          .optional()
          .default(30_000)
          .describe('返回 stdout 末尾的最大字符数，默认 30000'),
      },
    },
    async ({ taskId, tailChars }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const task = taskHistory.find((t) => t.id === taskId.trim());
        if (!task) {
          throw new Error(`未找到 Antigravity 任务: ${taskId}`);
        }
        const out = task.stdout.length > tailChars ? task.stdout.slice(-tailChars) : task.stdout;
        return formatJsonResult({
          ...summarizeTask(task),
          promptFull: task.prompt,
          stdout: out,
          thinking: task.thinking || '',
          stdoutTruncated: task.stdout.length > tailChars,
          stderr: task.stderr,
          steps: task.steps,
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
        return formatJsonResult(cancelAntigravityTaskById(taskId));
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
