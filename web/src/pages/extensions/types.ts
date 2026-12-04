import type { SanitizedConfig } from '../../types';

export type ExtensionsTab = 'local' | 'upstream' | 'skills';

export type LocalClientId = 'antigravity' | 'claude-code' | 'codex' | 'cursor' | 'claude-desktop';

export interface LocalClientSummary {
  id: LocalClientId;
  name: string;
  configPath: string;
  exists: boolean;
  editable: boolean;
  serverCount: number;
}

export interface LocalMcpServerItem {
  clientId: LocalClientId;
  clientName: string;
  configPath: string;
  serverId: string;
  transport: 'http' | 'stdio';
  url?: string;
  command?: string;
  args?: string[];
  headerKeys: string[];
  envKeys: string[];
  hasSecrets: boolean;
  disabled?: boolean;
  linked: boolean;
  linkedEnabled: boolean;
  linkedServerId?: string;
  editable: boolean;
}

export interface UpstreamToolItem {
  originalName: string;
  registeredName: string;
  description: string;
}

export interface UpstreamServerItem {
  id: string;
  name: string;
  enabled: boolean;
  transport: 'http' | 'stdio';
  url?: string;
  command?: string;
  args?: string[];
  toolPrefix: string;
  connected: boolean;
  toolCount: number;
  tools: UpstreamToolItem[];
  lastSyncedAt?: string;
  lastError?: string;
  sourceClient?: string;
  headerKeys: string[];
  envKeys: string[];
}

export interface LocalSkillItem {
  name: string;
  description: string;
  dir: string;
  sourceRoot: string;
  files: string[];
}

export interface ExtensionsOverview {
  enabled: boolean;
  skillsDirs: string[];
  localClients: LocalClientSummary[];
  localServers: LocalMcpServerItem[];
  upstreamServers: UpstreamServerItem[];
  skills: LocalSkillItem[];
}

export interface ExtensionsPageProps {
  config: SanitizedConfig | null;
  onConfigUpdated: (cfg: SanitizedConfig) => void;
  onToolsChanged: () => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}
