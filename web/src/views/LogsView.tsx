import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Eraser, Eye, FileText, Pause, Play, RefreshCw, Trash2 } from 'lucide-react';
import { apiFetch, callTool, confirmDangerous, formatBytes } from '../lib/api';
import { useDebouncedValue } from '../lib/useDebouncedValue';
import type { AuditEntry, AuditStats, RuntimeLogEntry, SanitizedConfig } from '../types';
import {
  AuditDetailModal,
  Badge,
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  Card,
  inputCls,
  ModalDialog,
  SegmentedTabs,
  Select,
} from '../components/ui';

type LogsTab = 'live' | 'audit' | 'files';

interface ScannedLogFile {
  name: string;
  path: string;
  sizeBytes: number;
  ageDays: number;
  modifiedAt: string;
}

const CAT_LABELS: Record<string, string> = {
  read: '只读',
  write: '写入',
  delete: '删除',
  exec: '终端',
  control: '控制',
};

export function LogsView({
  config,
  liveLogs,
  liveConnected,
  livePaused,
  onToggleLivePause,
  onClearLiveLogs,
  notify,
}: {
  config: SanitizedConfig | null;
  liveLogs: RuntimeLogEntry[];
  liveConnected: boolean;
  livePaused: boolean;
  onToggleLivePause: () => void;
  onClearLiveLogs: () => Promise<void>;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}) {
  const [tab, setTab] = useState<LogsTab>('live');

  // Live stream filters
  const [levelFilter, setLevelFilter] = useState('');
  const [textFilter, setTextFilter] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const liveBoxRef = useRef<HTMLDivElement>(null);

  // Audit logs
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [auditStats, setAuditStats] = useState<AuditStats | null>(null);
  const [auditCat, setAuditCat] = useState('');
  const [auditSrc, setAuditSrc] = useState('');
  const [auditStatus, setAuditStatus] = useState('all');
  const [auditFilter, setAuditFilter] = useState('');
  const auditFilterDebounced = useDebouncedValue(auditFilter);
  const [selectedAuditId, setSelectedAuditId] = useState<number | null>(null);

  const selectedAuditIndex = useMemo(
    () =>
      selectedAuditId === null ? -1 : auditEntries.findIndex((item) => item.id === selectedAuditId),
    [auditEntries, selectedAuditId],
  );
  const selectedAuditEntry = selectedAuditIndex >= 0 ? auditEntries[selectedAuditIndex] : null;

  // Local log files
  const [scanDir, setScanDir] = useState('');
  const scanDirRef = useRef(scanDir);
  scanDirRef.current = scanDir;
  const [logFiles, setLogFiles] = useState<ScannedLogFile[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState('');

  const filteredLive = useMemo(() => {
    const q = textFilter.trim().toLowerCase();
    return liveLogs.filter((entry) => {
      if (levelFilter && entry.level !== levelFilter) return false;
      if (q && !entry.line.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [levelFilter, liveLogs, textFilter]);

  useEffect(() => {
    if (autoScroll && liveBoxRef.current) {
      liveBoxRef.current.scrollTop = liveBoxRef.current.scrollHeight;
    }
  }, [autoScroll, filteredLive.length]);

  const loadAudit = useCallback(async () => {
    try {
      const p = new URLSearchParams({ limit: '150', status: auditStatus });
      if (auditCat) p.set('category', auditCat);
      if (auditSrc) p.set('source', auditSrc);
      if (auditFilterDebounced.trim()) p.set('filter', auditFilterDebounced.trim());

      const res = await apiFetch<{ ok: true; stats: AuditStats; entries: AuditEntry[] }>(
        `/api/audit?${p.toString()}`,
      );
      setAuditStats(res.stats);
      setAuditEntries(res.entries || []);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  }, [auditCat, auditFilterDebounced, auditSrc, auditStatus, notify]);

  const scanLocalFiles = useCallback(
    async (dirOverride?: string) => {
      const target = dirOverride !== undefined ? dirOverride : scanDirRef.current;
      try {
        const res = await callTool<{ files?: ScannedLogFile[] }>('logs_list_files', {
          directory: target.trim() || undefined,
          maxFiles: 200,
        });
        setLogFiles(res.files || []);
        setSelectedPaths(new Set());
      } catch (err) {
        notify((err as Error).message, 'err');
      }
    },
    [notify],
  );

  useEffect(() => {
    if (tab === 'audit') void loadAudit();
    else if (tab === 'files') void scanLocalFiles();
  }, [tab, loadAudit, scanLocalFiles]);

  const cleanupAudit = async (payload: {
    keepLatest?: number;
    olderThanDays?: number;
    clearAll?: boolean;
  }) => {
    const desc = payload.clearAll
      ? '清空全部审计记录'
      : payload.keepLatest !== undefined
        ? `仅保留最新 ${payload.keepLatest} 条审计记录`
        : `清理 ${payload.olderThanDays} 天前的审计记录`;
    if (!confirmDangerous(config?.ui.requireConfirm, `确认${desc}？此操作不可恢复。`)) return;
    try {
      if (payload.clearAll) {
        await apiFetch('/api/audit', { method: 'DELETE' });
        notify('已清空全部审计记录', 'ok');
      } else {
        await apiFetch('/api/audit/cleanup', { method: 'POST', body: JSON.stringify(payload) });
        notify('审计日志已按规则精简', 'ok');
      }
      await loadAudit();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleCleanupLogFiles = async (opts: {
    paths?: string[];
    truncateOnly?: boolean;
    olderThanDays?: number;
  }) => {
    const count = opts.paths?.length;
    const desc = opts.truncateOnly
      ? count
        ? `清空 ${count} 个日志文件的内容`
        : '清空日志内容'
      : count
        ? `删除 ${count} 个日志文件`
        : `删除目录下超过 ${opts.olderThanDays} 天的日志文件`;
    if (!confirmDangerous(config?.ui.requireConfirm, `确认${desc}？此操作不可恢复。`)) return;
    try {
      const res = await callTool<{ processedCount: number; freedBytes: number }>('logs_cleanup', {
        paths: opts.paths,
        directory:
          opts.olderThanDays !== undefined
            ? scanDir.trim() || '~/.local-system-mcp/logs'
            : undefined,
        olderThanDays: opts.olderThanDays,
        truncateOnly: Boolean(opts.truncateOnly),
      });
      notify(`已处理 ${res.processedCount} 个日志文件，释放 ${formatBytes(res.freedBytes)}`, 'ok');
      await scanLocalFiles();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handlePreviewFile = async (filePath: string) => {
    try {
      const res = await callTool<{ content?: string }>('fs_read_tail', {
        path: filePath,
        lines: 160,
      });
      setPreviewPath(filePath);
      setPreviewText(res.content || '(空文件)');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'live', label: '实时运行日志', badge: liveLogs.length },
            { value: 'audit', label: '操作审计记录', badge: auditStats?.total },
            { value: 'files', label: '本地日志文件清理', badge: logFiles.length || undefined },
          ]}
        />
        <Badge tone={livePaused ? 'warn' : liveConnected ? 'ok' : 'neutral'}>
          <Activity className="h-3.5 w-3.5" />
          {livePaused ? 'SSE 已暂停' : liveConnected ? 'SSE 实时推送在线' : '等待连接...'}
        </Badge>
      </div>

      {/* Tab 1: Live Runtime SSE Logs */}
      {tab === 'live' && (
        <div className="space-y-3">
          <Card className="p-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={levelFilter}
                onChange={setLevelFilter}
                ariaLabel="按日志级别筛选"
                className="w-32"
                options={[
                  { value: '', label: '全部级别' },
                  { value: 'info', label: 'INFO' },
                  { value: 'warn', label: 'WARN' },
                  { value: 'error', label: 'ERROR' },
                ]}
              />
              <input
                type="search"
                value={textFilter}
                onChange={(e) => setTextFilter(e.target.value)}
                placeholder="搜索模块标签或关键字..."
                className={`${inputCls} w-64`}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoScroll}
                  onChange={(e) => setAutoScroll(e.target.checked)}
                />
                <span>自动滚动</span>
              </label>
              <button type="button" onClick={onToggleLivePause} className={btnSecondary}>
                {livePaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                <span>{livePaused ? '恢复接收' : '暂停接收'}</span>
              </button>
              <button type="button" onClick={() => void onClearLiveLogs()} className={btnSecondary}>
                <Eraser className="h-3.5 w-3.5" />
                <span>清空缓冲</span>
              </button>
            </div>
          </Card>

          <Card className="overflow-hidden border-slate-800 bg-slate-950">
            <div
              ref={liveBoxRef}
              className="h-[520px] overflow-auto p-4 font-mono text-xs leading-relaxed"
            >
              {filteredLive.length === 0 ? (
                <div className="text-slate-500">暂无匹配的实时日志输出。</div>
              ) : (
                filteredLive.map((entry) => (
                  <div
                    key={entry.id}
                    className={`py-0.5 whitespace-pre-wrap break-all ${
                      entry.level === 'error'
                        ? 'text-rose-400'
                        : entry.level === 'warn'
                          ? 'text-amber-300'
                          : 'text-slate-300'
                    }`}
                  >
                    {entry.line}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Tab 2: Audit Records */}
      {tab === 'audit' && (
        <div className="space-y-4">
          {auditStats && (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: '总计记录', value: auditStats.total },
                { label: '写入修改', value: auditStats.byCategory.write },
                { label: '删除清理', value: auditStats.byCategory.delete },
                { label: '终端执行', value: auditStats.byCategory.exec },
                { label: '服务控制', value: auditStats.byCategory.control },
                {
                  label: '持久化文件',
                  value: auditStats.logFile.exists
                    ? formatBytes(auditStats.logFile.sizeBytes)
                    : '0 B',
                },
              ].map((m) => (
                <Card key={m.label} className="p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.label}</div>
                  <div className="mt-1 text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                    {m.value}
                  </div>
                </Card>
              ))}
            </div>
          )}

          <Card className="p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={auditCat}
                onChange={setAuditCat}
                ariaLabel="按操作分类筛选"
                className="w-32"
                options={[
                  { value: '', label: '全部分类' },
                  { value: 'write', label: '写入' },
                  { value: 'delete', label: '删除' },
                  { value: 'exec', label: '终端' },
                  { value: 'control', label: '控制' },
                  { value: 'read', label: '只读' },
                ]}
              />
              <Select
                value={auditSrc}
                onChange={setAuditSrc}
                ariaLabel="按调用来源筛选"
                className="w-36"
                options={[
                  { value: '', label: '全部来源' },
                  { value: 'mcp', label: 'MCP 客户端' },
                  { value: 'ui', label: 'Web 控制台' },
                ]}
              />
              <Select
                value={auditStatus}
                onChange={setAuditStatus}
                ariaLabel="按执行状态筛选"
                className="w-32"
                options={[
                  { value: 'all', label: '全部状态' },
                  { value: 'success', label: '成功' },
                  { value: 'error', label: '失败' },
                ]}
              />
              <input
                type="search"
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                placeholder="筛选动作或参数..."
                className={`${inputCls} w-44`}
              />
              <button type="button" onClick={() => void loadAudit()} className={btnPrimary}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>刷新</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void cleanupAudit({ keepLatest: 50 })}
                className={btnSecondary}
              >
                保留最新 50 条
              </button>
              <button
                type="button"
                onClick={() => void cleanupAudit({ olderThanDays: 7 })}
                className={btnSecondary}
              >
                清理 7 天前
              </button>
              <button
                type="button"
                onClick={() => void cleanupAudit({ clearAll: true })}
                className={btnDanger}
              >
                清空全部
              </button>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="table-scroll max-h-[460px]">
              <table className="sticky-table w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">时间</th>
                    <th className="px-3 py-2.5">来源</th>
                    <th className="px-3 py-2.5">分类</th>
                    <th className="px-3 py-2.5">操作</th>
                    <th className="px-3 py-2.5">状态</th>
                    <th className="px-3 py-2.5">耗时</th>
                    <th className="px-3 py-2.5">摘要</th>
                    <th className="px-3 py-2.5 text-right">详情</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {auditEntries.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        暂无符合条件的审计记录。
                      </td>
                    </tr>
                  ) : (
                    auditEntries.map((e) => (
                      <tr
                        key={e.id}
                        onClick={() => setSelectedAuditId(e.id)}
                        className="hover:bg-indigo-50/50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                      >
                        <td className="px-3 py-2 font-mono tabular-nums whitespace-nowrap">
                          {new Date(e.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="px-3 py-2">
                          <Badge>{e.source.toUpperCase()}</Badge>
                        </td>
                        <td className="px-3 py-2">
                          <Badge tone={e.category === 'delete' ? 'warn' : 'neutral'}>
                            {CAT_LABELS[e.category] || e.category}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 font-mono">{e.action}</td>
                        <td className="px-3 py-2">
                          <Badge tone={e.success ? 'ok' : 'err'}>
                            {e.success ? '成功' : '失败'}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums">{e.durationMs}ms</td>
                        <td
                          className="px-3 py-2 font-mono text-[11px] text-slate-500 truncate max-w-xs"
                          title={e.error || e.argsSummary}
                        >
                          {e.error ? `ERROR: ${e.error}` : e.argsSummary}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setSelectedAuditId(e.id);
                            }}
                            className={btnGhost}
                            title="查看审计详情"
                          >
                            <Eye className="h-3.5 w-3.5 text-indigo-500" />
                            <span>详情</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 3: Local Log Files Manager */}
      {tab === 'files' && (
        <div className="space-y-4">
          <Card className="p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={scanDir}
                onChange={(e) => setScanDir(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void scanLocalFiles();
                }}
                placeholder="输入扫描目录（留空默认 ~/.local-system-mcp/logs 与 ~/Library/Logs），回车扫描"
                className={`${inputCls} flex-1 font-mono`}
              />
              <button type="button" onClick={() => void scanLocalFiles()} className={btnPrimary}>
                扫描日志
              </button>
              {selectedPaths.size > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCleanupLogFiles({
                        paths: Array.from(selectedPaths),
                        truncateOnly: true,
                      })
                    }
                    className={btnSecondary}
                  >
                    清空选中内容 ({selectedPaths.size})
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCleanupLogFiles({ paths: Array.from(selectedPaths) })}
                    className={btnDanger}
                  >
                    删除选中 ({selectedPaths.size})
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => void handleCleanupLogFiles({ olderThanDays: 7 })}
                className={btnSecondary}
              >
                清理 7 天前日志
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {[
                { label: '默认目录', val: '' },
                { label: '~/.local-system-mcp/logs', val: '~/.local-system-mcp/logs' },
                { label: '~/Library/Logs', val: '~/Library/Logs' },
                { label: '/tmp', val: '/tmp' },
              ].map((d) => (
                <button
                  key={d.label}
                  type="button"
                  onClick={() => {
                    setScanDir(d.val);
                    void scanLocalFiles(d.val);
                  }}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1 hover:border-indigo-400 cursor-pointer"
                >
                  {d.label}
                </button>
              ))}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="table-scroll max-h-[460px]">
              <table className="sticky-table w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="w-9 px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={logFiles.length > 0 && selectedPaths.size === logFiles.length}
                        onChange={(e) => {
                          if (e.target.checked)
                            setSelectedPaths(new Set(logFiles.map((f) => f.path)));
                          else setSelectedPaths(new Set());
                        }}
                      />
                    </th>
                    <th className="px-3 py-2.5">文件路径</th>
                    <th className="px-3 py-2.5">大小</th>
                    <th className="px-3 py-2.5">距今</th>
                    <th className="px-3 py-2.5 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {logFiles.map((f) => (
                    <tr key={f.path} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={selectedPaths.has(f.path)}
                          onChange={(e) => {
                            const next = new Set(selectedPaths);
                            if (e.target.checked) next.add(f.path);
                            else next.delete(f.path);
                            setSelectedPaths(next);
                          }}
                        />
                      </td>
                      <td
                        className="px-3 py-2 font-mono text-[11px] truncate max-w-md"
                        title={f.path}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          {f.path}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums">
                        {formatBytes(f.sizeBytes)}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-slate-500">{f.ageDays} 天</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => void handlePreviewFile(f.path)}
                          className={btnGhost}
                          title="查看末尾"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCleanupLogFiles({ paths: [f.path], truncateOnly: true })
                          }
                          className={btnGhost}
                          title="清空内容"
                        >
                          <Eraser className="h-3.5 w-3.5 text-amber-500" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCleanupLogFiles({ paths: [f.path] })}
                          className={btnGhost}
                          title="删除文件"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      <ModalDialog
        open={Boolean(previewPath)}
        onClose={() => setPreviewPath(null)}
        title="日志文件尾部预览"
        subtitle={previewPath || ''}
        widthClass="w-[min(92vw,800px)]"
      >
        <pre className="max-h-[60vh] overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200 whitespace-pre-wrap">
          {previewText}
        </pre>
      </ModalDialog>

      <AuditDetailModal
        entry={selectedAuditEntry}
        onClose={() => setSelectedAuditId(null)}
        currentIndex={selectedAuditIndex}
        totalCount={auditEntries.length}
        onPrev={
          selectedAuditIndex > 0
            ? () => setSelectedAuditId(auditEntries[selectedAuditIndex - 1].id)
            : undefined
        }
        onNext={
          selectedAuditIndex >= 0 && selectedAuditIndex < auditEntries.length - 1
            ? () => setSelectedAuditId(auditEntries[selectedAuditIndex + 1].id)
            : undefined
        }
        onCopied={(msg) => notify(msg, 'ok')}
      />
    </div>
  );
}
