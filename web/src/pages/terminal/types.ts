import type { SanitizedConfig } from '../../types';

export interface TermTab {
  id: number;
  title: string;
  cwd: string;
  runId: string | null;
  meta: string;
  buffer: string;
  history: string[];
}

export interface QuickCommand {
  label: string;
  cmd: string;
}

export const POSIX_QUICK_COMMANDS: QuickCommand[] = [
  { label: 'pwd & ls', cmd: 'pwd && ls -la' },
  { label: 'git status', cmd: 'git status -sb' },
  { label: '系统负载', cmd: 'uptime && vm_stat | head -n 8' },
  { label: '监听端口', cmd: 'lsof -iTCP -sTCP:LISTEN -P -n | head -n 20' },
  { label: '实时流测试', cmd: 'for i in 1 2 3; do echo "tick $i"; sleep 0.4; done' },
];

export const WIN_QUICK_COMMANDS: QuickCommand[] = [
  { label: '当前目录', cmd: 'cd && dir' },
  { label: 'git status', cmd: 'git status -sb' },
  { label: '系统信息', cmd: 'systeminfo | findstr /B /C:"OS"' },
  { label: '监听端口', cmd: 'netstat -ano | findstr LISTENING' },
  {
    label: '实时流测试',
    cmd: 'for /L %i in (1,1,3) do @(echo tick %i & ping -n 2 127.0.0.1 >nul)',
  },
];

export interface TerminalPageProps {
  config: SanitizedConfig | null;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}
