import fs from 'node:fs';
import path from 'node:path';
import type { ConfigStore } from '../config.js';

export type AuditSource = 'mcp' | 'ui';
export type AuditCategory = 'read' | 'write' | 'delete' | 'exec' | 'control';
export type AuditModule =
  | 'filesystem'
  | 'terminal'
  | 'services'
  | 'git'
  | 'mysql'
  | 'apps'
  | 'antigravity'
  | 'network'
  | 'clipboard'
  | 'docker'
  | 'browser'
  | 'extensions'
  | 'system';

export function inferAuditModule(action: string): AuditModule {
  const a = (action || '').toLowerCase();
  if (a.startsWith('fs_')) return 'filesystem';
  if (a.startsWith('terminal_')) return 'terminal';
  if (a.startsWith('services_')) return 'services';
  if (a.startsWith('git_')) return 'git';
  if (a.startsWith('mysql_')) return 'mysql';
  if (a.startsWith('apps_')) return 'apps';
  if (a.startsWith('antigravity_')) return 'antigravity';
  if (a.startsWith('net_')) return 'network';
  if (a.startsWith('clipboard_') || a.startsWith('desktop_')) return 'clipboard';
  if (a.startsWith('docker_')) return 'docker';
  if (a.startsWith('browser_')) return 'browser';
  if (a.startsWith('skills_') || a.startsWith('extensions_')) return 'extensions';
  return 'system';
}

export interface AuditEntry {
  id: number;
  timestamp: string;
  source: AuditSource;
  category: AuditCategory;
  module: AuditModule;
  action: string;
  argsSummary: string;
  argsDetail?: string;
  success: boolean;
  durationMs: number;
  error?: string;
}

export interface AuditStats {
  total: number;
  successCount: number;
  errorCount: number;
  avgDurationMs: number;
  byCategory: Record<AuditCategory, number>;
  bySource: Record<AuditSource, number>;
  byModule: Record<string, number>;
  logFile: {
    path: string;
    exists: boolean;
    sizeBytes: number;
  };
}

const MAX_DETAIL_CHARS = 256 * 1024;

function serializeArgsDetail(args: unknown): string {
  if (!args || typeof args !== 'object') return '{}';
  try {
    const raw = JSON.stringify(args);
    return raw.length > MAX_DETAIL_CHARS ? `${raw.slice(0, MAX_DETAIL_CHARS)}...` : raw;
  } catch {
    return '[unserializable]';
  }
}

function summarizeArgs(args: unknown): string {
  if (!args || typeof args !== 'object') return '{}';
  try {
    const raw = JSON.stringify(args);
    return raw.length > 260 ? `${raw.slice(0, 260)}...` : raw;
  } catch {
    return '[unserializable]';
  }
}

export class AuditLogger {
  private entries: AuditEntry[] = [];
  private nextId = 1;

  constructor(private readonly configStore: ConfigStore) {
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    const cfg = this.configStore.get().audit;
    if (!cfg.persistToFile || !fs.existsSync(cfg.logFilePath)) return;

    try {
      const raw = fs.readFileSync(cfg.logFilePath, 'utf8');
      const cutoff = Date.now() - cfg.retentionDays * 86_400_000;
      const loaded: AuditEntry[] = [];

      for (const line of raw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const parsed = JSON.parse(line) as Partial<AuditEntry>;
          if (!parsed.action || !parsed.timestamp) continue;
          const ts = Date.parse(parsed.timestamp);
          if (Number.isFinite(ts) && ts < cutoff) continue;
          loaded.push({
            id: typeof parsed.id === 'number' ? parsed.id : this.nextId,
            timestamp: parsed.timestamp,
            source: parsed.source === 'ui' ? 'ui' : 'mcp',
            category: parsed.category ?? 'write',
            module: parsed.module ?? inferAuditModule(parsed.action),
            action: parsed.action,
            argsSummary: parsed.argsSummary ?? '{}',
            argsDetail: typeof parsed.argsDetail === 'string' ? parsed.argsDetail : undefined,
            success: Boolean(parsed.success),
            durationMs: typeof parsed.durationMs === 'number' ? parsed.durationMs : 0,
            error: parsed.error,
          });
        } catch {
          continue;
        }
      }

      // File stores chronological lines; memory keeps newest first
      loaded.reverse();
      if (loaded.length > cfg.maxEntries) {
        loaded.length = cfg.maxEntries;
      }
      this.entries = loaded;
      const maxId = loaded.reduce((max, item) => Math.max(max, item.id), 0);
      this.nextId = maxId + 1;
    } catch {
      // Ignore unreadable history log file on startup
    }
  }

  private rewriteDiskFile(): void {
    const cfg = this.configStore.get().audit;
    if (!cfg.persistToFile) return;

    try {
      fs.mkdirSync(path.dirname(cfg.logFilePath), { recursive: true });
      const chronological = [...this.entries].reverse();
      const body = chronological.map((item) => JSON.stringify(item)).join('\n');
      fs.writeFileSync(cfg.logFilePath, body ? `${body}\n` : '', 'utf8');
    } catch {
      // Keep audit non-blocking if disk write fails
    }
  }

  private appendDiskEntry(entry: AuditEntry): void {
    const cfg = this.configStore.get().audit;
    if (!cfg.persistToFile) return;

    try {
      fs.mkdirSync(path.dirname(cfg.logFilePath), { recursive: true });
      fs.appendFileSync(cfg.logFilePath, `${JSON.stringify(entry)}\n`, 'utf8');
    } catch {
      // Ignore disk append failure
    }
  }

  record(entry: {
    source: AuditSource;
    category: AuditCategory;
    module?: AuditModule;
    action: string;
    args: unknown;
    success: boolean;
    durationMs: number;
    error?: string;
  }): void {
    const cfg = this.configStore.get().audit;
    if (!cfg.enabled) return;

    // Skip noisy read-only refreshes/inspections unless explicitly enabled
    if (entry.category === 'read' && !cfg.recordReads) {
      return;
    }

    const item: AuditEntry = {
      id: this.nextId++,
      timestamp: new Date().toISOString(),
      source: entry.source,
      category: entry.category,
      module: entry.module ?? inferAuditModule(entry.action),
      action: entry.action,
      argsSummary: summarizeArgs(entry.args),
      argsDetail: serializeArgsDetail(entry.args),
      success: entry.success,
      durationMs: entry.durationMs,
      error: entry.error,
    };

    this.entries.unshift(item);

    if (this.entries.length > cfg.maxEntries) {
      this.entries.length = cfg.maxEntries;
      this.rewriteDiskFile();
    } else {
      this.appendDiskEntry(item);
    }
  }

  list(options?: {
    limit?: number;
    source?: AuditSource;
    category?: AuditCategory;
    module?: string;
    status?: 'all' | 'success' | 'error';
    filter?: string;
  }): AuditEntry[] {
    let items = this.entries;
    if (options?.source) {
      items = items.filter((e) => e.source === options.source);
    }
    if (options?.category) {
      items = items.filter((e) => e.category === options.category);
    }
    if (options?.module) {
      items = items.filter((e) => (e.module || inferAuditModule(e.action)) === options.module);
    }
    if (options?.status === 'success') {
      items = items.filter((e) => e.success);
    } else if (options?.status === 'error') {
      items = items.filter((e) => !e.success);
    }
    if (options?.filter) {
      const needle = options.filter.toLowerCase();
      items = items.filter(
        (e) =>
          e.action.toLowerCase().includes(needle) ||
          (e.module || '').toLowerCase().includes(needle) ||
          e.argsSummary.toLowerCase().includes(needle) ||
          (e.argsDetail?.toLowerCase().includes(needle) ?? false) ||
          (e.error?.toLowerCase().includes(needle) ?? false),
      );
    }
    const limit = Math.max(1, Math.min(options?.limit ?? 100, 500));
    return items.slice(0, limit);
  }

  stats(): AuditStats {
    const cfg = this.configStore.get().audit;
    const byCategory: Record<AuditCategory, number> = {
      read: 0,
      write: 0,
      delete: 0,
      exec: 0,
      control: 0,
    };
    const bySource: Record<AuditSource, number> = {
      mcp: 0,
      ui: 0,
    };
    const byModule: Record<string, number> = {};

    let successCount = 0;
    let errorCount = 0;
    let durationSum = 0;

    for (const item of this.entries) {
      byCategory[item.category] = (byCategory[item.category] ?? 0) + 1;
      bySource[item.source] = (bySource[item.source] ?? 0) + 1;
      const mod = item.module || inferAuditModule(item.action);
      byModule[mod] = (byModule[mod] ?? 0) + 1;
      if (item.success) successCount += 1;
      else errorCount += 1;
      durationSum += item.durationMs;
    }

    let exists = false;
    let sizeBytes = 0;
    try {
      const stat = fs.statSync(cfg.logFilePath);
      exists = true;
      sizeBytes = stat.size;
    } catch {
      exists = false;
      sizeBytes = 0;
    }

    return {
      total: this.entries.length,
      successCount,
      errorCount,
      avgDurationMs: this.entries.length > 0 ? Math.round(durationSum / this.entries.length) : 0,
      byCategory,
      bySource,
      byModule,
      logFile: {
        path: cfg.logFilePath,
        exists,
        sizeBytes,
      },
    };
  }

  cleanup(options: {
    olderThanDays?: number;
    category?: AuditCategory;
    status?: 'success' | 'error';
    keepLatest?: number;
  }): { removed: number; remaining: number } {
    const before = this.entries.length;
    const cutoff =
      options.olderThanDays !== undefined
        ? Date.now() - options.olderThanDays * 86_400_000
        : undefined;

    let filtered = this.entries.filter((item) => {
      if (options.category && item.category === options.category) return false;
      if (options.status === 'success' && item.success) return false;
      if (options.status === 'error' && !item.success) return false;
      if (cutoff !== undefined) {
        const ts = Date.parse(item.timestamp);
        if (Number.isFinite(ts) && ts < cutoff) return false;
      }
      return true;
    });

    if (options.keepLatest !== undefined && options.keepLatest >= 0) {
      filtered = filtered.slice(0, options.keepLatest);
    }

    this.entries = filtered;
    this.rewriteDiskFile();
    return {
      removed: before - this.entries.length,
      remaining: this.entries.length,
    };
  }

  clear(): number {
    const count = this.entries.length;
    this.entries = [];
    this.rewriteDiskFile();
    return count;
  }
}
