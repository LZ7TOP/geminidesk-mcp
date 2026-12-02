import React, { useState } from 'react';
import { Activity } from 'lucide-react';
import { Badge, SegmentedTabs } from '../../components/ui';
import styles from './LogsPage.module.css';
import type { LogsPageProps, LogsTab } from './types';
import { LiveLogsTab } from './components/LiveLogsTab';
import { AuditRecordsTab } from './components/AuditRecordsTab';
import { LocalLogFilesTab } from './components/LocalLogFilesTab';

export function LogsPage({
  config,
  onConfigUpdated,
  liveLogs,
  liveConnected,
  livePaused,
  onToggleLivePause,
  onClearLiveLogs,
  notify,
}: LogsPageProps) {
  const [tab, setTab] = useState<LogsTab>('live');
  const [auditTotal, setAuditTotal] = useState<number | undefined>(undefined);
  const [filesCount, setFilesCount] = useState(0);

  return (
    <div className={styles.container}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'live', label: '实时运行日志', badge: liveLogs.length },
            { value: 'audit', label: '操作审计记录', badge: auditTotal },
            { value: 'files', label: '本地日志文件清理', badge: filesCount || undefined },
          ]}
        />
        <Badge tone={livePaused ? 'warn' : liveConnected ? 'ok' : 'neutral'}>
          <Activity className="h-3.5 w-3.5" />
          {livePaused ? 'SSE 已暂停' : liveConnected ? 'SSE 实时推送在线' : '等待连接...'}
        </Badge>
      </div>

      {tab === 'live' && (
        <LiveLogsTab
          liveLogs={liveLogs}
          livePaused={livePaused}
          onToggleLivePause={onToggleLivePause}
          onClearLiveLogs={onClearLiveLogs}
        />
      )}
      {tab === 'audit' && (
        <AuditRecordsTab
          config={config}
          onConfigUpdated={onConfigUpdated}
          onTotalChange={setAuditTotal}
          notify={notify}
        />
      )}
      {tab === 'files' && (
        <LocalLogFilesTab config={config} onCountChange={setFilesCount} notify={notify} />
      )}
    </div>
  );
}

export { LogsPage as LogsView };
