import type { SanitizedConfig, ToolDescriptor } from '../../types';

export type SettingsTab = 'cloud' | 'policy' | 'tools';

export const TOOL_CATEGORY_LABELS: Record<ToolDescriptor['category'], string> = {
  filesystem: '文件',
  terminal: '终端',
  services: '服务',
  git: 'Git',
  mysql: 'MySQL',
  apps: '软件',
  antigravity: 'Antigravity',
  network: '网络',
  clipboard: '桌面/剪贴板',
  docker: 'Docker',
  browser: '浏览器',
  system: '系统',
};

export interface SettingsPageProps {
  config: SanitizedConfig | null;
  tools: ToolDescriptor[];
  onConfigUpdated: (next: SanitizedConfig) => void;
  onQuickStart: () => Promise<void>;
  onQuickStop: () => Promise<void>;
  quickBusy: 'start' | 'stop' | null;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}
