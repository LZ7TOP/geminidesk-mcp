import React, { useMemo, useState } from 'react';
import { Copy, Eraser, Eye, Globe, Laptop, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import {
  Badge,
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  Card,
  inputCls,
  ModalDialog,
  Select,
} from '../../../components/ui';
import {
  AUTH_MODE_LABELS,
  CHANNEL_LABELS,
  formatFullDateTime,
  type HttpRequestRecord,
  type TrafficSnapshot,
} from '../types';

export interface RecentRequestsTabProps {
  snapshot: TrafficSnapshot | null;
  loading: boolean;
  autoRefresh: boolean;
  onToggleAutoRefresh: () => void;
  onRefresh: () => Promise<void>;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function RecentRequestsTab({
  snapshot,
  loading,
  autoRefresh,
  onToggleAutoRefresh,
  onRefresh,
  notify,
}: RecentRequestsTabProps) {
  const [channelFilter, setChannelFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<HttpRequestRecord | null>(null);

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return (snapshot?.requests || []).filter((r) => {
      if (channelFilter && r.channel !== channelFilter) return false;
      if (statusFilter === 'ok' && r.statusCode >= 400) return false;
      if (statusFilter === 'err' && r.statusCode < 400) return false;
      if (!q) return true;
      return (
        r.path.toLowerCase().includes(q) ||
        r.clientIp.toLowerCase().includes(q) ||
        r.userAgent.toLowerCase().includes(q) ||
        (r.mcpMethod?.toLowerCase().includes(q) ?? false) ||
        (r.sessionId?.toLowerCase().includes(q) ?? false) ||
        r.method.toLowerCase().includes(q)
      );
    });
  }, [channelFilter, keyword, snapshot, statusFilter]);

  const clearRequests = async () => {
    try {
      await apiFetch('/api/sessions/requests', { method: 'DELETE' });
      notify('已清空近期请求记录', 'ok');
      await onRefresh();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={channelFilter}
            onChange={setChannelFilter}
            ariaLabel="按请求通道筛选"
            className="w-32"
            options={[
              { value: '', label: '全部通道' },
              { value: 'mcp', label: 'MCP' },
              { value: 'sse', label: 'SSE' },
              { value: 'api', label: 'API' },
              { value: 'oauth', label: 'OAuth' },
              { value: 'ui', label: 'Web UI' },
              { value: 'health', label: 'Health' },
            ]}
          />
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            ariaLabel="按响应状态筛选"
            className="w-28"
            options={[
              { value: 'all', label: '全部状态' },
              { value: 'ok', label: '2xx/3xx' },
              { value: 'err', label: '4xx/5xx' },
            ]}
          />
          <input
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索路径 / IP / MCP 方法 / Session ID..."
            className={`${inputCls} w-64`}
          />
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className={btnPrimary}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none text-slate-700 dark:text-slate-200">
            <input type="checkbox" checked={autoRefresh} onChange={onToggleAutoRefresh} />
            <span>自动刷新</span>
          </label>
          <button type="button" onClick={() => void clearRequests()} className={btnDanger}>
            <Eraser className="h-3.5 w-3.5" />
            <span>清空记录</span>
          </button>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="table-scroll max-h-[520px]">
          <table className="sticky-table w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="px-3 py-2.5">请求时间（精确到毫秒）</th>
                <th className="px-3 py-2.5">通道</th>
                <th className="px-3 py-2.5">方法 / 路径 / MCP 动作</th>
                <th className="px-3 py-2.5">状态</th>
                <th className="px-3 py-2.5">耗时</th>
                <th className="px-3 py-2.5">客户端 IP</th>
                <th className="px-3 py-2.5">鉴权 / 会话</th>
                <th className="px-3 py-2.5 text-right">详情</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    暂无符合条件的请求记录。
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelected(r)}
                    className="hover:bg-indigo-50/50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                  >
                    <td className="px-3 py-2 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {formatFullDateTime(r.timestamp, true)}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Badge
                        tone={r.channel === 'mcp' ? 'ok' : r.channel === 'sse' ? 'warn' : 'neutral'}
                      >
                        {CHANNEL_LABELS[r.channel]}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 max-w-[300px]">
                      <div className="flex items-center gap-1.5 font-mono">
                        <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                          {r.method}
                        </span>
                        <span className="truncate" title={`${r.path}${r.query}`}>
                          {r.path}
                          {r.query}
                        </span>
                      </div>
                      {r.mcpMethod && (
                        <div className="font-mono text-[10.5px] text-emerald-600 dark:text-emerald-400 truncate">
                          {r.mcpMethod}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Badge
                        tone={r.statusCode >= 500 ? 'err' : r.statusCode >= 400 ? 'warn' : 'ok'}
                      >
                        {r.statusCode}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums whitespace-nowrap">
                      {r.durationMs}ms
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 font-mono">
                        {r.isLoopback ? (
                          <Laptop className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Globe className="h-3 w-3 text-indigo-500" />
                        )}
                        {r.clientIp}
                      </span>
                    </td>
                    <td className="px-3 py-2 max-w-[160px]">
                      <div className="text-[11px]">
                        {AUTH_MODE_LABELS[r.authMode] || r.authMode}
                      </div>
                      {r.sessionId && (
                        <div className="font-mono text-[10px] text-slate-400 truncate">
                          {r.sessionId}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setSelected(r);
                        }}
                        className={btnGhost}
                        title="查看完整请求信息"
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

      {selected && (
        <ModalDialog
          open={Boolean(selected)}
          title={`请求完整详情 #${selected.id}`}
          onClose={() => setSelected(null)}
        >
          <div className="space-y-3 text-xs">
            <div className="grid gap-2.5 sm:grid-cols-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3">
              {[
                {
                  label: '完整时间戳',
                  value: formatFullDateTime(selected.timestamp, true),
                  mono: true,
                },
                { label: 'ISO 时间', value: selected.timestamp, mono: true },
                { label: '请求通道', value: CHANNEL_LABELS[selected.channel] },
                { label: 'HTTP 方法', value: selected.method, mono: true },
                { label: '路径与参数', value: `${selected.path}${selected.query}`, mono: true },
                { label: 'MCP 动作', value: selected.mcpMethod || '—', mono: true },
                { label: 'HTTP 状态码', value: String(selected.statusCode), mono: true },
                { label: '响应耗时', value: `${selected.durationMs} ms`, mono: true },
                {
                  label: '客户端 IP',
                  value: `${selected.clientIp} (${selected.isLoopback ? '本机回环' : '远程公网'})`,
                  mono: true,
                },
                {
                  label: '鉴权方式',
                  value: AUTH_MODE_LABELS[selected.authMode] || selected.authMode,
                },
                { label: '关联会话 ID', value: selected.sessionId || '—', mono: true },
                { label: 'Host', value: selected.host || '—', mono: true },
                { label: 'Origin', value: selected.origin || '—', mono: true },
                { label: 'Referer', value: selected.referer || '—', mono: true },
              ].map((row) => (
                <div key={row.label} className="min-w-0">
                  <div className="text-[10.5px] text-slate-400">{row.label}</div>
                  <div
                    className={`mt-0.5 break-all text-slate-900 dark:text-slate-100 ${row.mono ? 'font-mono text-[11px]' : 'font-medium'}`}
                  >
                    {row.value}
                  </div>
                </div>
              ))}
            </div>

            <div>
              <div className="mb-1 text-[11px] font-medium text-slate-500">完整 User-Agent</div>
              <pre className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-200 whitespace-pre-wrap break-all">
                {selected.userAgent || '—'}
              </pre>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(JSON.stringify(selected, null, 2));
                  notify('已复制完整请求 JSON', 'ok');
                }}
                className={btnSecondary}
              >
                <Copy className="h-3.5 w-3.5" />
                <span>复制完整 JSON</span>
              </button>
            </div>
          </div>
        </ModalDialog>
      )}
    </div>
  );
}
