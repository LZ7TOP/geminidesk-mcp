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

export interface LogsPageProps {
  config: SanitizedConfig | null;
  liveLogs: RuntimeLogEntry[];
  liveConnected: boolean;
  livePaused: boolean;
  onToggleLivePause: () => void;
  onClearLiveLogs: () => Promise<void>;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}
