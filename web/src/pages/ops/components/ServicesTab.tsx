import React, { useCallback, useEffect, useState } from 'react';
import { Power, RefreshCw, RotateCw, Server, Square } from 'lucide-react';
import { callTool, confirmDangerous } from '../../../lib/api';
import { useDebouncedValue } from '../../../lib/useDebouncedValue';
import type { LaunchdServiceItem, PortListenerItem, SanitizedConfig } from '../../../types';
import { Badge, btnGhost, btnPrimary, Card, inputCls, Select } from '../../../components/ui';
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

  const handleControlService = async (label: string, action: LaunchdAction) => {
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
  };

  const handleKillPid = async (pid: number, label: string) => {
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
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center gap-2.5">
        <input
          type="search"
          value={svcFilter}
          onChange={(e) => setSvcFilter(e.target.value)}
          placeholder="过滤服务名称、命令或端口号..."
          className={`${inputCls} max-w-xs`}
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
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className={`lg:col-span-7 overflow-hidden flex flex-col ${styles.panelHeight}`}>
          <div className="border-b border-slate-100 dark:border-slate-800 px-4 py-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold flex items-center gap-1.5">
              <Server className="h-4 w-4 text-indigo-500" />
              <span>系统守护服务 ({services.length})</span>
            </h3>
          </div>
          <div className="table-scroll flex-1">
            <table className="sticky-table w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-3 py-2">Label</th>
                  <th className="px-3 py-2">PID</th>
                  <th className="px-3 py-2">状态</th>
                  <th className="px-3 py-2 text-right">快捷控制</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {services.map((s) => {
                  const running = s.running || Boolean(s.pid);
                  return (
                    <tr key={s.label} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2 font-mono truncate max-w-[220px]" title={s.label}>
                        {s.label}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums">{s.pid ?? '-'}</td>
                      <td className="px-3 py-2">
                        <Badge tone={running ? 'ok' : 'neutral'}>
                          {running ? '运行中' : '未运行'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                        {(['kickstart', 'enable', 'disable'] as LaunchdAction[]).map((action) => {
                          const actionTitle =
                            action === 'kickstart' ? '重启' : action === 'enable' ? '启动' : '停止';
                          return (
                            <button
                              key={action}
                              type="button"
                              onClick={() => void handleControlService(s.label, action)}
                              title={`${actionTitle} (${LAUNCHD_ACTION_LABEL[action]})`}
                              aria-label={`${actionTitle} ${s.label}`}
                              className={btnGhost}
                            >
                              {action === 'kickstart' ? (
                                <RotateCw className="h-3.5 w-3.5 text-indigo-500" />
                              ) : action === 'enable' ? (
                                <Power className="h-3.5 w-3.5 text-emerald-500" />
                              ) : (
                                <Square className="h-3.5 w-3.5 text-rose-500" />
                              )}
                            </button>
                          );
                        })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className={`lg:col-span-5 overflow-hidden flex flex-col ${styles.panelHeight}`}>
          <div className="border-b border-slate-100 dark:border-slate-800 px-4 py-3">
            <h3 className="text-xs font-semibold">网络监听端口 ({ports.length})</h3>
          </div>
          <div className="table-scroll flex-1">
            <table className="sticky-table w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-3 py-2">进程</th>
                  <th className="px-3 py-2">PID</th>
                  <th className="px-3 py-2">地址/端口</th>
                  <th className="px-3 py-2 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {ports.map((p, i) => {
                  const endpoint = `${p.protocol ? `${p.protocol} ` : ''}${p.address || '-'}`;
                  return (
                    <tr
                      key={`${p.pid}-${p.address}-${i}`}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-3 py-2 font-mono truncate max-w-[160px]" title={p.command}>
                        {p.command}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums">{p.pid || '-'}</td>
                      <td
                        className="px-3 py-2 font-mono text-[11px] truncate max-w-[180px]"
                        title={`${endpoint}${p.state ? ` (${p.state})` : ''} · ${p.user}`}
                      >
                        {endpoint}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => void handleKillPid(p.pid, p.command)}
                          disabled={p.pid <= 1}
                          className="text-xs text-rose-500 hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer disabled:cursor-not-allowed"
                        >
                          结束
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
