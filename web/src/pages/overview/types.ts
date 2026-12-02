import type {
  EnvInfo,
  QuickStartStep,
  RuntimeLogEntry,
  SanitizedConfig,
  ViewKey,
} from '../../types';

export interface ProjectUpdateInfo {
  currentVersion: string;
  isGitRepo: boolean;
  branch: string | null;
  remoteUrl: string | null;
  currentCommit: string | null;
  remoteCommit: string | null;
  behindCount: number;
  aheadCount: number;
  dirty: boolean;
  dirtyFilesCount: number;
  hasUpdate: boolean;
  commits: Array<{ hash: string; date: string; author: string; message: string }>;
  latestRelease: { tag: string; name: string; url: string; publishedAt: string } | null;
  checkedAt: string;
  warning?: string;
}

export interface UpdateApplyStep {
  key: string;
  label: string;
  ok: boolean;
  durationMs: number;
  detail: string;
}

export interface OverviewPageProps {
  config: SanitizedConfig | null;
  envInfo: EnvInfo | null;
  toolCount: number;
  liveLogs: RuntimeLogEntry[];
  onJumpView: (view: ViewKey) => void;
  onConfigUpdated: (next: SanitizedConfig) => void;
  onQuickStart: () => Promise<void>;
  onQuickStop: () => Promise<void>;
  quickBusy: 'start' | 'stop' | null;
  lastQuickSteps: QuickStartStep[];
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}
