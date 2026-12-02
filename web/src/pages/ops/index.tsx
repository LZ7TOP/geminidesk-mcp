import React, { useState } from 'react';
import { SegmentedTabs } from '../../components/ui';
import styles from './OpsPage.module.css';
import type { OpsPageProps, OpsTab } from './types';
import { ServicesTab } from './components/ServicesTab';
import { GitOpsTab } from './components/GitOpsTab';
import { MysqlOpsTab } from './components/MysqlOpsTab';
import { AppsOpsTab } from './components/AppsOpsTab';
import { BrowserOpsTab } from './components/BrowserOpsTab';

export function OpsPage({ config, onConfigUpdated, notify }: OpsPageProps) {
  const [tab, setTab] = useState<OpsTab>('services');
  const [servicesCount, setServicesCount] = useState(0);

  return (
    <div className={styles.container}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'services', label: '系统服务与端口', badge: servicesCount },
            { value: 'git', label: 'Git 快捷管理' },
            { value: 'mysql', label: 'MySQL 数据库', badge: config?.mysql?.profiles?.length ?? 0 },
            { value: 'apps', label: '常用软件预设', badge: config?.apps?.presets?.length ?? 0 },
            { value: 'browser', label: '浏览器检查' },
          ]}
        />
      </div>

      {tab === 'services' && (
        <ServicesTab config={config} onServicesCountChange={setServicesCount} notify={notify} />
      )}
      {tab === 'git' && <GitOpsTab config={config} notify={notify} />}
      {tab === 'mysql' && <MysqlOpsTab config={config} notify={notify} />}
      {tab === 'apps' && (
        <AppsOpsTab config={config} onConfigUpdated={onConfigUpdated} notify={notify} />
      )}
      {tab === 'browser' && <BrowserOpsTab config={config} notify={notify} />}
    </div>
  );
}

export { OpsPage as OpsView };
