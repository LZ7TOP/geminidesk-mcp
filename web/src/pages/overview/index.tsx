import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, callTool } from '../../lib/api';
import type {
  AuditEntry,
  CloudGeminiInfo,
  DaemonStatus,
  DiskUsageResult,
  SanitizedConfig,
  TunnelStatus,
} from '../../types';
import { AuditDetailModal } from '../../components/ui';
import styles from './OverviewPage.module.css';
import type { OverviewPageProps } from './types';
import { QuickControlCard } from './components/QuickControlCard';
import { MetricsGrid } from './components/MetricsGrid';
import {
  CapabilityTogglesCard,
  type ToggleableCapability,
} from './components/CapabilityTogglesCard';
import { RecentActivityCard } from './components/RecentActivityCard';
import { ProjectUpdateCard } from './components/ProjectUpdateCard';

export function OverviewPage({
  config,
  envInfo,
  toolCount,
  liveLogs,
  onJumpView,
  onConfigUpdated,
  onQuickStart,
  onQuickStop,
  quickBusy,
  lastQuickSteps,
  notify,
}: OverviewPageProps) {
  const [daemon, setDaemon] = useState<DaemonStatus | null>(null);
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(null);
  const [cloudGemini, setCloudGemini] = useState<CloudGeminiInfo | null>(null);
  const [recentAudit, setRecentAudit] = useState<AuditEntry[]>([]);
  const [selectedAudit, setSelectedAudit] = useState<AuditEntry | null>(null);
  const [diskInfo, setDiskInfo] = useState<DiskUsageResult['partition'] | null>(null);
  const [busyDaemon, setBusyDaemon] = useState(false);

  const loadOverviewData = useCallback(async () => {
    try {
      const [dRes, tRes, eRes, aRes] = await Promise.all([
        apiFetch<{ ok: true; daemon: DaemonStatus }>('/api/daemon/status'),
        apiFetch<{ ok: true; tunnel: TunnelStatus }>('/api/tunnel/status'),
        apiFetch<{ ok: true; cloudGemini: CloudGeminiInfo }>('/api/export-client-config'),
        apiFetch<{ ok: true; entries: AuditEntry[] }>('/api/audit?limit=6'),
      ]);
      setDaemon(dRes.daemon);
      setTunnel(tRes.tunnel);
      setCloudGemini(eRes.cloudGemini);
      setRecentAudit(aRes.entries || []);

      const diskTarget = config?.allowedRoots?.[0] || '.';
      const disk = await callTool<DiskUsageResult>('fs_disk_usage', { path: diskTarget }).catch(
        () => null,
      );
      if (disk?.partition) setDiskInfo(disk.partition);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  }, [config?.allowedRoots, notify]);

  useEffect(() => {
    void loadOverviewData();
  }, [loadOverviewData, quickBusy]);

  const toggleCapability = async (key: ToggleableCapability) => {
    if (!config) return;
    const current =
      key === 'antigravity'
        ? (config.antigravity?.enabled ?? true)
        : key === 'browser'
          ? (config.browser?.enabled ?? true)
          : config[key].enabled;
    try {
      const res = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config', {
        method: 'PUT',
        body: JSON.stringify({ [key]: { enabled: !current } }),
      });
      await apiFetch('/api/config/save', { method: 'POST', body: '{}' });
      onConfigUpdated(res.config);
      notify(`${key} 模块已${!current ? '开启' : '关闭'}`, 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleRestartDaemon = async () => {
    setBusyDaemon(true);
    try {
      const res = await apiFetch<{ ok: true; daemon: DaemonStatus }>('/api/daemon/restart', {
        method: 'POST',
        body: '{}',
      });
      setDaemon(res.daemon);
      notify('后台守护服务已重启', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusyDaemon(false);
    }
  };

  return (
    <div className={styles.container}>
      <QuickControlCard
        config={config}
        daemon={daemon}
        tunnel={tunnel}
        cloudGemini={cloudGemini}
        quickBusy={quickBusy}
        busyDaemon={busyDaemon}
        lastQuickSteps={lastQuickSteps}
        onQuickStart={() => void onQuickStart()}
        onQuickStop={() => void onQuickStop()}
        onRestartDaemon={() => void handleRestartDaemon()}
        onCopiedUrl={() => notify('已复制接入 URL', 'ok')}
      />

      <MetricsGrid
        envInfo={envInfo}
        diskInfo={diskInfo}
        config={config}
        toolCount={toolCount}
        onJumpView={onJumpView}
      />

      <div className="grid gap-4 lg:grid-cols-12">
        <CapabilityTogglesCard
          config={config}
          onJumpView={onJumpView}
          onToggleCapability={(key) => void toggleCapability(key)}
        />
        <RecentActivityCard
          liveLogs={liveLogs}
          recentAudit={recentAudit}
          onJumpView={onJumpView}
          onSelectAudit={setSelectedAudit}
        />
      </div>

      <ProjectUpdateCard
        toolCount={toolCount}
        daemonInstalled={Boolean(daemon?.installed)}
        onJumpView={onJumpView}
        notify={notify}
      />

      <AuditDetailModal
        entry={selectedAudit}
        onClose={() => setSelectedAudit(null)}
        onCopied={(msg) => notify(msg, 'ok')}
      />
    </div>
  );
}

export { OverviewPage as OverviewView };
