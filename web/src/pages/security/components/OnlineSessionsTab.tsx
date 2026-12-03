import React, { useMemo, useState } from 'react';
import {
  Activity,
  Clock,
  Copy,
  Eye,
  Globe,
  Laptop,
  MapPin,
  Power,
  Radio,
  RefreshCw,
  Server,
  Users,
} from 'lucide-react';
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
  StatCard,
  type DataTableColumn,
  type IconTone,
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
        (s.ipLocation?.toLowerCase().includes(q) ?? false) ||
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

  const columns = useMemo<DataTableColumn<ActiveSessionRecord>[]>(
    () => [
      {
        key: 'kind',
        title: '类型',
        minWidth: 112,
        cellClassName: 'whitespace-nowrap',
        render: (s) => (
          <Badge tone={s.kind === 'mcp-http' ? 'ok' : s.kind === 'mcp-sse' ? 'warn' : 'info'}>
            {SESSION_KIND_LABELS[s.kind]}
          </Badge>
        ),
      },
      {
        key: 'label',
        title: '在线用户 / 客户端',
        minWidth: 200,
        render: (s) => (
          <div>
            <div className="font-medium text-[var(--text-main)]">{s.label}</div>
            <div className="font-mono text-[10.5px] text-[var(--text-muted)] truncate max-w-[210px]">
              {s.id}
            </div>
          </div>
        ),
      },
      {
        key: 'clientIp',
        title: '客户端 IP 与归属地',
        minWidth: 190,
        cellClassName: 'whitespace-nowrap',
        render: (s) => (
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[var(--text-main)]">
              {s.isLoopback ? (
                <Laptop className="h-3.5 w-3.5 text-[#34c759]" />
              ) : (
                <Globe className="h-3.5 w-3.5 text-[#0071e3] dark:text-[#64b5ff]" />
              )}
              <span>{s.clientIp}</span>
            </div>
            <div className="mt-0.5 flex items-center gap-1 text-[10.5px] text-[var(--text-muted)]">
              <MapPin className="h-3 w-3 shrink-0 opacity-75" />
              <span className="truncate max-w-[180px]" title={s.ipLocation || ''}>
                {s.ipLocation || (s.isLoopback ? '本机回环' : '远程/公网')}
              </span>
            </div>
          </div>
        ),
      },
      {
        key: 'authMode',
        title: '鉴权方式',
        minWidth: 115,
        cellClassName: 'whitespace-nowrap',
        render: (s) => <Badge>{AUTH_MODE_LABELS[s.authMode] || s.authMode}</Badge>,
      },
      {
        key: 'connectedAt',
        title: '连接 / 登录时间',
        minWidth: 155,
        cellClassName: 'font-mono tabular-nums whitespace-nowrap text-[var(--text-secondary)]',
        render: (s) => formatFullDateTime(s.connectedAt),
      },
      {
        key: 'lastActiveAt',
        title: '最后活跃时间',
        minWidth: 155,
        cellClassName: 'font-mono tabular-nums whitespace-nowrap text-[var(--text-secondary)]',
        render: (s) => formatFullDateTime(s.lastActiveAt),
      },
      {
        key: 'duration',
        title: '在线时长',
        minWidth: 100,
        cellClassName: 'whitespace-nowrap tabular-nums text-[var(--text-secondary)]',
        render: (s) => formatDurationSpan(s.connectedAt, snapshot?.serverTime),
      },
      {
        key: 'activity',
        title: '请求数 / 最近操作',
        minWidth: 180,
        render: (s) => (
          <div className="max-w-[220px]">
            <div className="font-mono tabular-nums font-medium text-[var(--text-main)]">
              {s.requestCount} 次请求
            </div>
            <div
              className="font-mono text-[10.5px] text-[var(--text-muted)] truncate"
              title={s.lastMcpAction || `${s.lastMethod} ${s.lastPath}`}
            >
              {s.lastMcpAction || `${s.lastMethod} ${s.lastPath}`}
            </div>
          </div>
        ),
      },
      {
        key: 'actions',
        title: '操作',
        align: 'right',
        fixed: 'right',
        minWidth: 88,
        cellClassName: 'whitespace-nowrap',
        render: (s) => (
          <div className="inline-flex items-center justify-end gap-1">
            <IconActionButton
              label="查看完整会话信息"
              tone="blue"
              onClick={(ev) => {
                ev.stopPropagation();
                setSelected(s);
              }}
            >
              <Eye className="h-3.5 w-3.5" />
            </IconActionButton>
            <IconActionButton
              label="强制断开会话"
              tone="rose"
              disabled={terminatingId === s.id}
              onClick={(ev) => {
                ev.stopPropagation();
                void terminateSession(s);
              }}
            >
              <Power className="h-3.5 w-3.5" />
            </IconActionButton>
          </div>
        ),
      },
    ],
    [snapshot?.serverTime, terminatingId],
  );

  const summary = snapshot?.summary;
  const metricCards: Array<{
    label: string;
    value: string | number;
    tone: IconTone;
    icon: React.ReactNode;
  }> = [
    {
      label: '当前在线总计',
      value: summary?.totalOnline ?? 0,
      tone: 'blue',
      icon: <Users className="h-3.5 w-3.5" />,
    },
    {
      label: 'MCP HTTP 会话',
      value: summary?.mcpHttpCount ?? 0,
      tone: 'emerald',
      icon: <Server className="h-3.5 w-3.5" />,
    },
    {
      label: 'MCP SSE 会话',
      value: summary?.mcpSseCount ?? 0,
      tone: 'amber',
      icon: <Radio className="h-3.5 w-3.5" />,
    },
    {
      label: 'Web 控制台用户',
      value: summary?.consoleUserCount ?? 0,
      tone: 'purple',
      icon: <Laptop className="h-3.5 w-3.5" />,
    },
    {
      label: '近期请求总数',
      value: summary?.totalRequests ?? 0,
      tone: 'sky',
      icon: <Activity className="h-3.5 w-3.5" />,
    },
    {
      label: '平均响应耗时',
      value: `${summary?.avgDurationMs ?? 0} ms`,
      tone: 'teal',
      icon: <Clock className="h-3.5 w-3.5" />,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3.5 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        {metricCards.map((item) => (
          <StatCard
            key={item.label}
            label={item.label}
            value={item.value}
            tone={item.tone}
            icon={item.icon}
          />
        ))}
      </div>

      <FilterBar
        left={
          <>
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
            <FormInput
              kind="search"
              value={keyword}
              onValueChange={setKeyword}
              placeholder="搜索 IP / 归属地 / 客户端 / 会话 ID..."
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
            {snapshot?.serverTime && (
              <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                同步时间：{formatFullDateTime(snapshot.serverTime)}
              </span>
            )}
            <Checkbox
              variant="pill"
              checked={autoRefresh}
              onChange={onToggleAutoRefresh}
              label="每 5 秒自动刷新"
            />
          </>
        }
      />

      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          data={filtered}
          rowKey={(s) => `${s.kind}-${s.id}`}
          onRowClick={(s) => setSelected(s)}
          emptyIcon={<Users className="h-5 w-5" />}
          emptyText="暂无符合条件的在线会话或活跃用户"
          maxHeightClassName="max-h-[520px]"
          minTableWidth={1120}
        />
      </Card>

      {selected && (
        <ModalDialog
          open={Boolean(selected)}
          title={`在线会话完整信息 · ${SESSION_KIND_LABELS[selected.kind]}`}
          onClose={() => setSelected(null)}
        >
          <div className="space-y-3 text-xs">
            <div className="grid gap-2.5 sm:grid-cols-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
              {[
                { label: '会话 ID', value: selected.id, mono: true },
                { label: '用户 / 客户端标识', value: selected.label },
                {
                  label: '客户端 IP',
                  value: selected.clientIp,
                  mono: true,
                },
                {
                  label: 'IP 归属地 (ip2region)',
                  value: selected.ipLocation || (selected.isLoopback ? '本机回环' : '远程公网'),
                },
                {
                  label: '运营商 / 地区原始字段',
                  value: selected.ipInfo?.isp
                    ? `${selected.ipInfo.isp}${selected.ipInfo.regionRaw ? ` · ${selected.ipInfo.regionRaw}` : ''}`
                    : selected.ipInfo?.regionRaw || '—',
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
