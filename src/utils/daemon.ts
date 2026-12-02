import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProcess } from './exec.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DAEMON_LABEL = 'com.local-system-mcp.server';

export function getDaemonPaths() {
  const home = os.homedir();
  const baseDir = path.join(home, '.local-system-mcp');
  const logsDir = path.join(baseDir, 'logs');
  return {
    label: DAEMON_LABEL,
    plistPath: path.join(home, 'Library', 'LaunchAgents', `${DAEMON_LABEL}.plist`),
    configPath: path.join(baseDir, 'mcp-config.json'),
    stdoutLog: path.join(logsDir, 'daemon.stdout.log'),
    stderrLog: path.join(logsDir, 'daemon.stderr.log'),
    entryScript: path.resolve(__dirname, '..', 'index.js'),
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildLaunchAgentPlist(options: {
  nodeBin: string;
  entryScript: string;
  configPath: string;
  port: number;
  host: string;
  stdoutLog: string;
  stderrLog: string;
}): string {
  const args = [
    options.nodeBin,
    options.entryScript,
    '--transport',
    'http',
    '--config',
    options.configPath,
    '--host',
    options.host,
    '--port',
    String(options.port),
  ];

  const argTags = args.map((arg) => `    <string>${escapeXml(arg)}</string>`).join('\n');
  const mergedPath = Array.from(
    new Set([
      path.dirname(options.nodeBin),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/usr/local/mysql/bin',
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin',
    ]),
  ).join(':');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${escapeXml(DAEMON_LABEL)}</string>
  <key>ProgramArguments</key>
  <array>
${argTags}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>2</integer>
  <key>WorkingDirectory</key>
  <string>${escapeXml(path.resolve(__dirname, '..', '..'))}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${escapeXml(mergedPath)}</string>
    <key>HOME</key>
    <string>${escapeXml(os.homedir())}</string>
  </dict>
  <key>StandardOutPath</key>
  <string>${escapeXml(options.stdoutLog)}</string>
  <key>StandardErrorPath</key>
  <string>${escapeXml(options.stderrLog)}</string>
</dict>
</plist>
`;
}

export interface DaemonStatus {
  supported: boolean;
  label: string;
  installed: boolean;
  running: boolean;
  pid: number | null;
  plistPath: string;
  configPath: string;
  stdoutLog: string;
  stderrLog: string;
  detail?: string;
}

export async function getDaemonStatus(): Promise<DaemonStatus> {
  const paths = getDaemonPaths();
  if (process.platform !== 'darwin') {
    return {
      supported: false,
      label: paths.label,
      installed: false,
      running: false,
      pid: null,
      plistPath: paths.plistPath,
      configPath: paths.configPath,
      stdoutLog: paths.stdoutLog,
      stderrLog: paths.stderrLog,
      detail:
        process.platform === 'win32'
          ? 'macOS launchd 守护仅适用于 macOS；Windows 下可直接运行 npm run start:ui，或使用任务计划程序 (Task Scheduler) / PM2 配置开机自启。'
          : 'launchd daemon management is only supported on macOS (use systemd on Linux).',
    };
  }

  const installed = await fs
    .access(paths.plistPath)
    .then(() => true)
    .catch(() => false);

  const uid = typeof process.getuid === 'function' ? process.getuid() : 501;
  const target = `gui/${uid}/${paths.label}`;
  const res = await runProcess('launchctl', ['print', target], {
    timeoutMs: 5000,
    maxOutputBytes: 64 * 1024,
  }).catch(() => null);

  let running = false;
  let pid: number | null = null;
  if (res && res.exitCode === 0) {
    const pidMatch = res.stdout.match(/\bpid\s*=\s*(\d+)/);
    if (pidMatch) {
      pid = Number(pidMatch[1]);
      running = Number.isFinite(pid) && pid > 0;
    } else if (res.stdout.includes('state = running')) {
      running = true;
    }
  }

  return {
    supported: true,
    label: paths.label,
    installed,
    running,
    pid,
    plistPath: paths.plistPath,
    configPath: paths.configPath,
    stdoutLog: paths.stdoutLog,
    stderrLog: paths.stderrLog,
  };
}

async function waitForDaemonRunning(maxWaitMs = 3000): Promise<DaemonStatus> {
  const deadline = Date.now() + maxWaitMs;
  let status = await getDaemonStatus();
  while (!status.running && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 300));
    status = await getDaemonStatus();
  }
  return status;
}

export async function installDaemon(options: {
  port: number;
  host: string;
  saveConfigFn: (targetPath: string) => string;
}): Promise<DaemonStatus> {
  if (process.platform !== 'darwin') {
    throw new Error('launchd daemon installation is only supported on macOS.');
  }

  const paths = getDaemonPaths();
  await fs.mkdir(path.dirname(paths.plistPath), { recursive: true });
  await fs.mkdir(path.dirname(paths.stdoutLog), { recursive: true });
  options.saveConfigFn(paths.configPath);

  const plist = buildLaunchAgentPlist({
    nodeBin: process.execPath,
    entryScript: paths.entryScript,
    configPath: paths.configPath,
    port: options.port,
    host: options.host,
    stdoutLog: paths.stdoutLog,
    stderrLog: paths.stderrLog,
  });

  await fs.writeFile(paths.plistPath, plist, 'utf8');

  const uid = typeof process.getuid === 'function' ? process.getuid() : 501;
  const domain = `gui/${uid}`;
  const serviceTarget = `${domain}/${paths.label}`;

  // Bootout previous if loaded, then wait briefly before bootstrapping
  await runProcess('launchctl', ['bootout', serviceTarget], {
    timeoutMs: 5000,
    maxOutputBytes: 16 * 1024,
  }).catch(() => {});

  await runProcess('launchctl', ['enable', serviceTarget], {
    timeoutMs: 3000,
    maxOutputBytes: 8 * 1024,
  }).catch(() => {});

  // macOS launchd tears down services asynchronously after bootout; retry on transient error 5
  let lastErr = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, 450));
    }
    const bootRes = await runProcess('launchctl', ['bootstrap', domain, paths.plistPath], {
      timeoutMs: 8000,
      maxOutputBytes: 32 * 1024,
    });
    if (bootRes.exitCode === 0) {
      lastErr = '';
      break;
    }
    lastErr = bootRes.stderr.trim() || `launchctl bootstrap failed (${bootRes.exitCode})`;
  }

  if (lastErr) {
    throw new Error(lastErr);
  }

  const afterBootstrap = await waitForDaemonRunning(1200);
  if (!afterBootstrap.running) {
    await runProcess('launchctl', ['kickstart', '-k', serviceTarget], {
      timeoutMs: 5000,
      maxOutputBytes: 16 * 1024,
    }).catch(() => {});
    return waitForDaemonRunning(2500);
  }

  return afterBootstrap;
}

export async function uninstallDaemon(): Promise<DaemonStatus> {
  if (process.platform !== 'darwin') {
    throw new Error('launchd daemon uninstall is only supported on macOS.');
  }

  const paths = getDaemonPaths();
  const uid = typeof process.getuid === 'function' ? process.getuid() : 501;
  const serviceTarget = `gui/${uid}/${paths.label}`;

  await runProcess('launchctl', ['bootout', serviceTarget], {
    timeoutMs: 5000,
    maxOutputBytes: 16 * 1024,
  }).catch(() => {});

  await fs.rm(paths.plistPath, { force: true });
  return getDaemonStatus();
}

export async function restartDaemon(): Promise<DaemonStatus> {
  if (process.platform !== 'darwin') {
    throw new Error('launchd daemon restart is only supported on macOS.');
  }

  const paths = getDaemonPaths();
  const uid = typeof process.getuid === 'function' ? process.getuid() : 501;
  const serviceTarget = `gui/${uid}/${paths.label}`;

  const res = await runProcess('launchctl', ['kickstart', '-k', serviceTarget], {
    timeoutMs: 8000,
    maxOutputBytes: 32 * 1024,
  });
  if (res.exitCode !== 0) {
    throw new Error(res.stderr.trim() || `launchctl kickstart failed (${res.exitCode})`);
  }
  return waitForDaemonRunning(2500);
}

export async function readDaemonLogs(lines = 120): Promise<{
  stdout: string;
  stderr: string;
}> {
  const paths = getDaemonPaths();
  const readTail = async (filePath: string) => {
    try {
      const content = await fs.readFile(filePath, 'utf8');
      return content.split(/\r?\n/).slice(-lines).join('\n');
    } catch {
      return '';
    }
  };
  const [stdout, stderr] = await Promise.all([
    readTail(paths.stdoutLog),
    readTail(paths.stderrLog),
  ]);
  return { stdout, stderr };
}

/**
 * Helper used when launching a detached daemon restart or CLI action.
 */
export function spawnDetachedCommand(cmd: string, args: string[]): void {
  const child = spawn(cmd, args, {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
}
