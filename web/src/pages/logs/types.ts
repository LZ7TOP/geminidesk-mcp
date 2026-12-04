import type { RuntimeLogEntry, SanitizedConfig } from '../../types';

export type LogsTab = 'live' | 'audit' | 'files';

export interface ScannedLogFile {
  name: string;
  path: string;
  sizeBytes: number;
  ageDays: number;
  modifiedAt: string;
}

export const CAT_LABELS: Record<string, string> = {
  read: '只读',
  write: '写入',
  delete: '删除',
  exec: '终端',
  control: '控制',
};

export const MODULE_LABELS: Record<string, string> = {
  filesystem: '文件系统',
  terminal: '终端',
  services: '系统服务',
  git: 'Git',
  mysql: 'MySQL',
  apps: '软件预设',
  antigravity: 'Antigravity',
  browser: '浏览器',
  docker: 'Docker',
  network: '网络调试',
  clipboard: '桌面/剪贴板',
  extensions: '扩展与技能',
  system: '系统/审计',
};

export const LOG_TAG_LABELS: Record<string, string> = {
  ...MODULE_LABELS,
  tool: 'MCP 工具',
  http: 'HTTP 服务',
  tunnel: '公网隧道',
  daemon: '守护进程',
  ui: 'Web 控制台',
  config: '配置热更新',
};

export interface LogsPageProps {
  config: SanitizedConfig | null;
  onConfigUpdated?: (cfg: SanitizedConfig) => void;
  liveLogs: RuntimeLogEntry[];
  liveConnected: boolean;
  livePaused: boolean;
  onToggleLivePause: () => void;
  onClearLiveLogs: () => Promise<void>;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}
