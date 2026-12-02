import type { SanitizedConfig } from '../../types';

export type OpsTab = 'services' | 'git' | 'mysql' | 'apps' | 'browser';
export type LaunchdAction = 'kickstart' | 'enable' | 'disable';

export const LAUNCHD_ACTION_LABEL: Record<LaunchdAction, string> = {
  kickstart: '重启',
  enable: '启用',
  disable: '停用',
};

export interface OpsPageProps {
  config: SanitizedConfig | null;
  onConfigUpdated: (next: SanitizedConfig) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}
