import React from 'react';
import { Activity, Cpu, HardDrive, Layers } from 'lucide-react';
import { formatBytes, formatUptime } from '../../../lib/api';
import type { DiskUsageResult, EnvInfo, SanitizedConfig, ViewKey } from '../../../types';
import { Badge, Card } from '../../../components/ui';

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
      <Card className="p-4">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>主机与 CPU 负载</span>
          <Cpu className="h-4 w-4 text-indigo-500" />
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <div className="text-xl font-semibold text-slate-900 dark:text-white truncate">
            {envInfo?.hostname || '-'}
          </div>
          <span className="text-xs font-mono text-indigo-600 dark:text-indigo-400">{cpuPct}%</span>
        </div>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-indigo-500 transition-all"
            style={{ width: `${cpuPct}%` }}
          />
        </div>
        <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 truncate">
          {envInfo
            ? `${envInfo.cpus} 核心 · ${isWinPlatform ? `CPU ${cpuPct}%` : `Load ${cpuLoad.toFixed(2)}`} · 运行 ${formatUptime(envInfo.uptimeSeconds)}`
            : '-'}
        </div>
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>内存占用</span>
          <Activity className="h-4 w-4 text-emerald-500" />
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <div className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {memTotal ? `${memPct}%` : '-'}
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {memTotal ? `${formatBytes(memUsed)} / ${formatBytes(memTotal)}` : '-'}
          </span>
        </div>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all"
            style={{ width: `${memPct}%` }}
          />
        </div>
        <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          可用内存 {formatBytes(memFree)}
        </div>
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>系统磁盘</span>
          <HardDrive className="h-4 w-4 text-sky-500" />
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <div className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {diskInfo ? `${diskPct}%` : '-'}
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            可用 {formatBytes(diskInfo?.availableBytes)}
          </span>
        </div>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-sky-500 transition-all"
            style={{ width: `${diskPct}%` }}
          />
        </div>
        <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          总容量 {formatBytes(diskInfo?.totalBytes)}
        </div>
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>权限与能力目录</span>
          <Layers className="h-4 w-4 text-violet-500" />
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <div className="text-xl font-semibold text-slate-900 dark:text-white">
            {config?.accessMode === 'full' ? '完全开放' : '白名单受限'}
          </div>
          <Badge tone="info">{toolCount} 个 MCP 工具</Badge>
        </div>
        <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 truncate">
          监听 {config ? `${config.http.host}:${config.http.port}${config.http.path}` : '-'}
        </div>
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={() => onJumpView('settings')}
            className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            调整权限与配置
          </button>
        </div>
      </Card>
    </div>
  );
}
