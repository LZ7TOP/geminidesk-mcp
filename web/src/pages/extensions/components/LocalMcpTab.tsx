import React, { useMemo, useState } from 'react';
import { Edit3, Globe, KeyRound, Monitor, Plus, RefreshCw, Terminal, Trash2 } from 'lucide-react';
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
  Select,
  Switch,
  type DataTableColumn,
} from '../../../components/ui';
import { apiFetch } from '../../../lib/api';
import type { SanitizedConfig } from '../../../types';
import type { LocalClientId, LocalClientSummary, LocalMcpServerItem } from '../types';

interface LocalMcpTabProps {
  clients: LocalClientSummary[];
  servers: LocalMcpServerItem[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onConfigUpdated: (cfg: SanitizedConfig) => void;
  onToolsChanged: () => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

interface LocalEditForm {
  mode: 'create' | 'edit';
  clientId: LocalClientId;
  serverId: string;
  transport: 'http' | 'stdio';
  url: string;
  command: string;
  argsText: string;
  kvText: string;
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

export function LocalMcpTab({
  clients,
  servers,
  loading,
  onRefresh,
  onConfigUpdated,
  onToolsChanged,
  notify,
}: LocalMcpTabProps) {
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [keyword, setKeyword] = useState('');
  const [linkingKey, setLinkingKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<LocalEditForm>({
    mode: 'create',
    clientId: 'antigravity',
    serverId: '',
    transport: 'http',
    url: '',
    command: '',
    argsText: '',
    kvText: '',
    hasExistingSecrets: false,
  });

  const editableClients = useMemo(() => clients.filter((c) => c.editable), [clients]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return servers.filter((s) => {
      if (clientFilter !== 'all' && s.clientId !== clientFilter) return false;
      if (!kw) return true;
      return (
        s.serverId.toLowerCase().includes(kw) ||
        s.clientName.toLowerCase().includes(kw) ||
        (s.url || '').toLowerCase().includes(kw) ||
        (s.command || '').toLowerCase().includes(kw)
      );
    });
  }, [servers, clientFilter, keyword]);

  const openCreateModal = () => {
    const defaultClient = editableClients[0]?.id || 'antigravity';
    setForm({
      mode: 'create',
      clientId: defaultClient,
      serverId: '',
      transport: 'http',
      url: '',
      command: '',
      argsText: '',
      kvText: '',
      hasExistingSecrets: false,
    });
    setModalOpen(true);
  };

  const openEditModal = (row: LocalMcpServerItem) => {
    setForm({
      mode: 'edit',
      clientId: row.clientId,
      serverId: row.serverId,
      transport: row.transport,
      url: row.url || '',
      command: row.command || '',
      argsText: (row.args || []).join(' '),
      kvText: '',
      hasExistingSecrets: row.hasSecrets,
    });
    setModalOpen(true);
  };

  const handleToggleLink = async (row: LocalMcpServerItem, nextEnabled: boolean) => {
    const key = `${row.clientId}:${row.serverId}`;
    setLinkingKey(key);
    try {
      const res = await apiFetch<{
        ok: boolean;
        linked: boolean;
        syncStatus?: { connected: boolean; toolCount: number; lastError?: string };
        config?: SanitizedConfig;
      }>('/api/extensions/local/link', {
        method: 'POST',
        body: JSON.stringify({
          clientId: row.clientId,
          serverId: row.serverId,
          enabled: nextEnabled,
        }),
      });
      if (res.config) onConfigUpdated(res.config);
      if (nextEnabled) {
        if (res.syncStatus?.connected) {
          notify(
            `已关联「${row.serverId}」并同步 ${res.syncStatus.toolCount} 个工具到 GeminiDesk MCP`,
            'ok',
          );
        } else {
          notify(
            `已关联「${row.serverId}」，但首次同步失败：${res.syncStatus?.lastError || '请检查网络或鉴权配置'}`,
            'err',
          );
        }
      } else {
        notify(`已取消「${row.serverId}」与本项目的关联`, 'info');
      }
      await onRefresh();
      onToolsChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setLinkingKey(null);
    }
  };

  const handleSaveLocal = async () => {
    if (!form.serverId.trim()) {
      notify('请输入 MCP 标识名称', 'err');
      return;
    }
    setSaving(true);
    try {
      const kv = parseKvLines(form.kvText);
      const args = form.argsText.trim().split(/\s+/).filter(Boolean);
      await apiFetch('/api/extensions/local/upsert', {
        method: 'POST',
        body: JSON.stringify({
          clientId: form.clientId,
          serverId: form.serverId.trim(),
          transport: form.transport,
          url: form.transport === 'http' ? form.url.trim() : undefined,
          command: form.transport === 'stdio' ? form.command.trim() : undefined,
          args: form.transport === 'stdio' ? args : undefined,
          headers: form.transport === 'http' && Object.keys(kv).length > 0 ? kv : undefined,
          env: form.transport === 'stdio' && Object.keys(kv).length > 0 ? kv : undefined,
          preserveSecrets: true,
        }),
      });
      notify(`已写入本机 ${form.clientId} 配置：${form.serverId.trim()}`, 'ok');
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLocal = async (row: LocalMcpServerItem) => {
    const key = `${row.clientId}:${row.serverId}`;
    setDeletingKey(key);
    try {
      await apiFetch(
        `/api/extensions/local/${encodeURIComponent(row.clientId)}/${encodeURIComponent(row.serverId)}`,
        { method: 'DELETE' },
      );
      notify(`已从 ${row.clientName} 配置中删除「${row.serverId}」`, 'ok');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setDeletingKey(null);
    }
  };

  const columns: DataTableColumn<LocalMcpServerItem>[] = [
    {
      key: 'serverId',
      title: 'MCP 名称',
      minWidth: 150,
      render: (row) => (
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1.5 font-semibold text-[var(--text-main)]">
            <span>{row.serverId}</span>
            {row.hasSecrets && (
              <span
                title={`已配置密钥字段: ${[...row.headerKeys, ...row.envKeys].join(', ')}`}
                className="inline-flex items-center text-amber-500"
              >
                <KeyRound className="h-3 w-3" />
              </span>
            )}
          </div>
          <span className="text-[10.5px] font-mono text-[var(--text-muted)] truncate max-w-[180px]">
            {row.clientName}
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
      key: 'endpoint',
      title: '连接地址 / 启动命令',
      minWidth: 240,
      render: (row) => (
        <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate max-w-[340px]">
          {row.transport === 'http'
            ? row.url || '-'
            : `${row.command || ''} ${(row.args || []).join(' ')}`.trim() || '-'}
        </div>
      ),
    },
    {
      key: 'link',
      title: '关联到本项目',
      width: 145,
      align: 'center',
      render: (row) => {
        const key = `${row.clientId}:${row.serverId}`;
        const busy = linkingKey === key;
        return (
          <div className="inline-flex items-center justify-center gap-2">
            <Switch
              checked={row.linkedEnabled}
              disabled={busy}
              onChange={(checked) => void handleToggleLink(row, checked)}
            />
            <span className="text-[11px] text-[var(--text-muted)]">
              {busy ? '同步中' : row.linkedEnabled ? '已关联' : '未关联'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'actions',
      title: '操作',
      fixed: 'right',
      width: 100,
      align: 'right',
      render: (row) => {
        const key = `${row.clientId}:${row.serverId}`;
        return (
          <div className="inline-flex items-center justify-end gap-1">
            <IconActionButton
              label={row.editable ? '编辑本地 MCP 配置' : 'TOML 配置文件暂仅支持只读扫描'}
              tone="blue"
              disabled={!row.editable}
              onClick={() => openEditModal(row)}
            >
              <Edit3 className="h-3.5 w-3.5" />
            </IconActionButton>
            <IconActionButton
              label={row.editable ? '从本地客户端配置中删除' : 'TOML 配置文件暂不支持直接删除'}
              tone="rose"
              disabled={!row.editable || deletingKey === key}
              onClick={() => void handleDeleteLocal(row)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </IconActionButton>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {clients.map((client) => (
          <button
            key={client.id}
            type="button"
            onClick={() => setClientFilter((prev) => (prev === client.id ? 'all' : client.id))}
            className={`text-left rounded-2xl border p-3 transition-all ${
              clientFilter === client.id
                ? 'border-[#0071e3]/50 bg-[#0071e3]/[0.06] dark:border-[#0a84ff]/55 dark:bg-[#0a84ff]/[0.12]'
                : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-strong)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-main)] truncate">
                {client.name}
              </span>
              <Badge tone={client.serverCount > 0 ? 'ok' : 'neutral'}>{client.serverCount}</Badge>
            </div>
            <div className="mt-1.5 text-[10.5px] font-mono text-[var(--text-muted)] truncate">
              {client.exists ? client.configPath : '未检测到配置文件'}
            </div>
          </button>
        ))}
      </div>

      <FilterBar
        left={
          <>
            <FormInput
              kind="search"
              value={keyword}
              onValueChange={setKeyword}
              placeholder="搜索本地 MCP 名称、URL 或命令…"
              wrapperClassName="w-60"
            />
            <Select
              value={clientFilter}
              onChange={setClientFilter}
              options={[
                { value: 'all', label: '全部本地客户端' },
                ...clients.map((c) => ({
                  value: c.id,
                  label: `${c.name} (${c.serverCount})`,
                })),
              ]}
            />
          </>
        }
        right={
          <>
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void onRefresh()}
            >
              重新扫描
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="h-3.5 w-3.5" />}
              onClick={openCreateModal}
            >
              新增本地 MCP
            </Button>
          </>
        }
      />

      <Card className="overflow-hidden">
        <SectionHeader
          title="电脑已安装的 MCP 服务"
          subtitle="开启「关联到本项目」后，GeminiDesk MCP 将在本地安全读取鉴权信息并自动聚合该 MCP 的全部工具"
          icon={<Monitor className="h-4 w-4" />}
          tone="indigo"
        />
        <DataTable
          columns={columns}
          data={filtered}
          rowKey={(r) => `${r.clientId}:${r.serverId}`}
          emptyText="未检测到匹配的本地 MCP 配置，可点击右上角「新增本地 MCP」手动添加"
        />
      </Card>

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          form.mode === 'create' ? '新增本地客户端 MCP 配置' : `编辑本地 MCP：${form.serverId}`
        }
        subtitle="配置将直接写入所选本地 AI 客户端的 mcp_config.json / mcp.json 文件"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button variant="primary" loading={saving} onClick={() => void handleSaveLocal()}>
              保存配置
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
                目标客户端
              </div>
              <Select
                value={form.clientId}
                disabled={form.mode === 'edit'}
                onChange={(v) => setForm((f) => ({ ...f, clientId: v as LocalClientId }))}
                options={editableClients.map((c) => ({
                  value: c.id,
                  label: c.name,
                }))}
              />
            </div>
            <FormInput
              label="MCP 标识名称"
              required
              disabled={form.mode === 'edit'}
              value={form.serverId}
              onValueChange={(v) => setForm((f) => ({ ...f, serverId: v }))}
              placeholder="例如 stitch、github、filesystem"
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
                placeholder="https://example.com/mcp"
                mono
              />
              <FormInput
                kind="textarea"
                rows={3}
                label="请求头 Headers（每行一组 Key: Value 或 Key=Value）"
                hint={
                  form.hasExistingSecrets
                    ? '留空将保留现有已配置的请求头密钥，输入新内容则会覆盖'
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
                label="环境变量 Env（每行一组 KEY=VALUE）"
                hint={
                  form.hasExistingSecrets
                    ? '留空将保留现有环境变量，输入新内容则会覆盖'
                    : '可选：填写 MCP 进程需要的环境变量'
                }
                value={form.kvText}
                onValueChange={(v) => setForm((f) => ({ ...f, kvText: v }))}
                placeholder="API_TOKEN=..."
                mono
              />
            </>
          )}
        </div>
      </ModalDialog>
    </div>
  );
}
