import React, { useCallback, useState } from 'react';
import { apiFetch } from '../../lib/api';
import type { SanitizedConfig } from '../../types';
import { Badge, SegmentedTabs } from '../../components/ui';
import styles from './ConfigPage.module.css';
import type { ConfigApplyFn, ConfigPageProps, ConfigTab } from './types';
import { MysqlConfigTab } from './components/MysqlConfigTab';
import { GitToolsTab } from './components/GitToolsTab';
import { AppsPresetTab } from './components/AppsPresetTab';
import { AntigravityConfigTab } from './components/AntigravityConfigTab';
import { RuntimeConfigTab } from './components/RuntimeConfigTab';
import { ConfigDocsCard } from './components/ConfigDocsCard';

export function ConfigPage({ config, onConfigUpdated, notify }: ConfigPageProps) {
  const [tab, setTab] = useState<ConfigTab>('mysql');
  const [saving, setSaving] = useState(false);

  const applyAndSave = useCallback<ConfigApplyFn>(
    async (patch, successMsg) => {
      setSaving(true);
      try {
        const res = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config', {
          method: 'PUT',
          body: JSON.stringify(patch),
        });
        await apiFetch('/api/config/save', { method: 'POST', body: '{}' });
        onConfigUpdated(res.config);
        notify(successMsg, 'ok');
      } catch (err) {
        notify((err as Error).message, 'err');
      } finally {
        setSaving(false);
      }
    },
    [onConfigUpdated, notify],
  );

  const profilesCount = config?.mysql.profiles.length ?? 0;
  const presetsCount = config?.apps.presets.length ?? 0;

  return (
    <div className={styles.container}>
      <div className={styles.tabHeader}>
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'mysql', label: 'MySQL 数据库', badge: profilesCount },
            { value: 'git', label: 'Git 与本机工具' },
            { value: 'apps', label: '软件快捷预设', badge: presetsCount },
            { value: 'antigravity', label: 'Antigravity' },
            { value: 'runtime', label: '终端 / 文件 / 审计' },
          ]}
        />
        {config?.configFilePath && (
          <Badge tone="neutral" className="font-mono max-w-full truncate">
            配置文件：{config.configFilePath}
          </Badge>
        )}
      </div>

      {tab === 'mysql' && (
        <MysqlConfigTab
          config={config}
          saving={saving}
          applyAndSave={applyAndSave}
          notify={notify}
        />
      )}
      {tab === 'git' && (
        <GitToolsTab config={config} saving={saving} applyAndSave={applyAndSave} notify={notify} />
      )}
      {tab === 'apps' && (
        <AppsPresetTab
          config={config}
          saving={saving}
          applyAndSave={applyAndSave}
          notify={notify}
        />
      )}
      {tab === 'antigravity' && (
        <AntigravityConfigTab config={config} saving={saving} applyAndSave={applyAndSave} />
      )}
      {tab === 'runtime' && (
        <RuntimeConfigTab config={config} saving={saving} applyAndSave={applyAndSave} />
      )}

      <ConfigDocsCard />
    </div>
  );
}

export { ConfigPage as ConfigView };
