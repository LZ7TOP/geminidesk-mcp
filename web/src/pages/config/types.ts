import type { SanitizedConfig } from '../../types';

export type ConfigTab = 'mysql' | 'git' | 'apps' | 'antigravity' | 'runtime';

export interface MysqlProfileDraft {
  originalName: string | null;
  name: string;
  host: string;
  port: string;
  user: string;
  password: string;
  clearPassword: boolean;
  hasPassword: boolean;
  database: string;
}

export interface DetectedCliTool {
  name: string;
  installed: boolean;
  path: string | null;
  version: string | null;
}

export type ConfigApplyFn = (patch: Record<string, unknown>, successMsg: string) => Promise<void>;

export interface ConfigPageProps {
  config: SanitizedConfig | null;
  onConfigUpdated: (next: SanitizedConfig) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}
