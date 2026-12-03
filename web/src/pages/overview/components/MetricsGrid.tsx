import React from 'react';
import { Activity, Cpu, HardDrive, Layers } from 'lucide-react';
import { formatBytes, formatUptime } from '../../../lib/api';
import type { DiskUsageResult, EnvInfo, SanitizedConfig, ViewKey } from '../../../types';
import { Badge, Card, IconTile } from '../../../components/ui';

export interface MetricsGridProps {
  envInfo: EnvInfo | null;
  diskInfo: DiskUsageResult['partition'] | null;
  config: SanitizedConfig | null;
  toolCount: number;
  onJumpView: (view: ViewKey) => void;
}

export function MetricsGrid({
  envInfo,
  diskInfo,
  config,
  toolCount,
  onJumpView,
}: MetricsGridProps) {
  const memTotal = envInfo?.memory.totalBytes ?? 0;
  const memFree = envInfo?.memory.freeBytes ?? 0;
  const memUsed = Math.max(0, memTotal - memFree);
  const memPct = memTotal > 0 ? Math.round((memUsed / memTotal) * 100) : 0;
  const cpuLoad = envInfo?.loadAvg?.[0] ?? 0;
  const cpuPct =
    typeof envInfo?.cpuUsagePercent === 'number'
      ? Math.min(100, Math.round(envInfo.cpuUsagePercent))
      : envInfo?.cpus
        ? Math.min(100, Math.round((cpuLoad / envInfo.cpus) * 100))
        : 0;
  const isWinPlatform = envInfo?.platform === 'win32';
  const diskPct = diskInfo?.usedPercent ?? 0;

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Card className="p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--text-muted)]">主机与 CPU 负载</span>
          <IconTile tone="blue" size="sm" variant="solid">
            <Cpu className="h-3.5 w-3.5" />
          </IconTile>
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <div className="text-xl font-bold tracking-tight text-[var(--text-main)] truncate">
            {envInfo?.hostname || '-'}
          </div>
          <span className="text-xs font-semibold font-mono text-[#0071e3] dark:text-[#64b5ff]">
            {cpuPct}%
          </span>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--surface-subtle)]">
          <div
            className="h-full rounded-full bg-[#0071e3] dark:bg-[#0a84ff] transition-all"
            style={{ width: `${cpuPct}%` }}
          />
        </div>
        <div className="mt-2.5 text-[11px] text-[var(--text-muted)] truncate">
          {envInfo
            ? `${envInfo.cpus} 核心 · ${isWinPlatform ? `CPU ${cpuPct}%` : `Load ${cpuLoad.toFixed(2)}`} · 运行 ${formatUptime(envInfo.uptimeSeconds)}`
            : '-'}
        </div>
      </Card>

      <Card className="p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--text-muted)]">内存占用</span>
          <IconTile tone="emerald" size="sm" variant="solid">
            <Activity className="h-3.5 w-3.5" />
          </IconTile>
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <div className="text-xl font-bold tracking-tight tabular-nums text-[var(--text-main)]">
            {memTotal ? `${memPct}%` : '-'}
          </div>
          <span className="text-xs font-mono text-[var(--text-muted)]">
            {memTotal ? `${formatBytes(memUsed)} / ${formatBytes(memTotal)}` : '-'}
          </span>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--surface-subtle)]">
          <div
            className="h-full rounded-full bg-[#34c759] dark:bg-[#30d158] transition-all"
            style={{ width: `${memPct}%` }}
          />
        </div>
        <div className="mt-2.5 text-[11px] text-[var(--text-muted)]">
          可用内存 {formatBytes(memFree)}
        </div>
      </Card>

      <Card className="p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--text-muted)]">系统磁盘</span>
          <IconTile tone="sky" size="sm" variant="solid">
            <HardDrive className="h-3.5 w-3.5" />
          </IconTile>
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <div className="text-xl font-bold tracking-tight tabular-nums text-[var(--text-main)]">
            {diskInfo ? `${diskPct}%` : '-'}
          </div>
          <span className="text-xs font-mono text-[var(--text-muted)]">
            可用 {formatBytes(diskInfo?.availableBytes)}
          </span>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--surface-subtle)]">
          <div
            className="h-full rounded-full bg-[#32ade6] dark:bg-[#64d2ff] transition-all"
            style={{ width: `${diskPct}%` }}
          />
        </div>
        <div className="mt-2.5 text-[11px] text-[var(--text-muted)]">
          总容量 {formatBytes(diskInfo?.totalBytes)}
        </div>
      </Card>

      <Card className="p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--text-muted)]">权限与能力目录</span>
          <IconTile tone="purple" size="sm" variant="solid">
            <Layers className="h-3.5 w-3.5" />
          </IconTile>
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <div className="text-xl font-bold tracking-tight text-[var(--text-main)]">
            {config?.accessMode === 'full' ? '完全开放' : '白名单受限'}
          </div>
          <Badge tone="info">{toolCount} 个 MCP 工具</Badge>
        </div>
        <div className="mt-2.5 text-[11px] text-[var(--text-muted)] truncate">
          监听 {config ? `${config.http.host}:${config.http.port}${config.http.path}` : '-'}
        </div>
        <div className="mt-2 flex gap-3">
          <button
            type="button"
            onClick={() => onJumpView('security')}
            className="text-[11px] font-semibold text-[#0071e3] dark:text-[#64b5ff] hover:underline cursor-pointer"
          >
            安全与会话
          </button>
          <button
            type="button"
            onClick={() => onJumpView('settings')}
            className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-main)] hover:underline cursor-pointer"
          >
            接入配置
          </button>
        </div>
      </Card>
    </div>
  );
}
