import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { SegmentedTabs } from '../../components/ui';
import { PolicySecurityTab } from '../settings/components/PolicySecurityTab';
import styles from './SecurityPage.module.css';
import type { SecurityPageProps, SecurityTab, TrafficSnapshot } from './types';
import { OnlineSessionsTab } from './components/OnlineSessionsTab';
import { RecentRequestsTab } from './components/RecentRequestsTab';

export function SecurityPage({ config, onConfigUpdated, notify }: SecurityPageProps) {
  const [tab, setTab] = useState<SecurityTab>('policy');
  const [snapshot, setSnapshot] = useState<TrafficSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ ok: true } & TrafficSnapshot>('/api/sessions?limit=200');
      setSnapshot(res);
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  useEffect(() => {
    if (!autoRefresh || tab === 'policy') return;
    const timer = setInterval(() => void loadSnapshot(), 5000);
    return () => clearInterval(timer);
  }, [autoRefresh, loadSnapshot, tab]);

  return (
    <div className={styles.container}>
      <SegmentedTabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'policy', label: '权限与安全策略' },
          {
            value: 'sessions',
            label: '在线会话与用户',
            badge: snapshot?.summary.totalOnline,
          },
          {
            value: 'requests',
            label: '实时请求记录',
            badge: snapshot?.summary.totalRequests,
          },
        ]}
      />

      {tab === 'policy' && (
        <PolicySecurityTab config={config} onConfigUpdated={onConfigUpdated} notify={notify} />
      )}
      {tab === 'sessions' && (
        <OnlineSessionsTab
          snapshot={snapshot}
          loading={loading}
          autoRefresh={autoRefresh}
          onToggleAutoRefresh={() => setAutoRefresh((v) => !v)}
          onRefresh={loadSnapshot}
          notify={notify}
        />
      )}
      {tab === 'requests' && (
        <RecentRequestsTab
          snapshot={snapshot}
          loading={loading}
          autoRefresh={autoRefresh}
          onToggleAutoRefresh={() => setAutoRefresh((v) => !v)}
          onRefresh={loadSnapshot}
          notify={notify}
        />
      )}
    </div>
  );
}

export { SecurityPage as SecurityView };
