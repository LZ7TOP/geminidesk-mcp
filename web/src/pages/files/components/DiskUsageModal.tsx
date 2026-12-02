import React from 'react';
import { formatBytes } from '../../../lib/api';
import type { DiskUsageResult } from '../../../types';
import { ModalDialog } from '../../../components/ui';

export interface DiskUsageModalProps {
  diskUsage: DiskUsageResult | null;
  currentDir: string;
  onClose: () => void;
}

export function DiskUsageModal({ diskUsage, currentDir, onClose }: DiskUsageModalProps) {
  return (
    <ModalDialog
      open={Boolean(diskUsage)}
      onClose={onClose}
      title="磁盘占用分析"
      subtitle={diskUsage?.path || currentDir}
      widthClass="w-[min(92vw,560px)]"
    >
      {diskUsage && (
        <div className="space-y-4 text-xs">
          <div>
            <div className="flex items-baseline justify-between">
              <span className="text-slate-500 dark:text-slate-400">分区使用率</span>
              <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                {diskUsage.partition.usedPercent}%
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-sky-500 transition-all"
                style={{ width: `${Math.min(100, diskUsage.partition.usedPercent)}%` }}
              />
            </div>
            <div className="mt-2 flex justify-between font-mono text-slate-500 dark:text-slate-400">
              <span>可用 {formatBytes(diskUsage.partition.availableBytes)}</span>
              <span>总容量 {formatBytes(diskUsage.partition.totalBytes)}</span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: '文件数', value: diskUsage.directorySummary.fileCount.toLocaleString() },
              { label: '目录数', value: diskUsage.directorySummary.dirCount.toLocaleString() },
              {
                label: '合计大小',
                value: formatBytes(diskUsage.directorySummary.totalSizeBytes),
              },
            ].map((m) => (
              <div
                key={m.label}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3"
              >
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.label}</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                  {m.value}
                </div>
              </div>
            ))}
          </div>
          {diskUsage.directorySummary.truncated && (
            <p className="text-amber-600 dark:text-amber-400">
              文件数超过扫描上限，目录统计结果不完整。
            </p>
          )}
        </div>
      )}
    </ModalDialog>
  );
}
