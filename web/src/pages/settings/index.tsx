import React, { useState } from 'react';
import { SegmentedTabs } from '../../components/ui';
import styles from './SettingsPage.module.css';
import type { SettingsPageProps, SettingsTab } from './types';
import { CloudTunnelTab } from './components/CloudTunnelTab';
import { PolicySecurityTab } from './components/PolicySecurityTab';
import { ToolsPlaygroundTab } from './components/ToolsPlaygroundTab';

export function SettingsPage({
  config,
  tools,
  onConfigUpdated,
  onQuickStart,
  onQuickStop,
  quickBusy,
  notify,
}: SettingsPageProps) {
  const [tab, setTab] = useState<SettingsTab>('cloud');

  return (
    <div className={styles.container}>
      <SegmentedTabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'cloud', label: '网页端 Gemini 与隧道接入' },
          { value: 'policy', label: '权限与安全策略' },
          { value: 'tools', label: '协议自检与工具调试', badge: tools.length },
        ]}
      />

      {tab === 'cloud' && (
        <CloudTunnelTab
          config={config}
          quickBusy={quickBusy}
          onConfigUpdated={onConfigUpdated}
          onQuickStart={onQuickStart}
          onQuickStop={onQuickStop}
          notify={notify}
        />
      )}
      {tab === 'policy' && (
        <PolicySecurityTab config={config} onConfigUpdated={onConfigUpdated} notify={notify} />
      )}
      {tab === 'tools' && <ToolsPlaygroundTab tools={tools} notify={notify} />}
    </div>
  );
}

export { SettingsPage as SettingsView };
