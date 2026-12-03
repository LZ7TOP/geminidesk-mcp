import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Network, Power, PowerOff, RefreshCw, RotateCw, Server, Square } from 'lucide-react';
import { callTool, confirmDangerous } from '../../../lib/api';
import { useDebouncedValue } from '../../../lib/useDebouncedValue';
import type { LaunchdServiceItem, PortListenerItem, SanitizedConfig } from '../../../types';
import {
  Badge,
  btnPrimary,
  Card,
  DataTable,
  FilterBar,
  FormInput,
  IconActionButton,
  SectionHeader,
  Select,
  type DataTableColumn,
} from '../../../components/ui';
import styles from '../OpsPage.module.css';
import { LAUNCHD_ACTION_LABEL, type LaunchdAction } from '../types';

export interface ServicesTabProps {
  config: SanitizedConfig | null;
  onServicesCountChange: (count: number) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function ServicesTab({ config, onServicesCountChange, notify }: ServicesTabProps) {
  const [svcFilter, setSvcFilter] = useState('');
  const svcFilterDebounced = useDebouncedValue(svcFilter);
  const [svcStatus, setSvcStatus] = useState<'all' | 'running' | 'stopped'>('all');
  const [services, setServices] = useState<LaunchdServiceItem[]>([]);
  const [ports, setPorts] = useState<PortListenerItem[]>([]);

  const loadServices = useCallback(async () => {
    try {
      const [sRes, pRes] = await Promise.all([
        callTool<{ services?: LaunchdServiceItem[]; rawLines?: string[] }>('services_list_system', {
          filter: svcFilterDebounced.trim() || undefined,
          status: svcStatus,
          limit: 200,
        }),
        callTool<{ ports?: PortListenerItem[] }>('services_list_ports', {
          filter: svcFilterDebounced.trim() || undefined,
        }),
      ]);
      const list =
        sRes.services ??
        (sRes.rawLines ?? []).map((line) => ({
          label: line,
          pid: null,
          statusCode: null,
          running: false,
        }));
      setServices(list);
      onServicesCountChange(list.length);
      setPorts(pRes.ports || []);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  }, [notify, onServicesCountChange, svcFilterDebounced, svcStatus]);

  useEffect(() => {
    void loadServices();
  }, [loadServices]);

  const handleControlService = useCallback(
    async (label: string, action: LaunchdAction) => {
      const verb =
        action === 'kickstart' ? '重启' : action === 'enable' ? '启动 / 启用' : '停止 / 禁用';
      if (!confirmDangerous(config?.ui.requireConfirm, `确认${verb}系统服务「${label}」？`)) {
        return;
      }
      try {
        await callTool('services_control_launchd', { label, action });
        notify(`已${verb} ${label}`, 'ok');
        await loadServices();
      } catch (err) {
        notify((err as Error).message, 'err');
      }
    },
    [config?.ui.requireConfirm, loadServices, notify],
  );

  const handleKillPid = useCallback(
    async (pid: number, label: string) => {
      if (pid <= 1) {
        notify(`PID ${pid} 不允许结束`, 'err');
        return;
      }
      if (
        !confirmDangerous(
          config?.ui.requireConfirm,
          `确认向进程 ${label} (PID ${pid}) 发送 SIGTERM？`,
        )
      ) {
        return;
      }
      try {
        await callTool('services_signal_process', { pid, signal: 'SIGTERM' });
        notify(`已终止进程 PID ${pid}`, 'ok');
        await loadServices();
      } catch (err) {
        notify((err as Error).message, 'err');
      }
    },
    [config?.ui.requireConfirm, loadServices, notify],
  );

  const serviceColumns = useMemo<DataTableColumn<LaunchdServiceItem>[]>(
    () => [
      {
        key: 'label',
        title: 'Label',
        minWidth: 200,
        render: (s) => (
          <div className="font-mono text-[var(--text-main)] truncate max-w-[240px]" title={s.label}>
            {s.label}
          </div>
        ),
      },
      {
        key: 'pid',
        title: 'PID',
        minWidth: 72,
        cellClassName: 'font-mono tabular-nums whitespace-nowrap text-[var(--text-secondary)]',
        render: (s) => s.pid ?? '-',
      },
      {
        key: 'status',
        title: '状态',
        minWidth: 84,
        cellClassName: 'whitespace-nowrap',
        render: (s) => {
          const running = s.running || Boolean(s.pid);
          return <Badge tone={running ? 'ok' : 'neutral'}>{running ? '运行中' : '未运行'}</Badge>;
        },
      },
      {
        key: 'actions',
        title: '操作',
        align: 'right',
        fixed: 'right',
        minWidth: 112,
        cellClassName: 'whitespace-nowrap',
        render: (s) => (
          <div className="inline-flex items-center justify-end gap-1">
            {(['kickstart', 'enable', 'disable'] as LaunchdAction[]).map((action) => {
              const actionTitle =
                action === 'kickstart' ? '重启服务' : action === 'enable' ? '启动服务' : '停止服务';
              const tone =
                action === 'kickstart' ? 'blue' : action === 'enable' ? 'emerald' : 'rose';
              return (
                <IconActionButton
                  key={action}
                  label={`${actionTitle} (${LAUNCHD_ACTION_LABEL[action]})`}
                  tone={tone}
                  onClick={() => void handleControlService(s.label, action)}
                >
                  {action === 'kickstart' ? (
                    <RotateCw className="h-3.5 w-3.5" />
                  ) : action === 'enable' ? (
                    <Power className="h-3.5 w-3.5" />
                  ) : (
                    <Square className="h-3.5 w-3.5" />
                  )}
                </IconActionButton>
              );
            })}
          </div>
        ),
      },
    ],
    [handleControlService],
  );

  const portColumns = useMemo<DataTableColumn<PortListenerItem>[]>(
    () => [
      {
        key: 'command',
        title: '进程',
        minWidth: 130,
        render: (p) => (
          <div
            className="font-mono text-[var(--text-main)] truncate max-w-[160px]"
            title={p.command}
          >
            {p.command}
          </div>
        ),
      },
      {
        key: 'pid',
        title: 'PID',
        minWidth: 70,
        cellClassName: 'font-mono tabular-nums whitespace-nowrap text-[var(--text-secondary)]',
        render: (p) => p.pid || '-',
      },
      {
        key: 'endpoint',
        title: '地址/端口',
        minWidth: 150,
        render: (p) => {
          const endpoint = `${p.protocol ? `${p.protocol} ` : ''}${p.address || '-'}`;
          return (
            <div
              className="font-mono text-[11px] text-[var(--text-secondary)] truncate max-w-[180px]"
              title={`${endpoint}${p.state ? ` (${p.state})` : ''} · ${p.user}`}
            >
              {endpoint}
            </div>
          );
        },
      },
      {
        key: 'actions',
        title: '操作',
        align: 'right',
        fixed: 'right',
        minWidth: 64,
        cellClassName: 'whitespace-nowrap',
        render: (p) => (
          <div className="inline-flex items-center justify-end">
            <IconActionButton
              label={p.pid <= 1 ? '系统关键进程不可结束' : `结束进程 (PID ${p.pid})`}
              tone="rose"
              disabled={p.pid <= 1}
              onClick={() => void handleKillPid(p.pid, p.command)}
            >
              <PowerOff className="h-3.5 w-3.5" />
            </IconActionButton>
          </div>
        ),
      },
    ],
    [handleKillPid],
  );

  return (
    <div className="space-y-4">
      <FilterBar
        left={
          <>
            <FormInput
              kind="search"
              value={svcFilter}
              onValueChange={setSvcFilter}
              placeholder="过滤服务名称、命令或端口号..."
              className="w-72 max-w-full"
            />
            <Select
              value={svcStatus}
              onChange={(val) => setSvcStatus(val as 'all' | 'running' | 'stopped')}
              ariaLabel="按服务状态筛选"
              className="w-32"
              options={[
                { value: 'all', label: '全部状态' },
                { value: 'running', label: '仅运行中' },
                { value: 'stopped', label: '已停止' },
              ]}
            />
            <button type="button" onClick={() => void loadServices()} className={btnPrimary}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>刷新</span>
            </button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className={`lg:col-span-7 overflow-hidden flex flex-col ${styles.panelHeight}`}>
          <SectionHeader
            title={`系统守护服务 (${services.length})`}
            icon={<Server className="h-3.5 w-3.5" />}
            tone="emerald"
          />
          <DataTable
            columns={serviceColumns}
            data={services}
            rowKey={(s) => s.label}
            emptyText="暂无符合条件的系统服务"
            maxHeightClassName="flex-1"
            compact
          />
        </Card>

        <Card className={`lg:col-span-5 overflow-hidden flex flex-col ${styles.panelHeight}`}>
          <SectionHeader
            title={`网络监听端口 (${ports.length})`}
            icon={<Network className="h-3.5 w-3.5" />}
            tone="sky"
          />
          <DataTable
            columns={portColumns}
            data={ports}
            rowKey={(p, i) => `${p.pid}-${p.address}-${i}`}
            emptyText="暂无监听端口"
            maxHeightClassName="flex-1"
            compact
          />
        </Card>
      </div>
    </div>
  );
}
