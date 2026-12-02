import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveExecutable, type ConfigStore } from '../config.js';
import { runProcess, startProcessStream, type StreamCommandHandle } from '../utils/exec.js';
import { runtimeLogger } from '../utils/logger.js';
import {
  assertFeatureEnabled,
  formatErrorResult,
  formatJsonResult,
  resolveAuthorizedPath,
} from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

export type AntigravityTaskStatus = 'running' | 'completed' | 'failed' | 'cancelled' | 'timeout';

export interface AntigravityTaskRecord {
  id: string;
  prompt: string;
  workspace: string;
  addDirs: string[];
  continueLatest: boolean;
  conversationId?: string;
  autoApprove: boolean;
  sandbox: boolean;
  status: AntigravityTaskStatus;
  startedAt: string;
  finishedAt?: string;
  durationMs: number;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  error?: string;
}

const MAX_TASK_HISTORY = 50;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;

const taskHistory: AntigravityTaskRecord[] = [];
const activeHandles = new Map<string, StreamCommandHandle>();

export function resolveAgyExecutable(configuredPath?: string): string {
  const custom = configuredPath?.trim();
  if (custom && custom !== 'agy') {
    return custom;
  }
  const home = os.homedir();
  const fallbacks =
    process.platform === 'win32'
      ? [
          path.join(home, '.local', 'bin', 'agy.exe'),
          path.join(home, '.local', 'bin', 'agy.cmd'),
          process.env.LOCALAPPDATA
            ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Antigravity', 'agy.exe')
            : '',
        ].filter(Boolean)
      : [path.join(home, '.local', 'bin', 'agy'), '/opt/homebrew/bin/agy', '/usr/local/bin/agy'];

  return resolveExecutable('agy', fallbacks);
}

function recordTask(task: AntigravityTaskRecord): void {
  taskHistory.unshift(task);
  if (taskHistory.length > MAX_TASK_HISTORY) {
    taskHistory.length = MAX_TASK_HISTORY;
  }
}

function summarizeTask(task: AntigravityTaskRecord) {
  return {
    id: task.id,
    status: task.status,
    workspace: task.workspace,
    promptPreview: task.prompt.length > 140 ? `${task.prompt.slice(0, 140)}...` : task.prompt,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt ?? null,
    durationMs:
      task.status === 'running' ? Date.now() - Date.parse(task.startedAt) : task.durationMs,
    exitCode: task.exitCode,
    outputLength: task.stdout.length,
    error: task.error ?? null,
  };
}

export function registerAntigravityTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  registry.register(
    server,
    {
      name: 'antigravity_status',
      title: 'Check Antigravity CLI Status',
      description:
        '检查本机 Antigravity CLI (agy) 的安装路径、版本、配置状态及当前正在执行的任务概览。',
      category: 'antigravity',
      auditCategory: 'read',
      inputSchema: {},
    },
    async () => {
      try {
        const config = configStore.get();
        const binPath = resolveAgyExecutable(config.antigravity.binaryPath);
        let installed = false;
        let version: string | null = null;
        let probeError: string | null = null;

        try {
          const res = await runProcess(binPath, ['--version'], {
            timeoutMs: 5000,
            maxOutputBytes: 4096,
          });
          if (res.exitCode === 0) {
            installed = true;
            version = (res.stdout || res.stderr).trim().split(/\r?\n/)[0] || 'unknown';
          } else {
            probeError = (res.stderr || res.stdout).trim() || `exit=${res.exitCode}`;
          }
        } catch (err) {
          probeError = err instanceof Error ? err.message : String(err);
        }

        let appInstalled = false;
        if (process.platform === 'darwin') {
          appInstalled = await fs
            .access('/Applications/Antigravity.app')
            .then(() => true)
            .catch(() => false);
        }

        const runningTasks = taskHistory.filter((t) => t.status === 'running').length;

        return formatJsonResult({
          enabled: config.antigravity.enabled,
          installed,
          binaryPath: installed ? binPath : null,
          configuredBinaryPath: config.antigravity.binaryPath,
          version,
          appInstalled,
          defaultWorkspace: config.antigravity.defaultWorkspace,
          defaultTimeoutSec: config.antigravity.defaultTimeoutSec,
          autoApprovePermissions: config.antigravity.autoApprovePermissions,
          sandbox: config.antigravity.sandbox,
          runningTasks,
          totalRecordedTasks: taskHistory.length,
          probeError,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_run_task',
      title: 'Dispatch Code Task to Antigravity',
      description:
        '指挥本机 Antigravity 内的 AI 模型执行编码、重构、调试或命令任务（基于 agy --print 非交互模式，支持同步等待或后台异步执行）。',
      category: 'antigravity',
      auditCategory: 'exec',
      inputSchema: {
        prompt: z.string().min(1).describe('发送给 Antigravity 模型的完整任务指令'),
        workspace: z
          .string()
          .optional()
          .describe('目标项目工作目录（留空使用 antigravity.defaultWorkspace）'),
        addDirs: z
          .array(z.string())
          .optional()
          .describe('附加工作区目录列表（对应 agy --add-dir）'),
        continueLatest: z
          .boolean()
          .optional()
          .default(false)
          .describe('是否延续 Antigravity 最近一次会话（--continue）'),
        conversationId: z
          .string()
          .optional()
          .describe('可选指定要恢复的 Antigravity 会话 ID（--conversation）'),
        autoApprove: z
          .boolean()
          .optional()
          .describe('是否自动批准工具权限（--dangerously-skip-permissions），留空按服务端配置'),
        sandbox: z.boolean().optional().describe('是否在终端受限沙箱模式运行（--sandbox）'),
        timeoutSec: z
          .number()
          .int()
          .min(15)
          .max(1800)
          .optional()
          .describe('任务超时时间（秒，默认读取服务端配置 300 秒）'),
        async: z
          .boolean()
          .optional()
          .default(false)
          .describe('为 true 时立即返回 taskId 在后台执行，适合耗时较长的重构任务'),
      },
    },
    async ({
      prompt,
      workspace,
      addDirs,
      continueLatest,
      conversationId,
      autoApprove,
      sandbox,
      timeoutSec,
      async: runAsync,
    }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');

        const targetWorkspace = await resolveAuthorizedPath(
          workspace || config.antigravity.defaultWorkspace || config.terminal.defaultCwd,
          config,
        );
        const resolvedAddDirs = addDirs?.length
          ? await Promise.all(addDirs.map((d) => resolveAuthorizedPath(d, config)))
          : [];

        const binPath = resolveAgyExecutable(config.antigravity.binaryPath);
        const effectiveAutoApprove = autoApprove ?? config.antigravity.autoApprovePermissions;
        const effectiveSandbox = sandbox ?? config.antigravity.sandbox;
        const effectiveTimeoutSec = Math.min(
          Math.max(timeoutSec ?? config.antigravity.defaultTimeoutSec, 15),
          1800,
        );

        const cliArgs: string[] = ['--print', '--print-timeout', `${effectiveTimeoutSec}s`];
        if (effectiveAutoApprove) {
          cliArgs.push('--dangerously-skip-permissions');
        }
        if (effectiveSandbox) {
          cliArgs.push('--sandbox');
        }
        if (conversationId?.trim()) {
          cliArgs.push('--conversation', conversationId.trim());
        } else if (continueLatest) {
          cliArgs.push('--continue');
        }
        for (const dir of resolvedAddDirs) {
          cliArgs.push('--add-dir', dir);
        }
        cliArgs.push(prompt);

        const taskId = `agy_${randomUUID().slice(0, 12)}`;
        const startedAt = new Date().toISOString();
        const task: AntigravityTaskRecord = {
          id: taskId,
          prompt,
          workspace: targetWorkspace,
          addDirs: resolvedAddDirs,
          continueLatest: Boolean(continueLatest),
          conversationId: conversationId?.trim() || undefined,
          autoApprove: effectiveAutoApprove,
          sandbox: effectiveSandbox,
          status: 'running',
          startedAt,
          durationMs: 0,
          exitCode: null,
          stdout: '',
          stderr: '',
        };
        recordTask(task);

        runtimeLogger.info(
          'antigravity',
          `[${taskId}] 派发任务 (cwd=${targetWorkspace}, async=${Boolean(runAsync)}): ${prompt.slice(0, 120)}`,
        );

        const handle = startProcessStream(binPath, cliArgs, {
          cwd: targetWorkspace,
          timeoutMs: (effectiveTimeoutSec + 10) * 1000,
          maxOutputBytes: MAX_OUTPUT_BYTES,
          runId: taskId,
          onChunk: (stream, text) => {
            if (stream === 'stdout') {
              task.stdout += text;
            } else {
              task.stderr += text;
            }
          },
        });
        activeHandles.set(taskId, handle);

        const finalizePromise = handle.promise
          .then((res) => {
            task.exitCode = res.exitCode;
            task.durationMs = res.durationMs;
            task.finishedAt = new Date().toISOString();
            if (!task.stdout && res.stdout) task.stdout = res.stdout;
            if (!task.stderr && res.stderr) task.stderr = res.stderr;

            if (task.status === 'cancelled') {
              // preserve cancelled state
            } else if (res.timedOut) {
              task.status = 'timeout';
              task.error = `Antigravity 任务超时 (${effectiveTimeoutSec}s)`;
            } else if (res.exitCode === 0) {
              task.status = 'completed';
            } else {
              task.status = 'failed';
              task.error = res.stderr.trim() || `agy 进程异常退出 (exitCode=${res.exitCode})`;
            }
            runtimeLogger.info(
              'antigravity',
              `[${taskId}] 结束 status=${task.status} code=${res.exitCode ?? 'null'} duration=${res.durationMs}ms`,
            );
          })
          .catch((err) => {
            task.finishedAt = new Date().toISOString();
            task.durationMs = Date.now() - Date.parse(task.startedAt);
            if (task.status !== 'cancelled') {
              task.status = 'failed';
              task.error = err instanceof Error ? err.message : String(err);
            }
            runtimeLogger.error('antigravity', `[${taskId}] 执行异常: ${task.error ?? 'unknown'}`);
          })
          .finally(() => {
            activeHandles.delete(taskId);
          });

        if (runAsync) {
          return formatJsonResult({
            taskId: task.id,
            status: task.status,
            workspace: task.workspace,
            startedAt: task.startedAt,
            message:
              '任务已在后台派发给 Antigravity，请使用 antigravity_get_task 轮询进度与完整输出。',
          });
        }

        await finalizePromise;

        return formatJsonResult({
          taskId: task.id,
          status: task.status,
          workspace: task.workspace,
          durationMs: task.durationMs,
          exitCode: task.exitCode,
          output: task.stdout,
          stderr: task.stderr || undefined,
          error: task.error ?? undefined,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_get_task',
      title: 'Get Antigravity Task Status & Output',
      description: '查询指定 Antigravity 任务的实时状态、耗时与完整输出内容。',
      category: 'antigravity',
      auditCategory: 'read',
      inputSchema: {
        taskId: z.string().min(1).describe('由 antigravity_run_task 返回的任务 ID'),
      },
    },
    async ({ taskId }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const task = taskHistory.find((t) => t.id === taskId.trim());
        if (!task) {
          throw new Error(`Antigravity task "${taskId}" not found.`);
        }
        return formatJsonResult({
          ...task,
          durationMs:
            task.status === 'running' ? Date.now() - Date.parse(task.startedAt) : task.durationMs,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_list_tasks',
      title: 'List Recent Antigravity Tasks',
      description: '查看近期通过 MCP 或 Web 控制台派发给 Antigravity 的任务列表与状态。',
      category: 'antigravity',
      auditCategory: 'read',
      inputSchema: {
        limit: z.number().int().min(1).max(50).optional().default(20).describe('最大返回条数'),
      },
    },
    async ({ limit }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const items = taskHistory.slice(0, limit).map(summarizeTask);
        return formatJsonResult({
          total: taskHistory.length,
          runningCount: taskHistory.filter((t) => t.status === 'running').length,
          tasks: items,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_cancel_task',
      title: 'Cancel Running Antigravity Task',
      description: '中止正在运行中的 Antigravity 任务进程。',
      category: 'antigravity',
      auditCategory: 'control',
      inputSchema: {
        taskId: z.string().min(1).describe('要中止的 Antigravity 任务 ID'),
      },
    },
    async ({ taskId }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const id = taskId.trim();
        const task = taskHistory.find((t) => t.id === id);
        const handle = activeHandles.get(id);
        if (!handle || !task) {
          return formatJsonResult({
            success: false,
            taskId: id,
            message: '任务不存在或已结束。',
          });
        }
        task.status = 'cancelled';
        task.error = '任务已被用户手动中止';
        const cancelled = handle.cancel('user-cancel');
        runtimeLogger.warn('antigravity', `[${id}] 任务已被手动中止`);
        return formatJsonResult({
          success: cancelled,
          taskId: id,
          status: task.status,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'antigravity_update',
      title: 'Update Antigravity CLI',
      description:
        '检查并一键更新本机 Antigravity CLI (agy update)，返回更新前后版本号与输出日志。',
      category: 'antigravity',
      auditCategory: 'control',
      inputSchema: {},
    },
    async () => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.antigravity.enabled, 'antigravity');
        const binPath = resolveAgyExecutable(config.antigravity.binaryPath);

        const beforeRes = await runProcess(binPath, ['--version'], {
          timeoutMs: 5000,
          maxOutputBytes: 4096,
        }).catch(() => null);
        const versionBefore =
          beforeRes && beforeRes.exitCode === 0
            ? (beforeRes.stdout || beforeRes.stderr).trim().split(/\r?\n/)[0] || null
            : null;

        const updateRes = await runProcess(binPath, ['update'], {
          timeoutMs: 120_000,
          maxOutputBytes: 512 * 1024,
        });

        const afterRes = await runProcess(binPath, ['--version'], {
          timeoutMs: 5000,
          maxOutputBytes: 4096,
        }).catch(() => null);
        const versionAfter =
          afterRes && afterRes.exitCode === 0
            ? (afterRes.stdout || afterRes.stderr).trim().split(/\r?\n/)[0] || null
            : null;

        return formatJsonResult({
          ok: updateRes.exitCode === 0,
          binaryPath: binPath,
          versionBefore,
          versionAfter,
          updated: Boolean(versionBefore && versionAfter && versionBefore !== versionAfter),
          exitCode: updateRes.exitCode,
          stdout: updateRes.stdout.trim(),
          stderr: updateRes.stderr.trim() || undefined,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
