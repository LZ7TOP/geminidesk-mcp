import type React from 'react';
import {
  Blocks,
  Bot,
  FileText,
  FolderOpen,
  LayoutDashboard,
  Server,
  Settings,
  Shield,
  SlidersHorizontal,
  Terminal,
} from 'lucide-react';
import type { ViewKey } from '../types';
import type { IconTone } from '../components/ui';

export interface NavItem {
  key: ViewKey;
  label: string;
  group: string;
  tone: IconTone;
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'overview', label: '系统总览', group: '工作台', tone: 'blue', icon: LayoutDashboard },
  { key: 'files', label: '文件管理', group: '工作台', tone: 'sky', icon: FolderOpen },
  { key: 'terminal', label: '流式终端', group: '工作台', tone: 'slate', icon: Terminal },
  { key: 'antigravity', label: '模型协同', group: '工作台', tone: 'purple', icon: Bot },
  { key: 'ops', label: '运维服务', group: '运维工具', tone: 'emerald', icon: Server },
  { key: 'extensions', label: 'MCP 中心', group: '运维工具', tone: 'indigo', icon: Blocks },
  { key: 'logs', label: '日志审计', group: '运维工具', tone: 'amber', icon: FileText },
  { key: 'config', label: '软件配置', group: '系统配置', tone: 'teal', icon: SlidersHorizontal },
  { key: 'security', label: '安全策略', group: '系统配置', tone: 'rose', icon: Shield },
  { key: 'settings', label: '接入设置', group: '系统配置', tone: 'indigo', icon: Settings },
];
