import React, { useMemo, useState } from 'react';
import { Copy, Eye, Globe, Laptop, Power, RefreshCw, Users } from 'lucide-react';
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
  formatDurationSpan,
  formatFullDateTime,
  SESSION_KIND_LABELS,
  type ActiveSessionRecord,
  type TrafficSnapshot,
} from '../types';

export interface OnlineSessionsTabProps {
  snapshot: TrafficSnapshot | null;
  loading: boolean;
  autoRefresh: boolean;
  onToggleAutoRefresh: () => void;
  onRefresh: () => Promise<void>;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function OnlineSessionsTab({
  snapshot,
  loading,
  autoRefresh,
  onToggleAutoRefresh,
  onRefresh,
  notify,
}: OnlineSessionsTabProps) {
  const [kindFilter, setKindFilter] = useState('');
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<ActiveSessionRecord | null>(null);
  const [terminatingId, setTerminatingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return (snapshot?.sessions || []).filter((s) => {
      if (kindFilter && s.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        s.label.toLowerCase().includes(q) ||
        s.clientIp.toLowerCase().includes(q) ||
        s.userAgent.toLowerCase().includes(q) ||
        (s.lastMcpAction?.toLowerCase().includes(q) ?? false) ||
        s.lastPath.toLowerCase().includes(q)
      );
    });
  }, [kindFilter, keyword, snapshot]);

  const terminateSession = async (session: ActiveSessionRecord) => {
    setTerminatingId(session.id);
    try {
      await apiFetch(
        `/api/sessions/${encodeURIComponent(session.kind)}/${encodeURIComponent(session.id)}`,
        { method: 'DELETE' },
      );
      notify(`已断开会话 ${session.id.slice(0, 14)}`, 'ok');
      if (selected?.id === session.id) setSelected(null);
      await onRefresh();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setTerminatingId(null);
    }
  };

  const summary = snapshot?.summary;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: '当前在线总计', value: summary?.totalOnline ?? 0 },
          { label: 'MCP HTTP 会话', value: summary?.mcpHttpCount ?? 0 },
          { label: 'MCP SSE 会话', value: summary?.mcpSseCount ?? 0 },
          { label: 'Web 控制台用户', value: summary?.consoleUserCount ?? 0 },
          { label: '近期请求总数', value: summary?.totalRequests ?? 0 },
          { label: '平均响应耗时', value: `${summary?.avgDurationMs ?? 0} ms` },
        ].map((item) => (
          <Card key={item.label} className="p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.label}</div>
            <div className="mt-1 text-base font-semibold tabular-nums text-slate-900 dark:text-white">
              {item.value}
            </div>
          </Card>
        ))}
      </div>

      <Card className="p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={kindFilter}
            onChange={setKindFilter}
            ariaLabel="按会话类型筛选"
            className="w-36"
            options={[
              { value: '', label: '全部在线类型' },
              { value: 'mcp-http', label: 'MCP HTTP' },
              { value: 'mcp-sse', label: 'MCP SSE' },
              { value: 'console', label: '控制台用户' },
            ]}
          />
          <input
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索 IP / 客户端 / 会话 ID / UA..."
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

        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          {snapshot?.serverTime && (
            <span className="font-mono tabular-nums">
              同步时间：{formatFullDateTime(snapshot.serverTime)}
            </span>
          )}
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-slate-700 dark:text-slate-200">
            <input type="checkbox" checked={autoRefresh} onChange={onToggleAutoRefresh} />
            <span>每 5 秒自动刷新</span>
          </label>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="table-scroll max-h-[500px]">
          <table className="sticky-table w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="px-3 py-2.5">类型</th>
                <th className="px-3 py-2.5">在线用户 / 客户端</th>
                <th className="px-3 py-2.5">客户端 IP</th>
                <th className="px-3 py-2.5">鉴权方式</th>
                <th className="px-3 py-2.5">连接 / 登录时间</th>
                <th className="px-3 py-2.5">最后活跃时间</th>
                <th className="px-3 py-2.5">在线时长</th>
                <th className="px-3 py-2.5">请求数 / 最近操作</th>
                <th className="px-3 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    <div className="inline-flex items-center gap-2">
                      <Users className="h-4 w-4" />
                      <span>暂无符合条件的在线会话或活跃用户</span>
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr
                    key={`${s.kind}-${s.id}`}
                    onClick={() => setSelected(s)}
                    className="hover:bg-indigo-50/50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                  >
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <Badge
                        tone={
                          s.kind === 'mcp-http' ? 'ok' : s.kind === 'mcp-sse' ? 'warn' : 'neutral'
                        }
                      >
                        {SESSION_KIND_LABELS[s.kind]}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-slate-900 dark:text-white">{s.label}</div>
                      <div className="font-mono text-[10.5px] text-slate-400 truncate max-w-[200px]">
                        {s.id}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1 font-mono">
                        {s.isLoopback ? (
                          <Laptop className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Globe className="h-3.5 w-3.5 text-indigo-500" />
                        )}
                        <span>{s.clientIp}</span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {s.isLoopback ? '本机回环' : '远程/公网'}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <Badge>{AUTH_MODE_LABELS[s.authMode] || s.authMode}</Badge>
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {formatFullDateTime(s.connectedAt)}
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {formatFullDateTime(s.lastActiveAt)}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                      {formatDurationSpan(s.connectedAt, snapshot?.serverTime)}
                    </td>
                    <td className="px-3 py-2.5 max-w-[220px]">
                      <div className="font-mono tabular-nums font-medium">
                        {s.requestCount} 次请求
                      </div>
                      <div
                        className="font-mono text-[10.5px] text-slate-400 truncate"
                        title={s.lastMcpAction || `${s.lastMethod} ${s.lastPath}`}
                      >
                        {s.lastMcpAction || `${s.lastMethod} ${s.lastPath}`}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setSelected(s);
                          }}
                          className={btnGhost}
                          title="查看完整会话信息"
                        >
                          <Eye className="h-3.5 w-3.5 text-indigo-500" />
                          <span>详情</span>
                        </button>
                        <button
                          type="button"
                          disabled={terminatingId === s.id}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            void terminateSession(s);
                          }}
                          className={btnGhost}
                          title="强制断开/移除此会话"
                        >
                          <Power className="h-3.5 w-3.5 text-rose-500" />
                        </button>
                      </div>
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
          title={`在线会话完整信息 · ${SESSION_KIND_LABELS[selected.kind]}`}
          onClose={() => setSelected(null)}
        >
          <div className="space-y-3 text-xs">
            <div className="grid gap-2.5 sm:grid-cols-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3">
              {[
                { label: '会话 ID', value: selected.id, mono: true },
                { label: '用户 / 客户端标识', value: selected.label },
                {
                  label: '客户端 IP',
                  value: `${selected.clientIp} (${selected.isLoopback ? '本机回环' : '远程公网'})`,
                  mono: true,
                },
                {
                  label: '鉴权方式',
                  value: AUTH_MODE_LABELS[selected.authMode] || selected.authMode,
                },
                {
                  label: '建立 / 登录时间',
                  value: formatFullDateTime(selected.connectedAt, true),
                  mono: true,
                },
                {
                  label: '最后活跃时间',
                  value: formatFullDateTime(selected.lastActiveAt, true),
                  mono: true,
                },
                {
                  label: '在线时长',
                  value: formatDurationSpan(selected.connectedAt, snapshot?.serverTime),
                },
                {
                  label: '会话过期时间',
                  value: selected.expiresAt ? formatFullDateTime(selected.expiresAt) : '随连接保持',
                  mono: true,
                },
                { label: '累计请求数', value: `${selected.requestCount} 次` },
                {
                  label: '最近操作',
                  value: selected.lastMcpAction || `${selected.lastMethod} ${selected.lastPath}`,
                  mono: true,
                },
                { label: 'Host', value: selected.host || '—', mono: true },
                { label: 'Origin', value: selected.origin || '—', mono: true },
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

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(JSON.stringify(selected, null, 2));
                  notify('已复制会话完整 JSON', 'ok');
                }}
                className={btnSecondary}
              >
                <Copy className="h-3.5 w-3.5" />
                <span>复制 JSON</span>
              </button>
              <button
                type="button"
                disabled={terminatingId === selected.id}
                onClick={() => void terminateSession(selected)}
                className={btnDanger}
              >
                <Power className="h-3.5 w-3.5" />
                <span>强制断开会话</span>
              </button>
            </div>
          </div>
        </ModalDialog>
      )}
    </div>
  );
}
