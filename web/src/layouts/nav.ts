import type React from 'react';
import {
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

export interface NavItem {
  key: ViewKey;
  label: string;
  group: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'overview', label: '系统总览', group: '工作台', icon: LayoutDashboard },
  { key: 'files', label: '文件管理', group: '工作台', icon: FolderOpen },
  { key: 'terminal', label: '流式终端', group: '工作台', icon: Terminal },
  { key: 'antigravity', label: '模型协同', group: '工作台', icon: Bot },
  { key: 'ops', label: '运维服务', group: '运维工具', icon: Server },
  { key: 'logs', label: '日志审计', group: '运维工具', icon: FileText },
  { key: 'config', label: '软件配置', group: '系统配置', icon: SlidersHorizontal },
  { key: 'security', label: '安全策略', group: '系统配置', icon: Shield },
  { key: 'settings', label: '接入设置', group: '系统配置', icon: Settings },
];
