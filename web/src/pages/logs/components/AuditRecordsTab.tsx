import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, RefreshCw } from 'lucide-react';
import { apiFetch, confirmDangerous, formatBytes } from '../../../lib/api';
import { useDebouncedValue } from '../../../lib/useDebouncedValue';
import type { AuditEntry, AuditStats, SanitizedConfig } from '../../../types';
import {
  AuditDetailModal,
  Badge,
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  Card,
  inputCls,
  Select,
} from '../../../components/ui';
import { CAT_LABELS } from '../types';

export interface AuditRecordsTabProps {
  config: SanitizedConfig | null;
  onTotalChange: (total: number | undefined) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function AuditRecordsTab({ config, onTotalChange, notify }: AuditRecordsTabProps) {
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
      onTotalChange(res.stats?.total);
      setAuditEntries(res.entries || []);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  }, [auditCat, auditFilterDebounced, auditSrc, auditStatus, notify, onTotalChange]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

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

  return (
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
              value: auditStats.logFile.exists ? formatBytes(auditStats.logFile.sizeBytes) : '0 B',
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
                      <Badge tone={e.success ? 'ok' : 'err'}>{e.success ? '成功' : '失败'}</Badge>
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
