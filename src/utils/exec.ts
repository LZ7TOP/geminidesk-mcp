import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

export interface ExecCommandOptions {
  cwd?: string;
  shell?: string | boolean;
  env?: Record<string, string>;
  timeoutMs: number;
  maxOutputBytes: number;
}

export interface ExecCommandResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
  durationMs: number;
}

export interface StreamCommandOptions extends ExecCommandOptions {
  shellPath?: string;
  runId?: string;
  onChunk?: (stream: 'stdout' | 'stderr', text: string) => void;
}

export interface StreamCommandHandle {
  runId: string;
  cancel: (reason?: string) => boolean;
  promise: Promise<ExecCommandResult>;
}

function resolveShellInvocation(
  command: string,
  shellPath?: string,
): { file: string; args: string[] } {
  if (process.platform === 'win32') {
    const shellBin = shellPath?.trim() || process.env.ComSpec || 'cmd.exe';
    const lower = shellBin.toLowerCase();
    if (lower.includes('powershell') || lower.includes('pwsh')) {
      const utf8Cmd = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; ${command}`;
      return {
        file: shellBin,
        args: ['-NoProfile', '-NonInteractive', '-Command', utf8Cmd],
      };
    }
    return {
      file: shellBin,
      args: ['/d', '/s', '/c', command],
    };
  }

  const shellBin = shellPath?.trim() || process.env.SHELL || '/bin/zsh';
  return { file: shellBin, args: ['-lc', command] };
}

function quoteCmdArg(arg: string): string {
  if (!arg.length) return '""';
  if (!/[\s"&|<>^()%!]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}

function spawnCommandInternal(
  file: string,
  args: string[],
  options: ExecCommandOptions,
  streamOptions?: {
    runId?: string;
    onChunk?: (stream: 'stdout' | 'stderr', text: string) => void;
  },
): StreamCommandHandle {
  const runId = streamOptions?.runId ?? randomUUID();
  let childRef: ReturnType<typeof spawn> | null = null;
  let settled = false;

  const isWinBatch =
    process.platform === 'win32' && !options.shell && /\.(cmd|bat)$/i.test(file.trim());
  const spawnFile = isWinBatch ? process.env.ComSpec || 'cmd.exe' : file;
  const spawnArgs = isWinBatch
    ? ['/d', '/s', '/c', [quoteCmdArg(file), ...args.map(quoteCmdArg)].join(' ')]
    : args;

  const terminateChild = () => {
    if (!childRef || settled) return false;
    if (process.platform === 'win32' && childRef.pid) {
      const killer = spawn('taskkill', ['/pid', String(childRef.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      killer.on('error', () => {
        childRef?.kill();
      });
      return true;
    }
    childRef.kill('SIGTERM');
    setTimeout(() => {
      if (!settled && childRef) {
        childRef.kill('SIGKILL');
      }
    }, 1500).unref();
    return true;
  };

  const promise = new Promise<ExecCommandResult>((resolve, reject) => {
    const startedAt = Date.now();
    const child = spawn(spawnFile, spawnArgs, {
      cwd: options.cwd,
      shell: options.shell ?? false,
      env: options.env ? { ...process.env, ...options.env } : process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      ...(isWinBatch ? { windowsVerbatimArguments: true } : {}),
    });
    childRef = child;

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let totalBytes = 0;
    let truncated = false;
    let timedOut = false;

    const appendChunk = (streamName: 'stdout' | 'stderr', target: Buffer[], chunk: Buffer) => {
      if (totalBytes >= options.maxOutputBytes) {
        truncated = true;
        return;
      }
      const remaining = options.maxOutputBytes - totalBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      if (chunk.length > remaining) {
        truncated = true;
      }
      target.push(slice);
      totalBytes += slice.length;
      if (streamOptions?.onChunk && slice.length > 0) {
        streamOptions.onChunk(streamName, slice.toString('utf8'));
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => appendChunk('stdout', stdoutChunks, chunk));
    child.stderr?.on('data', (chunk: Buffer) => appendChunk('stderr', stderrChunks, chunk));

    const timer = setTimeout(() => {
      timedOut = true;
      terminateChild();
    }, options.timeoutMs);

    child.on('error', (err) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(err);
    });

    child.on('close', (exitCode, signal) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      resolve({
        exitCode,
        signal,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        timedOut,
        truncated,
        durationMs: Date.now() - startedAt,
      });
    });
  });

  return {
    runId,
    cancel: () => terminateChild(),
    promise,
  };
}

export function runProcess(
  file: string,
  args: string[],
  options: ExecCommandOptions,
): Promise<ExecCommandResult> {
  return spawnCommandInternal(file, args, options).promise;
}

export function startProcessStream(
  file: string,
  args: string[],
  options: StreamCommandOptions,
): StreamCommandHandle {
  return spawnCommandInternal(file, args, options, {
    runId: options.runId,
    onChunk: options.onChunk,
  });
}

export function runShellCommand(
  command: string,
  options: ExecCommandOptions & { shellPath?: string },
): Promise<ExecCommandResult> {
  const { file, args } = resolveShellInvocation(command, options.shellPath);
  return runProcess(file, args, options);
}

export function startShellCommandStream(
  command: string,
  options: StreamCommandOptions,
): StreamCommandHandle {
  const { file, args } = resolveShellInvocation(command, options.shellPath);
  return spawnCommandInternal(file, args, options, {
    runId: options.runId,
    onChunk: options.onChunk,
  });
}
