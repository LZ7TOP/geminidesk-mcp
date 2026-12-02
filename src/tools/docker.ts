import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveExecutable, type ConfigStore } from '../config.js';
import { runProcess } from '../utils/exec.js';
import {
  assertCommandAllowed,
  assertFeatureEnabled,
  formatErrorResult,
  formatJsonResult,
} from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

const DOCKER_ID_RE = /^[a-zA-Z0-9._-]+$/;

function resolveDockerBin(): string {
  return resolveExecutable('docker', [
    '/usr/local/bin/docker',
    '/opt/homebrew/bin/docker',
    'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe',
  ]);
}

function parseJsonLines(stdout: string): unknown[] {
  const items: unknown[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      items.push(JSON.parse(trimmed));
    } catch {
      items.push(trimmed);
    }
  }
  return items;
}

export function registerDockerTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  registry.register(
    server,
    {
      name: 'docker_list_containers',
      title: 'List Docker Containers',
      description: '列出本机 Docker 容器状态（ID、名称、镜像、运行状态与端口映射）。',
      category: 'docker',
      auditCategory: 'read',
      inputSchema: {
        all: z.boolean().optional().default(true).describe('是否包含已停止容器（docker ps -a）'),
        filter: z.string().optional().describe('可选按容器名称或镜像名过滤'),
      },
    },
    async ({ all, filter }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        const docker = resolveDockerBin();
        const args = ['ps', ...(all ? ['-a'] : []), '--format', '{{json .}}'];
        const res = await runProcess(docker, args, {
          timeoutMs: 15_000,
          maxOutputBytes: 1024 * 1024,
        });
        if (res.exitCode !== 0) {
          throw new Error(
            res.stderr.trim() || res.stdout.trim() || `docker ps failed (${res.exitCode})`,
          );
        }
        let containers = parseJsonLines(res.stdout) as Array<Record<string, unknown>>;
        if (filter && filter.trim()) {
          const needle = filter.trim().toLowerCase();
          containers = containers.filter((c) => JSON.stringify(c).toLowerCase().includes(needle));
        }
        return formatJsonResult({
          count: containers.length,
          containers,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'docker_container_logs',
      title: 'Read Docker Container Logs',
      description: '查看指定 Docker 容器的标准输出与错误日志尾部内容。',
      category: 'docker',
      auditCategory: 'read',
      inputSchema: {
        container: z.string().min(1).describe('容器名称或容器 ID'),
        tail: z.number().int().min(1).max(2000).optional().default(100).describe('返回末尾行数'),
        since: z.string().optional().describe('可选时间范围（如 "10m"、"1h" 或 ISO 时间）'),
      },
    },
    async ({ container, tail, since }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        const target = container.trim();
        if (!DOCKER_ID_RE.test(target)) {
          throw new Error(`Invalid container name or ID "${container}".`);
        }
        const docker = resolveDockerBin();
        const args = ['logs', '--tail', String(tail)];
        if (since && since.trim()) {
          args.push('--since', since.trim());
        }
        args.push(target);

        const res = await runProcess(docker, args, {
          timeoutMs: 15_000,
          maxOutputBytes: 2 * 1024 * 1024,
        });
        if (res.exitCode !== 0) {
          throw new Error(res.stderr.trim() || `docker logs failed (${res.exitCode})`);
        }
        return formatJsonResult({
          container: target,
          tail,
          stdout: res.stdout,
          stderr: res.stderr,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'docker_container_exec',
      title: 'Execute Command Inside Docker Container',
      description:
        '在运行中的 Docker 容器内执行命令（需开启 services.manage 并受终端安全策略约束）。',
      category: 'docker',
      auditCategory: 'exec',
      inputSchema: {
        container: z.string().min(1).describe('运行中的容器名称或 ID'),
        command: z.string().min(1).describe('要在容器内执行的 Shell 命令'),
        workdir: z.string().optional().describe('可选容器内工作目录'),
        user: z.string().optional().describe('可选执行用户'),
        timeoutMs: z
          .number()
          .int()
          .min(500)
          .max(120_000)
          .optional()
          .default(30_000)
          .describe('命令超时时间（毫秒）'),
      },
    },
    async ({ container, command, workdir, user, timeoutMs }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        assertFeatureEnabled(config.services.manage, 'services.manage');
        assertCommandAllowed(command, config);

        const target = container.trim();
        if (!DOCKER_ID_RE.test(target)) {
          throw new Error(`Invalid container name or ID "${container}".`);
        }
        const docker = resolveDockerBin();
        const args = ['exec'];
        if (workdir && workdir.trim()) {
          args.push('-w', workdir.trim());
        }
        if (user && user.trim()) {
          args.push('-u', user.trim());
        }
        args.push(target, 'sh', '-lc', command);

        const res = await runProcess(docker, args, {
          timeoutMs,
          maxOutputBytes: config.terminal.maxOutputBytes,
        });
        return formatJsonResult({
          container: target,
          command,
          ...res,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'docker_list_images',
      title: 'List Local Docker Images',
      description: '查看本机已拉取的 Docker 镜像列表、标签、体积与创建时间。',
      category: 'docker',
      auditCategory: 'read',
      inputSchema: {
        filter: z.string().optional().describe('可选按镜像仓库或标签关键字过滤'),
      },
    },
    async ({ filter }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.services.enabled, 'services');
        const docker = resolveDockerBin();
        const res = await runProcess(docker, ['images', '--format', '{{json .}}'], {
          timeoutMs: 15_000,
          maxOutputBytes: 1024 * 1024,
        });
        if (res.exitCode !== 0) {
          throw new Error(
            res.stderr.trim() || res.stdout.trim() || `docker images failed (${res.exitCode})`,
          );
        }
        let images = parseJsonLines(res.stdout) as Array<Record<string, unknown>>;
        if (filter && filter.trim()) {
          const needle = filter.trim().toLowerCase();
          images = images.filter((img) => JSON.stringify(img).toLowerCase().includes(needle));
        }
        return formatJsonResult({
          count: images.length,
          images,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
