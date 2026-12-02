import os from 'node:os';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ConfigStore } from '../config.js';
import { runProcess } from '../utils/exec.js';
import { assertFeatureEnabled, formatErrorResult, formatJsonResult } from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

interface LaunchdServiceItem {
  pid: number | null;
  statusCode: number | null;
  label: string;
  running: boolean;
}

interface ProcessItem {
  pid: number;
  ppid: number;
  user: string;
  cpuPercent: number;
  memPercent: number;
  state: string;
  command: string;
}

interface PortListenerItem {
  command: string;
  pid: number;
  user: string;
  protocol: string;
  address: string;
  state: string;
}

function parseLaunchctlList(stdout: string): LaunchdServiceItem[] {
  const lines = stdout.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const items: LaunchdServiceItem[] = [];

  for (const line of lines) {
    if (line.startsWith('PID\t') || line.startsWith('PID ')) {
      continue;
    }
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const pidRaw = parts[0].trim();
    const statusRaw = parts[1].trim();
    const label = parts.slice(2).join('\t').trim();
    const pid = pidRaw === '-' ? null : Number(pidRaw);
    const statusCode = statusRaw === '-' ? null : Number(statusRaw);
    items.push({
      pid: Number.isFinite(pid) ? pid : null,
      statusCode: Number.isFinite(statusCode) ? statusCode : null,
      label,
      running: pid !== null && Number.isFinite(pid),
    });
  }

  return items;
}

function parsePsOutput(stdout: string): ProcessItem[] {
  const lines = stdout.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const items: ProcessItem[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const match = lines[i]
      .trim()
      .match(/^(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\S+)\s+(.+)$/);
    if (!match) continue;
    items.push({
      pid: Number(match[1]),
      ppid: Number(match[2]),
      user: match[3],
      cpuPercent: Number(match[4]),
      memPercent: Number(match[5]),
      state: match[6],
      command: match[7],
    });
  }

  return items;
}

function parseLsofPorts(stdout: string): PortListenerItem[] {
  const lines = stdout.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const items: PortListenerItem[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].trim().split(/\s+/);
    if (cols.length < 9) continue;
    const command = cols[0];
    const pid = Number(cols[1]);
    const user = cols[2];
    const protocol = cols[7] ?? '';
    const remainder = cols.slice(8).join(' ');
    const stateMatch = remainder.match(/\(([^)]+)\)\s*$/);
    const state = stateMatch ? stateMatch[1] : '';
    const address = stateMatch ? remainder.slice(0, stateMatch.index).trim() : remainder;

    items.push({
      command,
      pid: Number.isFinite(pid) ? pid : 0,
      user,
      protocol,
      address,
      state,
    });
  }

  return items;
}

const WIN_PS_UTF8_PREFIX =
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; ';

function extractWindowsServiceName(label: string): string {
  const trimmed = label.trim();
  const idx = trimmed.indexOf(' (');
  return (idx > 0 ? trimmed.slice(0, idx) : trimmed).trim();
}

async function querySystemServices(filter?: string, statusFilter = 'all', limit = 200) {
  if (process.platform === 'win32') {
    const psScript =
      WIN_PS_UTF8_PREFIX +
      'Get-Service | Select-Object Name,DisplayName,@{Name="Status";Expression={$_.Status.ToString()}} | ConvertTo-Json -Compress';
    const res = await runProcess(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeoutMs: 20_000, maxOutputBytes: 2 * 1024 * 1024 },
    );
    if (res.exitCode !== 0 && !res.stdout) {
      throw new Error(res.stderr || 'Failed to query Windows services via PowerShell');
    }
    const raw = JSON.parse(res.stdout.trim() || '[]');
    const arr = (Array.isArray(raw) ? raw : [raw]) as Array<{
      Name?: string;
      DisplayName?: string;
      Status?: string;
    }>;
    let items: LaunchdServiceItem[] = arr
      .filter((s) => Boolean(s.Name))
      .map((s) => ({
        pid: null,
        statusCode: null,
        label: s.DisplayName ? `${s.Name} (${s.DisplayName})` : s.Name!,
        running: s.Status === 'Running',
      }));
    if (statusFilter === 'running') items = items.filter((item) => item.running);
    else if (statusFilter === 'stopped') items = items.filter((item) => !item.running);
    if (filter) {
      const needle = filter.toLowerCase();
      items = items.filter((item) => item.label.toLowerCase().includes(needle));
    }
    return {
      platform: 'win32',
      source: 'PowerShell Get-Service',
      totalMatched: items.length,
      truncated: items.length > limit,
      services: items.slice(0, limit),
    };
  }

  if (process.platform === 'darwin') {
    const res = await runProcess('launchctl', ['list'], {
      timeoutMs: 15_000,
      maxOutputBytes: 1024 * 1024,
    });
    if (res.exitCode !== 0 && !res.stdout) {
      throw new Error(res.stderr || 'Failed to run launchctl list');
    }

    let items = parseLaunchctlList(res.stdout);
    if (statusFilter === 'running') {
      items = items.filter((item) => item.running);
    } else if (statusFilter === 'stopped') {
      items = items.filter((item) => !item.running);
    }
    if (filter) {
      const needle = filter.toLowerCase();
      items = items.filter((item) => item.label.toLowerCase().includes(needle));
    }

    return {
      platform: 'darwin',
      source: 'launchctl list',
      totalMatched: items.length,
      truncated: items.length > limit,
      services: items.slice(0, limit),
    };
  }

  const res = await runProcess(
    'systemctl',
    ['list-units', '--type=service', '--all', '--no-pager', '--plain'],
    { timeoutMs: 15_000, maxOutputBytes: 1024 * 1024 },
  );
  const lines = res.stdout.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const filtered = filter
    ? lines.filter((l) => l.toLowerCase().includes(filter.toLowerCase()))
    : lines;

  return {
    platform: process.platform,
    source: 'systemctl list-units',
    totalMatched: filtered.length,
    truncated: filtered.length > limit,
    rawLines: filtered.slice(0, limit),
  };
}

async function queryProcesses(filter?: string, sortBy: 'cpu' | 'mem' | 'pid' = 'cpu', limit = 100) {
  if (process.platform === 'win32') {
    const psScript =
      WIN_PS_UTF8_PREFIX +
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,WorkingSetSize,CommandLine | ConvertTo-Json -Compress';
    const res = await runProcess(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeoutMs: 20_000, maxOutputBytes: 4 * 1024 * 1024 },
    );
    if (res.exitCode !== 0 && !res.stdout) {
      throw new Error(res.stderr || 'Failed to query Windows processes');
    }
    const raw = JSON.parse(res.stdout.trim() || '[]');
    const arr = (Array.isArray(raw) ? raw : [raw]) as Array<{
      ProcessId?: number;
      ParentProcessId?: number;
      Name?: string;
      WorkingSetSize?: number;
      CommandLine?: string;
    }>;
    const totalMem = Math.max(1, os.totalmem());
    let items: ProcessItem[] = arr.map((p) => ({
      pid: Number(p.ProcessId ?? 0),
      ppid: Number(p.ParentProcessId ?? 0),
      user: '-',
      cpuPercent: 0,
      memPercent: Number(((Number(p.WorkingSetSize ?? 0) / totalMem) * 100).toFixed(2)),
      state: 'R',
      command: p.CommandLine || p.Name || '',
    }));
    if (filter) {
      const needle = filter.toLowerCase();
      items = items.filter(
        (item) => item.command.toLowerCase().includes(needle) || String(item.pid) === needle,
      );
    }
    items.sort((a, b) => {
      if (sortBy === 'pid') return a.pid - b.pid;
      return b.memPercent - a.memPercent;
    });
    return {
      totalMatched: items.length,
      truncated: items.length > limit,
      processes: items.slice(0, limit),
    };
  }

  const res = await runProcess('ps', ['-axo', 'pid,ppid,user,%cpu,%mem,stat,command'], {
    timeoutMs: 15_000,
    maxOutputBytes: 2 * 1024 * 1024,
  });
  if (res.exitCode !== 0 && !res.stdout) {
    throw new Error(res.stderr || 'Failed to execute ps');
  }

  let items = parsePsOutput(res.stdout);
  if (filter) {
    const needle = filter.toLowerCase();
    items = items.filter(
      (item) =>
        item.command.toLowerCase().includes(needle) ||
        item.user.toLowerCase().includes(needle) ||
        String(item.pid) === needle,
    );
  }

  items.sort((a, b) => {
    if (sortBy === 'mem') return b.memPercent - a.memPercent;
    if (sortBy === 'pid') return a.pid - b.pid;
    return b.cpuPercent - a.cpuPercent;
  });

  return {
    totalMatched: items.length,
    truncated: items.length > limit,
    processes: items.slice(0, limit),
  };
}

async function queryPorts(listeningOnly = true, filter?: string, limit = 200) {
  if (process.platform === 'win32') {
    const [netRes, taskRes] = await Promise.all([
      runProcess('netstat', ['-ano'], { timeoutMs: 15_000, maxOutputBytes: 2 * 1024 * 1024 }),
      runProcess('tasklist', ['/FO', 'CSV', '/NH'], {
        timeoutMs: 15_000,
        maxOutputBytes: 2 * 1024 * 1024,
      }).catch(() => null),
    ]);
    if (netRes.exitCode !== 0 && !netRes.stdout) {
      throw new Error(netRes.stderr || 'Failed to execute netstat -ano');
    }
    const pidMap = new Map<number, string>();
    if (taskRes && taskRes.exitCode === 0) {
      for (const line of taskRes.stdout.split(/\r?\n/)) {
        const m = line.match(/^"([^"]+)","(\d+)"/);
        if (m) pidMap.set(Number(m[2]), m[1]);
      }
    }
    let items: PortListenerItem[] = [];
    for (const line of netRes.stdout.split(/\r?\n/)) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 4) continue;
      const proto = cols[0].toUpperCase();
      if (proto !== 'TCP' && proto !== 'UDP') continue;
      const address = cols[1];
      const state = proto === 'TCP' ? (cols[3] ?? '') : '';
      const pid = Number(proto === 'TCP' ? cols[4] : cols[3]);
      if (listeningOnly && proto === 'TCP' && state !== 'LISTENING' && state !== '侦听') continue;
      if (listeningOnly && proto === 'UDP') continue;
      items.push({
        command: pidMap.get(pid) ?? 'unknown',
        pid: Number.isFinite(pid) ? pid : 0,
        user: '-',
        protocol: proto,
        address,
        state: state || 'LISTEN',
      });
    }
    if (filter) {
      const needle = filter.toLowerCase();
      items = items.filter(
        (item) =>
          item.command.toLowerCase().includes(needle) ||
          item.address.toLowerCase().includes(needle) ||
          String(item.pid) === needle,
      );
    }
    return {
      totalMatched: items.length,
      truncated: items.length > limit,
      ports: items.slice(0, limit),
    };
  }

  const args = listeningOnly ? ['-i', '-P', '-n', '-sTCP:LISTEN'] : ['-i', '-P', '-n'];
  const res = await runProcess('lsof', args, {
    timeoutMs: 15_000,
    maxOutputBytes: 1024 * 1024,
  });

  if (res.exitCode !== 0 && !res.stdout) {
    if (res.exitCode === 1 && !res.stderr.trim()) {
      return { totalMatched: 0, truncated: false, ports: [] };
    }
    throw new Error(res.stderr || 'Failed to execute lsof');
  }

  let items = parseLsofPorts(res.stdout);
  if (filter) {
    const needle = filter.toLowerCase();
    items = items.filter(
      (item) =>
        item.command.toLowerCase().includes(needle) ||
        item.address.toLowerCase().includes(needle) ||
        item.user.toLowerCase().includes(needle) ||
        String(item.pid) === needle,
    );
  }

  return {
    totalMatched: items.length,
    truncated: items.length > limit,
    ports: items.slice(0, limit),
  };
}

async function queryDevServices() {
  const brewResult =
    process.platform === 'win32'
      ? { installed: false, reason: 'Homebrew is not applicable on Windows.' }
      : await runProcess('brew', ['services', 'list', '--json'], {
          timeoutMs: 15_000,
          maxOutputBytes: 512 * 1024,
        })
          .then((res) => {
            if (res.exitCode === 0 && res.stdout.trim()) {
              return { installed: true, services: JSON.parse(res.stdout) as unknown };
            }
            return { installed: true, services: [], error: res.stderr.trim() || undefined };
          })
          .catch((err) => ({
            installed: false,
            reason: err instanceof Error ? err.message : String(err),
          }));

  const dockerResult = await runProcess('docker', ['ps', '-a', '--format', '{{json .}}'], {
    timeoutMs: 15_000,
    maxOutputBytes: 512 * 1024,
  })
    .then((res) => {
      if (res.exitCode === 0) {
        const containers = res.stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => JSON.parse(line) as unknown);
        return { installed: true, daemonRunning: true, containers };
      }
      return {
        installed: true,
        daemonRunning: false,
        containers: [],
        error: res.stderr.trim() || undefined,
      };
    })
    .catch((err) => ({
      installed: false,
      reason: err instanceof Error ? err.message : String(err),
    }));

  return {
    homebrew: brewResult,
    docker: dockerResult,
  };
}

export function registerServiceTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  registry.register(
    server,
    {
      name: 'services_list_system',
      title: 'List System Services (launchctl / systemd)',
      description:
        '读取和查看本机全部系统及用户级守护服务列表（macOS 下使用 launchctl list，Linux 下使用 systemctl）。',
      category: 'services',
      auditCategory: 'read',
      inputSchema: {
        filter: z.string().optional().describe('按服务名称关键字过滤'),
        status: z
          .enum(['all', 'running', 'stopped'])
          .optional()
          .default('all')
          .describe('按运行状态过滤'),
        limit: z.number().int().min(1).max(1000).optional().default(200).describe('最大返回条目数'),
      },
    },
    async ({ filter, status, limit }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        const result = await querySystemServices(filter, status, limit);
        return formatJsonResult(result);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'services_inspect_launchd',
      title: 'Inspect macOS launchd Service Detail',
      description: '查看指定 macOS launchd 服务的详细配置与运行状态（launchctl print）。',
      category: 'services',
      auditCategory: 'read',
      inputSchema: {
        label: z.string().min(1).describe('服务 Label（如 com.apple.Finder 或自定义服务名）'),
        domain: z
          .enum(['auto', 'gui', 'system'])
          .optional()
          .default('auto')
          .describe('服务域：gui（当前用户）、system（系统级）或 auto 自动探测'),
      },
    },
    async ({ label, domain }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        if (process.platform === 'win32') {
          const svcName = extractWindowsServiceName(label);
          if (!svcName || !/^[a-zA-Z0-9._\-$ ]+$/.test(svcName)) {
            throw new Error(`Invalid Windows service name "${label}".`);
          }
          const safeName = svcName.replace(/'/g, "''");
          const psScript =
            WIN_PS_UTF8_PREFIX +
            `Get-CimInstance Win32_Service -Filter "Name='${safeName}'" | Select-Object Name,DisplayName,State,StartMode,ProcessId,PathName,Description | ConvertTo-Json -Compress`;
          const res = await runProcess(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', psScript],
            { timeoutMs: 15_000, maxOutputBytes: 256 * 1024 },
          );
          if (res.exitCode !== 0 || !res.stdout.trim()) {
            throw new Error(res.stderr.trim() || `Unable to inspect Windows service "${svcName}"`);
          }
          return formatJsonResult({
            target: svcName,
            detail: JSON.parse(res.stdout.trim()),
          });
        }
        if (process.platform !== 'darwin') {
          throw new Error('services_inspect_launchd is only supported on macOS and Windows.');
        }

        const uid = typeof process.getuid === 'function' ? process.getuid() : 501;
        const targets =
          domain === 'auto'
            ? [`gui/${uid}/${label}`, `system/${label}`]
            : domain === 'gui'
              ? [`gui/${uid}/${label}`]
              : [`system/${label}`];

        let lastError = '';
        for (const target of targets) {
          const res = await runProcess('launchctl', ['print', target], {
            timeoutMs: 15_000,
            maxOutputBytes: 512 * 1024,
          });
          if (res.exitCode === 0) {
            return formatJsonResult({
              target,
              detail: res.stdout,
            });
          }
          lastError = res.stderr.trim() || `launchctl exited with ${res.exitCode}`;
        }

        throw new Error(`Unable to inspect service "${label}": ${lastError}`);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'services_list_processes',
      title: 'List Running Processes',
      description: '查看电脑当前正在运行的全部进程，支持按关键字过滤及按 CPU/内存/PID 排序。',
      category: 'services',
      auditCategory: 'read',
      inputSchema: {
        filter: z.string().optional().describe('按命令路径、用户名或 PID 过滤'),
        sortBy: z.enum(['cpu', 'mem', 'pid']).optional().default('cpu').describe('排序字段'),
        limit: z.number().int().min(1).max(1000).optional().default(100).describe('最大返回进程数'),
      },
    },
    async ({ filter, sortBy, limit }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        const result = await queryProcesses(filter, sortBy, limit);
        return formatJsonResult(result);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'services_list_ports',
      title: 'List Listening Ports & Network Connections',
      description: '查看电脑当前开放监听的网络端口与占用进程（基于 lsof）。',
      category: 'services',
      auditCategory: 'read',
      inputSchema: {
        listeningOnly: z
          .boolean()
          .optional()
          .default(true)
          .describe('是否仅显示 LISTEN 状态的监听端口'),
        filter: z.string().optional().describe('按端口号、进程名、用户名或 PID 过滤'),
        limit: z.number().int().min(1).max(1000).optional().default(200).describe('最大返回条目数'),
      },
    },
    async ({ listeningOnly, filter, limit }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        const result = await queryPorts(listeningOnly, filter, limit);
        return formatJsonResult(result);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'services_list_dev',
      title: 'List Local Dev Services (Homebrew & Docker)',
      description: '查看本机 Homebrew Services 与 Docker 容器服务的运行状态。',
      category: 'services',
      auditCategory: 'read',
      inputSchema: {},
    },
    async () => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        const result = await queryDevServices();
        return formatJsonResult(result);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'services_overview',
      title: 'System Services Full Overview',
      description:
        '一键总览本机全部服务：系统守护服务、监听端口、高占用进程以及 Homebrew/Docker 开发服务。',
      category: 'services',
      auditCategory: 'read',
      inputSchema: {
        filter: z.string().optional().describe('可选全局过滤关键字'),
      },
    },
    async ({ filter }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        const [systemServices, ports, topProcesses, devServices] = await Promise.all([
          querySystemServices(filter, 'running', 100),
          queryPorts(true, filter, 100),
          queryProcesses(filter, 'cpu', 30),
          queryDevServices(),
        ]);

        return formatJsonResult({
          systemServices,
          listeningPorts: ports,
          topProcesses,
          devServices,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'services_signal_process',
      title: 'Send Signal to Process (Stop/Kill)',
      description:
        '向指定 PID 进程发送信号（SIGTERM 优雅停止、SIGKILL 强制结束、SIGHUP 重载），需开启 services.manage。',
      category: 'services',
      auditCategory: 'control',
      inputSchema: {
        pid: z.number().int().min(2).describe('目标进程 PID（禁止对 PID<=1 发送）'),
        signal: z
          .enum(['SIGTERM', 'SIGKILL', 'SIGHUP', 'SIGINT'])
          .optional()
          .default('SIGTERM')
          .describe('发送的系统信号'),
      },
    },
    async ({ pid, signal }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        assertFeatureEnabled(config.services.manage, 'services.manage');
        if (pid === process.pid) {
          throw new Error('Refusing to signal the MCP server process itself.');
        }

        if (process.platform === 'win32') {
          const killArgs =
            signal === 'SIGKILL' ? ['/PID', String(pid), '/F'] : ['/PID', String(pid)];
          const res = await runProcess('taskkill', killArgs, {
            timeoutMs: 10_000,
            maxOutputBytes: 64 * 1024,
          });
          if (res.exitCode !== 0) {
            throw new Error(
              res.stderr.trim() || res.stdout.trim() || `taskkill failed (${res.exitCode})`,
            );
          }
        } else {
          process.kill(pid, signal);
        }
        return formatJsonResult({
          success: true,
          pid,
          signal,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'services_control_dev',
      title: 'Control Homebrew / Docker Service',
      description: '启动、停止或重启 Homebrew Services 或 Docker 容器，需开启 services.manage。',
      category: 'services',
      auditCategory: 'control',
      inputSchema: {
        provider: z.enum(['homebrew', 'docker']).describe('服务提供方：homebrew 或 docker'),
        target: z.string().min(1).describe('Homebrew 服务名或 Docker 容器名/ID'),
        action: z.enum(['start', 'stop', 'restart']).describe('执行动作'),
      },
    },
    async ({ provider, target, action }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        assertFeatureEnabled(config.services.manage, 'services.manage');

        if (!/^[a-zA-Z0-9._:/-]+$/.test(target)) {
          throw new Error(`Invalid service target name "${target}".`);
        }

        const cmd = provider === 'homebrew' ? 'brew' : 'docker';
        const args = provider === 'homebrew' ? ['services', action, target] : [action, target];

        const res = await runProcess(cmd, args, {
          timeoutMs: 30_000,
          maxOutputBytes: 256 * 1024,
        });

        if (res.exitCode !== 0) {
          throw new Error(
            res.stderr.trim() || res.stdout.trim() || `${cmd} exited with ${res.exitCode}`,
          );
        }

        return formatJsonResult({
          success: true,
          provider,
          target,
          action,
          stdout: res.stdout.trim(),
          stderr: res.stderr.trim(),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'services_control_launchd',
      title: 'Control macOS launchd Service',
      description:
        '控制 macOS launchd 服务（kickstart 重启拉起、enable、disable），需开启 services.manage。',
      category: 'services',
      auditCategory: 'control',
      inputSchema: {
        label: z.string().min(1).describe('launchd 服务 Label'),
        action: z.enum(['kickstart', 'enable', 'disable']).describe('操作类型'),
        domain: z
          .enum(['gui', 'system'])
          .optional()
          .default('gui')
          .describe('作用域 gui 或 system'),
      },
    },
    async ({ label, action, domain }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        assertFeatureEnabled(config.services.manage, 'services.manage');
        if (process.platform === 'win32') {
          const svcName = extractWindowsServiceName(label);
          if (!svcName || !/^[a-zA-Z0-9._\-$ ]+$/.test(svcName)) {
            throw new Error(`Invalid Windows service name "${label}".`);
          }
          const safeName = svcName.replace(/'/g, "''");
          const psCmd =
            action === 'kickstart'
              ? `Restart-Service -Name '${safeName}' -Force -ErrorAction Stop`
              : action === 'enable'
                ? `Start-Service -Name '${safeName}' -ErrorAction Stop`
                : `Stop-Service -Name '${safeName}' -Force -ErrorAction Stop`;
          const res = await runProcess(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', WIN_PS_UTF8_PREFIX + psCmd],
            { timeoutMs: 25_000, maxOutputBytes: 256 * 1024 },
          );
          if (res.exitCode !== 0) {
            const errMsg =
              res.stderr.trim() || res.stdout.trim() || `PowerShell exited with ${res.exitCode}`;
            if (/access.*denied|拒绝访问|privilege|permission/i.test(errMsg)) {
              throw new Error(
                `权限不足（需要以管理员身份运行服务才能控制系统服务 "${svcName}"）：${errMsg}`,
              );
            }
            throw new Error(errMsg);
          }
          return formatJsonResult({
            success: true,
            target: svcName,
            action,
            stdout: res.stdout.trim(),
          });
        }
        if (process.platform !== 'darwin') {
          throw new Error('services_control_launchd is only supported on macOS and Windows.');
        }
        if (!/^[a-zA-Z0-9._-]+$/.test(label)) {
          throw new Error(`Invalid launchd label "${label}".`);
        }

        const uid = typeof process.getuid === 'function' ? process.getuid() : 501;
        const target = domain === 'gui' ? `gui/${uid}/${label}` : `system/${label}`;
        const args = action === 'kickstart' ? ['kickstart', '-k', target] : [action, target];

        const res = await runProcess('launchctl', args, {
          timeoutMs: 20_000,
          maxOutputBytes: 256 * 1024,
        });
        if (res.exitCode !== 0) {
          throw new Error(res.stderr.trim() || `launchctl exited with ${res.exitCode}`);
        }

        return formatJsonResult({
          success: true,
          target,
          action,
          stdout: res.stdout.trim(),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
