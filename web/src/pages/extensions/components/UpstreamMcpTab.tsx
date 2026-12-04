import React, { useState } from 'react';
import { Blocks, Edit3, Eye, Globe, Plus, RefreshCw, Terminal, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  FilterBar,
  FormInput,
  IconActionButton,
  ModalDialog,
  RadioGroup,
  SectionHeader,
  Switch,
  type DataTableColumn,
} from '../../../components/ui';
import { apiFetch } from '../../../lib/api';
import type { SanitizedConfig } from '../../../types';
import type { UpstreamServerItem } from '../types';

interface UpstreamMcpTabProps {
  servers: UpstreamServerItem[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onConfigUpdated: (cfg: SanitizedConfig) => void;
  onToolsChanged: () => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

interface UpstreamFormState {
  mode: 'create' | 'edit';
  id: string;
  name: string;
  toolPrefix: string;
  transport: 'http' | 'stdio';
  url: string;
  command: string;
  argsText: string;
  kvText: string;
  enabled: boolean;
  hasExistingSecrets: boolean;
}

function parseKvLines(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    const colonIdx = line.indexOf(':');
    let sep = -1;
    if (eqIdx > 0 && (colonIdx < 0 || eqIdx < colonIdx)) sep = eqIdx;
    else if (colonIdx > 0) sep = colonIdx;
    if (sep <= 0) continue;
    const key = line.slice(0, sep).trim();
    const val = line.slice(sep + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

export function UpstreamMcpTab({
  servers,
  loading,
  onRefresh,
  onConfigUpdated,
  onToolsChanged,
  notify,
}: UpstreamMcpTabProps) {
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [inspectServer, setInspectServer] = useState<UpstreamServerItem | null>(null);
  const [form, setForm] = useState<UpstreamFormState>({
    mode: 'create',
    id: '',
    name: '',
    toolPrefix: '',
    transport: 'http',
    url: '',
    command: '',
    argsText: '',
    kvText: '',
    enabled: true,
    hasExistingSecrets: false,
  });

  const openCreate = () => {
    setForm({
      mode: 'create',
      id: '',
      name: '',
      toolPrefix: '',
      transport: 'http',
      url: '',
      command: '',
      argsText: '',
      kvText: '',
      enabled: true,
      hasExistingSecrets: false,
    });
    setEditOpen(true);
  };

  const openEdit = (row: UpstreamServerItem) => {
    setForm({
      mode: 'edit',
      id: row.id,
      name: row.name,
      toolPrefix: row.toolPrefix,
      transport: row.transport,
      url: row.url || '',
      command: row.command || '',
      argsText: (row.args || []).join(' '),
      kvText: '',
      enabled: row.enabled,
      hasExistingSecrets: row.headerKeys.length > 0 || row.envKeys.length > 0,
    });
    setEditOpen(true);
  };

  const handleSync = async (serverId?: string) => {
    if (serverId) setSyncingId(serverId);
    else setSyncingAll(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        statuses: UpstreamServerItem[];
      }>('/api/extensions/sync', {
        method: 'POST',
        body: JSON.stringify(serverId ? { serverId } : {}),
      });
      const total = res.statuses.reduce(
        (acc: number, s: UpstreamServerItem) => acc + s.toolCount,
        0,
      );
      notify(
        serverId
          ? `已同步「${serverId}」，共发现 ${total} 个工具`
          : `已同步全部上游 MCP，共聚合 ${total} 个工具`,
        'ok',
      );
      await onRefresh();
      onToolsChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setSyncingId(null);
      setSyncingAll(false);
    }
  };

  const handleToggleEnabled = async (row: UpstreamServerItem, enabled: boolean) => {
    setTogglingId(row.id);
    try {
      const res = await apiFetch<{ ok: boolean; config?: SanitizedConfig }>(
        '/api/extensions/upstream/upsert',
        {
          method: 'POST',
          body: JSON.stringify({
            id: row.id,
            name: row.name,
            toolPrefix: row.toolPrefix,
            transport: row.transport,
            url: row.url,
            command: row.command,
            args: row.args,
            enabled,
            preserveSecrets: true,
          }),
        },
      );
      if (res.config) onConfigUpdated(res.config);
      notify(`${enabled ? '已启用' : '已停用'}聚合服务「${row.name}」`, enabled ? 'ok' : 'info');
      await onRefresh();
      onToolsChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setTogglingId(null);
    }
  };

  const handleSave = async () => {
    if (!form.id.trim()) {
      notify('请填写服务 ID', 'err');
      return;
    }
    setSaving(true);
    try {
      const kv = parseKvLines(form.kvText);
      const args = form.argsText.trim().split(/\s+/).filter(Boolean);
      const res = await apiFetch<{
        ok: boolean;
        syncStatus?: { connected: boolean; toolCount: number; lastError?: string };
        config?: SanitizedConfig;
      }>('/api/extensions/upstream/upsert', {
        method: 'POST',
        body: JSON.stringify({
          id: form.id.trim(),
          name: form.name.trim() || form.id.trim(),
          toolPrefix: form.toolPrefix.trim() || form.id.trim(),
          transport: form.transport,
          url: form.transport === 'http' ? form.url.trim() : undefined,
          command: form.transport === 'stdio' ? form.command.trim() : undefined,
          args: form.transport === 'stdio' ? args : undefined,
          headers: form.transport === 'http' && Object.keys(kv).length > 0 ? kv : undefined,
          env: form.transport === 'stdio' && Object.keys(kv).length > 0 ? kv : undefined,
          enabled: form.enabled,
          preserveSecrets: true,
        }),
      });
      if (res.config) onConfigUpdated(res.config);
      if (res.syncStatus?.connected) {
        notify(`已保存并同步 ${res.syncStatus.toolCount} 个工具`, 'ok');
      } else if (form.enabled && res.syncStatus?.lastError) {
        notify(`已保存，但连接失败：${res.syncStatus.lastError}`, 'err');
      } else {
        notify('已保存聚合 MCP 配置', 'ok');
      }
      setEditOpen(false);
      await onRefresh();
      onToolsChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row: UpstreamServerItem) => {
    setDeletingId(row.id);
    try {
      const res = await apiFetch<{ ok: boolean; config?: SanitizedConfig }>(
        `/api/extensions/upstream/${encodeURIComponent(row.id)}`,
        { method: 'DELETE' },
      );
      if (res.config) onConfigUpdated(res.config);
      notify(`已移除聚合服务「${row.name}」`, 'ok');
      await onRefresh();
      onToolsChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setDeletingId(null);
    }
  };

  const columns: DataTableColumn<UpstreamServerItem>[] = [
    {
      key: 'name',
      title: '聚合服务',
      minWidth: 160,
      render: (row) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-semibold text-[var(--text-main)]">{row.name}</span>
          <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
            前缀: {row.toolPrefix}_*
            {row.sourceClient ? ` · 来自 ${row.sourceClient}` : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'transport',
      title: '协议',
      width: 90,
      render: (row) => (
        <Badge tone={row.transport === 'http' ? 'info' : 'neutral'}>
          <span className="inline-flex items-center gap-1">
            {row.transport === 'http' ? (
              <Globe className="h-3 w-3" />
            ) : (
              <Terminal className="h-3 w-3" />
            )}
            {row.transport === 'http' ? 'HTTP' : 'Stdio'}
          </span>
        </Badge>
      ),
    },
    {
      key: 'status',
      title: '连接状态',
      width: 140,
      render: (row) => (
        <div className="flex flex-col gap-0.5">
          <Badge tone={row.connected ? 'ok' : row.enabled ? 'err' : 'neutral'}>
            {row.connected ? `已连接 (${row.toolCount})` : row.enabled ? '连接异常' : '已停用'}
          </Badge>
          {row.lastError && (
            <span
              title={row.lastError}
              className="text-[10.5px] text-rose-500 truncate max-w-[140px]"
            >
              {row.lastError}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'endpoint',
      title: '目标地址 / 命令',
      minWidth: 220,
      render: (row) => (
        <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate max-w-[300px]">
          {row.transport === 'http'
            ? row.url || '-'
            : `${row.command || ''} ${(row.args || []).join(' ')}`.trim() || '-'}
        </div>
      ),
    },
    {
      key: 'enabled',
      title: '启用开关',
      width: 90,
      align: 'center',
      render: (row) => (
        <Switch
          checked={row.enabled}
          disabled={togglingId === row.id}
          onChange={(checked) => void handleToggleEnabled(row, checked)}
        />
      ),
    },
    {
      key: 'actions',
      title: '操作',
      fixed: 'right',
      width: 160,
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center justify-end gap-1">
          <IconActionButton
            label={`查看已聚合工具 (${row.toolCount})`}
            tone="blue"
            onClick={() => setInspectServer(row)}
          >
            <Eye className="h-3.5 w-3.5" />
          </IconActionButton>
          <IconActionButton
            label="立即同步工具列表"
            tone="emerald"
            disabled={syncingId === row.id}
            onClick={() => void handleSync(row.id)}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingId === row.id ? 'animate-spin' : ''}`} />
          </IconActionButton>
          <IconActionButton label="编辑聚合服务" tone="neutral" onClick={() => openEdit(row)}>
            <Edit3 className="h-3.5 w-3.5" />
          </IconActionButton>
          <IconActionButton
            label="移除聚合服务"
            tone="rose"
            disabled={deletingId === row.id}
            onClick={() => void handleDelete(row)}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </IconActionButton>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <FilterBar
        left={
          <span className="text-xs text-[var(--text-secondary)]">
            已关联到 GeminiDesk MCP 的上游服务会自动合并工具，网页端 Gemini
            连接本项目后即可直接调用。
          </span>
        }
        right={
          <>
            <Button
              variant="secondary"
              size="sm"
              loading={syncingAll || loading}
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void handleSync()}
            >
              全部同步
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="h-3.5 w-3.5" />}
              onClick={openCreate}
            >
              手动添加上游 MCP
            </Button>
          </>
        }
      />

      <Card className="overflow-hidden">
        <SectionHeader
          title="聚合网关 MCP 列表"
          subtitle="所有启用且连接成功的上游 MCP 工具将以「前缀_原工具名」形式对外暴露，并自动接入实时日志与安全护栏"
          icon={<Blocks className="h-4 w-4" />}
          tone="indigo"
        />
        <DataTable
          columns={columns}
          data={servers}
          rowKey={(r) => r.id}
          emptyText="暂未关联任何上游 MCP，可在「电脑本地 MCP」页签中一键开启关联，或点击右上角手动添加"
        />
      </Card>

      <ModalDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={form.mode === 'create' ? '添加上游聚合 MCP' : `编辑上游 MCP：${form.name}`}
        subtitle="密钥字段仅保存于本机 ~/.local-system-mcp/mcp-config.json，不会回传浏览器"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditOpen(false)}>
              取消
            </Button>
            <Button variant="primary" loading={saving} onClick={() => void handleSave()}>
              保存并同步
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormInput
              label="服务 ID"
              required
              disabled={form.mode === 'edit'}
              value={form.id}
              onValueChange={(v) => setForm((f) => ({ ...f, id: v }))}
              placeholder="例如 stitch"
              mono
            />
            <FormInput
              label="显示名称"
              value={form.name}
              onValueChange={(v) => setForm((f) => ({ ...f, name: v }))}
              placeholder="例如 Google Stitch"
            />
            <FormInput
              label="工具名前缀"
              value={form.toolPrefix}
              onValueChange={(v) => setForm((f) => ({ ...f, toolPrefix: v }))}
              placeholder="例如 stitch"
              mono
            />
          </div>

          <RadioGroup
            label="传输协议"
            value={form.transport}
            onChange={(v) => setForm((f) => ({ ...f, transport: v }))}
            options={[
              { value: 'http', label: 'Streamable HTTP / 远程 URL' },
              { value: 'stdio', label: 'Stdio 本地子进程' },
            ]}
          />

          {form.transport === 'http' ? (
            <>
              <FormInput
                label="服务端 URL"
                required
                value={form.url}
                onValueChange={(v) => setForm((f) => ({ ...f, url: v }))}
                placeholder="https://stitch.googleapis.com/mcp"
                mono
              />
              <FormInput
                kind="textarea"
                rows={3}
                label="请求头 Headers（每行 Key: Value 或 Key=Value）"
                hint={
                  form.hasExistingSecrets
                    ? '留空将保留现有请求头密钥，输入新内容将覆盖'
                    : '例如 X-Goog-Api-Key: your_api_key'
                }
                value={form.kvText}
                onValueChange={(v) => setForm((f) => ({ ...f, kvText: v }))}
                placeholder="X-Goog-Api-Key: ..."
                mono
              />
            </>
          ) : (
            <>
              <FormInput
                label="启动命令 Command"
                required
                value={form.command}
                onValueChange={(v) => setForm((f) => ({ ...f, command: v }))}
                placeholder="例如 npx、node、uvx"
                mono
              />
              <FormInput
                label="启动参数 Args（空格分隔）"
                value={form.argsText}
                onValueChange={(v) => setForm((f) => ({ ...f, argsText: v }))}
                placeholder="-y @modelcontextprotocol/server-memory"
                mono
              />
              <FormInput
                kind="textarea"
                rows={3}
                label="环境变量 Env（每行 KEY=VALUE）"
                hint={form.hasExistingSecrets ? '留空将保留现有环境变量' : undefined}
                value={form.kvText}
                onValueChange={(v) => setForm((f) => ({ ...f, kvText: v }))}
                placeholder="API_TOKEN=..."
                mono
              />
            </>
          )}

          <Switch
            checked={form.enabled}
            onChange={(checked) => setForm((f) => ({ ...f, enabled: checked }))}
            label="保存后立即启用并同步工具"
          />
        </div>
      </ModalDialog>

      <ModalDialog
        open={Boolean(inspectServer)}
        onClose={() => setInspectServer(null)}
        title={inspectServer ? `已聚合工具列表：${inspectServer.name}` : ''}
        subtitle={
          inspectServer
            ? `共 ${inspectServer.toolCount} 个工具 · 前缀 ${inspectServer.toolPrefix}_*`
            : undefined
        }
        widthClass="w-[min(92vw,760px)]"
      >
        {inspectServer && (
          <div className="space-y-2.5">
            {inspectServer.tools.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                暂无已同步的工具{inspectServer.lastError ? `（${inspectServer.lastError}）` : ''}
              </div>
            ) : (
              inspectServer.tools.map((t) => (
                <div
                  key={t.registeredName}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[var(--text-main)]">
                      {t.registeredName}
                    </span>
                    <Badge tone="neutral">{t.originalName}</Badge>
                  </div>
                  {t.description && (
                    <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                      {t.description}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
