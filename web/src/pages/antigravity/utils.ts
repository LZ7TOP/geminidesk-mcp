import { PRISM_THEMES, PRISM_THEME_STORAGE_KEY } from './constants';
import type { PrismThemeKey, ProcessStep } from './types';

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return Math.round(n).toLocaleString();
}

export function formatDuration(ms: number): string {
  if (!ms || ms < 0) return '0s';
  if (ms < 1000) return `${ms}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m ${s}s`;
}

export function formatResetCountdown(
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

export function formatRelTime(iso: string): string {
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

export function getBucketTone(remainingPercent: number): string {
  if (remainingPercent <= 15) return '#f43f5e';
  if (remainingPercent <= 35) return '#f59e0b';
  return '#10b981';
}

export function getInitialPrismTheme(): PrismThemeKey {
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

export function summarizeToolTarget(step: ProcessStep): string {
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
