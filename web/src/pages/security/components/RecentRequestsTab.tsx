import React, { useMemo, useState } from 'react';
import { Copy, Eraser, Eye, Globe, Laptop, MapPin, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import {
  Badge,
  btnDanger,
  btnPrimary,
  btnSecondary,
  Card,
  Checkbox,
  DataTable,
  FilterBar,
  FormInput,
  IconActionButton,
  ModalDialog,
  Select,
  type DataTableColumn,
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
        (r.ipLocation?.toLowerCase().includes(q) ?? false) ||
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

  const columns = useMemo<DataTableColumn<HttpRequestRecord>[]>(
    () => [
      {
        key: 'timestamp',
        title: '请求时间（毫秒）',
        minWidth: 180,
        cellClassName: 'font-mono tabular-nums whitespace-nowrap text-[var(--text-secondary)]',
        render: (r) => formatFullDateTime(r.timestamp, true),
      },
      {
        key: 'channel',
        title: '通道',
        minWidth: 84,
        cellClassName: 'whitespace-nowrap',
        render: (r) => (
          <Badge tone={r.channel === 'mcp' ? 'ok' : r.channel === 'sse' ? 'warn' : 'neutral'}>
            {CHANNEL_LABELS[r.channel]}
          </Badge>
        ),
      },
      {
        key: 'path',
        title: '方法 / 路径 / MCP 动作',
        minWidth: 240,
        render: (r) => (
          <div className="max-w-[300px]">
            <div className="flex items-center gap-1.5 font-mono">
              <span className="font-semibold text-[#0071e3] dark:text-[#64b5ff]">{r.method}</span>
              <span className="truncate text-[var(--text-main)]" title={`${r.path}${r.query}`}>
                {r.path}
                {r.query}
              </span>
            </div>
            {r.mcpMethod && (
              <div className="font-mono text-[10.5px] text-[#1d7a36] dark:text-[#63e686] truncate">
                {r.mcpMethod}
              </div>
            )}
          </div>
        ),
      },
      {
        key: 'statusCode',
        title: '状态',
        minWidth: 74,
        cellClassName: 'whitespace-nowrap',
        render: (r) => (
          <Badge tone={r.statusCode >= 500 ? 'err' : r.statusCode >= 400 ? 'warn' : 'ok'}>
            {r.statusCode}
          </Badge>
        ),
      },
      {
        key: 'durationMs',
        title: '耗时',
        minWidth: 76,
        cellClassName: 'font-mono tabular-nums whitespace-nowrap text-[var(--text-secondary)]',
        render: (r) => `${r.durationMs}ms`,
      },
      {
        key: 'clientIp',
        title: '客户端 IP 与归属地',
        minWidth: 185,
        cellClassName: 'whitespace-nowrap',
        render: (r) => (
          <div>
            <span className="inline-flex items-center gap-1.5 font-mono text-[var(--text-main)]">
              {r.isLoopback ? (
                <Laptop className="h-3.5 w-3.5 text-[#34c759]" />
              ) : (
                <Globe className="h-3.5 w-3.5 text-[#0071e3] dark:text-[#64b5ff]" />
              )}
              {r.clientIp}
            </span>
            <div className="mt-0.5 flex items-center gap-1 text-[10.5px] text-[var(--text-muted)]">
              <MapPin className="h-3 w-3 shrink-0 opacity-75" />
              <span className="truncate max-w-[170px]" title={r.ipLocation || ''}>
                {r.ipLocation || (r.isLoopback ? '本机回环' : '公网地址')}
              </span>
            </div>
          </div>
        ),
      },
      {
        key: 'auth',
        title: '鉴权 / 会话',
        minWidth: 150,
        render: (r) => (
          <div className="max-w-[160px]">
            <div className="text-[11px] text-[var(--text-main)]">
              {AUTH_MODE_LABELS[r.authMode] || r.authMode}
            </div>
            {r.sessionId && (
              <div className="font-mono text-[10px] text-[var(--text-muted)] truncate">
                {r.sessionId}
              </div>
            )}
          </div>
        ),
      },
      {
        key: 'actions',
        title: '操作',
        align: 'right',
        fixed: 'right',
        minWidth: 64,
        cellClassName: 'whitespace-nowrap',
        render: (r) => (
          <div className="inline-flex items-center justify-end">
            <IconActionButton
              label="查看完整请求详情"
              tone="blue"
              onClick={(ev) => {
                ev.stopPropagation();
                setSelected(r);
              }}
            >
              <Eye className="h-3.5 w-3.5" />
            </IconActionButton>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-4">
      <FilterBar
        left={
          <>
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
            <FormInput
              kind="search"
              value={keyword}
              onValueChange={setKeyword}
              placeholder="搜索路径 / IP / 归属地 / MCP 方法..."
              className="w-64"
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
          </>
        }
        right={
          <>
            <Checkbox
              variant="pill"
              checked={autoRefresh}
              onChange={onToggleAutoRefresh}
              label="自动刷新"
            />
            <button type="button" onClick={() => void clearRequests()} className={btnDanger}>
              <Eraser className="h-3.5 w-3.5" />
              <span>清空记录</span>
            </button>
          </>
        }
      />

      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          data={filtered}
          rowKey={(r) => r.id}
          onRowClick={(r) => setSelected(r)}
          emptyText="暂无符合条件的请求记录。"
          maxHeightClassName="max-h-[540px]"
          compact
          minTableWidth={1080}
        />
      </Card>

      {selected && (
        <ModalDialog
          open={Boolean(selected)}
          title={`请求完整详情 #${selected.id}`}
          onClose={() => setSelected(null)}
        >
          <div className="space-y-3 text-xs">
            <div className="grid gap-2.5 sm:grid-cols-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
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
                  value: selected.clientIp,
                  mono: true,
                },
                {
                  label: 'IP 归属地 (ip2region)',
                  value: selected.ipLocation || (selected.isLoopback ? '本机回环' : '公网地址'),
                },
                {
                  label: '运营商 / 原始地区字段',
                  value: selected.ipInfo?.isp
                    ? `${selected.ipInfo.isp}${selected.ipInfo.regionRaw ? ` · ${selected.ipInfo.regionRaw}` : ''}`
                    : selected.ipInfo?.regionRaw || '—',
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
                  <div className="text-[10.5px] text-[var(--text-muted)]">{row.label}</div>
                  <div
                    className={`mt-0.5 break-all text-[var(--text-main)] ${row.mono ? 'font-mono text-[11px]' : 'font-medium'}`}
                  >
                    {row.value}
                  </div>
                </div>
              ))}
            </div>

            <div>
              <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                完整 User-Agent
              </div>
              <pre className="rounded-2xl border border-[var(--border-subtle)] bg-slate-950 p-3 font-mono text-[11px] text-slate-200 whitespace-pre-wrap break-all">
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
