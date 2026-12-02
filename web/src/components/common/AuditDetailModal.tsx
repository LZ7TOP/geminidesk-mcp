import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Hash,
  Layers,
  Terminal,
  XCircle,
} from 'lucide-react';
import type { AuditEntry } from '../../types';
import { Badge, Button, ModalDialog } from '../ui';

const CATEGORY_LABELS: Record<AuditEntry['category'], string> = {
  read: '只读',
  write: '写入',
  delete: '删除',
  exec: '终端执行',
  control: '服务控制',
};

const SOURCE_LABELS: Record<AuditEntry['source'], string> = {
  mcp: 'MCP 客户端',
  ui: 'Web 控制台',
};

function formatArgsPayload(raw: string): {
  formatted: string;
  isJson: boolean;
  truncated: boolean;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { formatted: '{}', isJson: true, truncated: false };
  }
  const truncated = trimmed.endsWith('...');
  try {
    const parsed = JSON.parse(trimmed);
    return {
      formatted: JSON.stringify(parsed, null, 2),
      isJson: true,
      truncated: false,
    };
  } catch {
    return { formatted: trimmed, isJson: false, truncated };
  }
}

export function AuditDetailModal({
  entry,
  onClose,
  onPrev,
  onNext,
  currentIndex,
  totalCount,
  onCopied,
}: {
  entry: AuditEntry | null;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  currentIndex?: number;
  totalCount?: number;
  onCopied?: (message: string) => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const argsInfo = useMemo(
    () => (entry ? formatArgsPayload(entry.argsDetail ?? entry.argsSummary) : null),
    [entry],
  );

  const handleCopy = async (key: string, text: string, label: string) => {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    onCopied?.(`已复制${label}`);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1500);
  };

  const fullJsonText = useMemo(() => {
    if (!entry) return '';
    return JSON.stringify(entry, null, 2);
  }, [entry]);

  const localTime = useMemo(() => {
    if (!entry) return '-';
    const d = new Date(entry.timestamp);
    return Number.isNaN(d.getTime()) ? entry.timestamp : d.toLocaleString();
  }, [entry]);

  return (
    <ModalDialog
      open={Boolean(entry)}
      onClose={onClose}
      title={entry ? `操作审计详情 #${entry.id}` : '操作审计详情'}
      subtitle={entry?.action || ''}
      widthClass="w-[min(94vw,820px)]"
      footer={
        entry && (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {(onPrev || onNext) && (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!onPrev}
                    onClick={onPrev}
                    icon={<ChevronLeft className="h-3.5 w-3.5" />}
                  >
                    上一条
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!onNext}
                    onClick={onNext}
                    iconRight={<ChevronRight className="h-3.5 w-3.5" />}
                  >
                    下一条
                  </Button>
                  {currentIndex !== undefined && totalCount !== undefined && totalCount > 0 && (
                    <span className="ml-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {currentIndex + 1} / {totalCount}
                    </span>
                  )}
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleCopy('full', fullJsonText, '完整审计记录 JSON')}
                icon={
                  copiedKey === 'full' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )
                }
              >
                {copiedKey === 'full' ? '已复制 JSON' : '复制完整记录'}
              </Button>
              <Button variant="primary" size="sm" onClick={onClose}>
                关闭
              </Button>
            </div>
          </div>
        )
      }
    >
      {entry && argsInfo && (
        <div className="space-y-4">
          {/* Status & Tags Bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-3.5 py-2.5">
            <Badge tone={entry.success ? 'ok' : 'err'}>
              {entry.success ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
              <span>{entry.success ? '执行成功' : '执行失败'}</span>
            </Badge>
            <Badge tone="info">{SOURCE_LABELS[entry.source] || entry.source.toUpperCase()}</Badge>
            <Badge tone={entry.category === 'delete' ? 'warn' : 'neutral'}>
              {CATEGORY_LABELS[entry.category] || entry.category}
            </Badge>
            <span className="ml-auto inline-flex items-center gap-1 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              <Clock className="h-3.5 w-3.5" />
              <span>{entry.durationMs} ms</span>
            </span>
          </div>

          {/* Metadata Grid */}
          <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <Terminal className="h-3.5 w-3.5 text-indigo-500" />
                <span>操作名称 (Action)</span>
              </div>
              <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100 break-all">
                {entry.action}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <Clock className="h-3.5 w-3.5 text-sky-500" />
                <span>触发时间</span>
              </div>
              <div className="mt-1 font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                {localTime}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400">{entry.timestamp}</div>
            </div>

            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <Hash className="h-3.5 w-3.5 text-slate-400" />
                <span>记录编号</span>
              </div>
              <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                #{entry.id}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <Layers className="h-3.5 w-3.5 text-emerald-500" />
                <span>调用来源 / 分类</span>
              </div>
              <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                {SOURCE_LABELS[entry.source] || entry.source} ·{' '}
                {CATEGORY_LABELS[entry.category] || entry.category}
              </div>
            </div>
          </div>

          {/* Error Banner */}
          {entry.error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/8 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>错误信息</span>
                </div>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => void handleCopy('error', entry.error || '', '错误信息')}
                  icon={
                    copiedKey === 'error' ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )
                  }
                >
                  {copiedKey === 'error' ? '已复制' : '复制'}
                </Button>
              </div>
              <pre className="rounded-lg bg-rose-950/90 p-3 font-mono text-xs leading-relaxed text-rose-100 whitespace-pre-wrap break-all">
                {entry.error}
              </pre>
            </div>
          )}

          {/* Arguments Summary */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  调用参数详情
                </span>
                {argsInfo.isJson && <Badge tone="neutral">JSON</Badge>}
                {entry.argsDetail ? (
                  <Badge tone="ok">完整内容</Badge>
                ) : (
                  argsInfo.truncated && <Badge tone="warn">历史摘要（旧记录已截断）</Badge>
                )}
              </div>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => void handleCopy('args', argsInfo.formatted, '调用参数')}
                icon={
                  copiedKey === 'args' ? (
                    <Check className="h-3 w-3 text-emerald-500" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )
                }
              >
                {copiedKey === 'args' ? '已复制' : '复制参数'}
              </Button>
            </div>
            <pre className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap break-all">
              {argsInfo.formatted}
            </pre>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
