import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ConfigStore } from '../config.js';
import { formatJsonResult } from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';
import { jsonSchemaToZodShape, upstreamMcpManager } from '../utils/upstreamMcp.js';

export interface LocalSkillSummary {
  name: string;
  description: string;
  dir: string;
  sourceRoot: string;
  files: string[];
}

function expandHomePath(p: string): string {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) {
    return path.join(os.homedir(), p.slice(2));
  }
  return p;
}

function parseSkillFrontmatter(content: string): { name?: string; description?: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!m) return {};
  const yaml = m[1];
  const nameMatch = /^name:\s*["']?(.+?)["']?\s*$/m.exec(yaml);
  const descMatch = /^description:\s*["']?(.+?)["']?\s*$/m.exec(yaml);
  return {
    name: nameMatch?.[1]?.trim(),
    description: descMatch?.[1]?.trim(),
  };
}

function listRelativeFiles(rootDir: string, maxDepth = 3): string[] {
  const out: string[] = [];
  const walk = (dir: string, rel: string, depth: number) => {
    if (depth > maxDepth || out.length >= 60) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name), nextRel, depth + 1);
      } else if (entry.isFile()) {
        out.push(nextRel);
      }
    }
  };
  walk(rootDir, '', 0);
  return out.sort();
}

export function scanLocalSkills(skillsDirs: string[]): LocalSkillSummary[] {
  const seen = new Map<string, LocalSkillSummary>();
  for (const rawDir of skillsDirs) {
    const resolvedRoot = path.resolve(expandHomePath(rawDir.trim()));
    if (!fs.existsSync(resolvedRoot)) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(resolvedRoot, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(resolvedRoot, entry.name);
      let isDir = entry.isDirectory();
      if (!isDir && entry.isSymbolicLink()) {
        try {
          isDir = fs.statSync(fullPath).isDirectory();
        } catch {
          isDir = false;
        }
      }
      if (!isDir) continue;
      const skillMdPath = path.join(fullPath, 'SKILL.md');
      if (!fs.existsSync(skillMdPath)) continue;
      try {
        const content = fs.readFileSync(skillMdPath, 'utf8');
        const fm = parseSkillFrontmatter(content);
        const name = fm.name || entry.name;
        if (seen.has(name)) continue;
        seen.set(name, {
          name,
          description: fm.description || '',
          dir: fullPath,
          sourceRoot: rawDir,
          files: listRelativeFiles(fullPath),
        });
      } catch {
        // skip unreadable skill
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function readLocalSkill(
  skillsDirs: string[],
  skillName: string,
  file = 'SKILL.md',
): { name: string; file: string; path: string; content: string; files: string[] } {
  const skills = scanLocalSkills(skillsDirs);
  const needle = skillName.trim().toLowerCase();
  const matched =
    skills.find((s) => s.name.toLowerCase() === needle) ||
    skills.find((s) => path.basename(s.dir).toLowerCase() === needle);
  if (!matched) {
    throw new Error(`未找到本地 Skill「${skillName}」，可先调用 skills_list 查看全部可用技能。`);
  }

  const targetRel = (file || 'SKILL.md').trim().replace(/^\/+/, '');
  const resolvedTarget = path.resolve(matched.dir, targetRel);
  if (!resolvedTarget.startsWith(path.resolve(matched.dir))) {
    throw new Error('不允许读取 Skill 目录之外的文件路径');
  }
  if (!fs.existsSync(resolvedTarget)) {
    throw new Error(`Skill「${matched.name}」中不存在文件：${targetRel}`);
  }
  const content = fs.readFileSync(resolvedTarget, 'utf8');
  return {
    name: matched.name,
    file: targetRel,
    path: resolvedTarget,
    content,
    files: matched.files,
  };
}

export function registerExtensionTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  const cfg = configStore.get();
  if (!cfg.extensions.enabled) return;

  registry.register(
    server,
    {
      name: 'skills_list',
      title: '列出本机全局 Skills',
      description:
        '扫描并列出本机已安装的全局 AI Skills（含全部 Stitch Skills 等），返回技能名称、功能说明、所在目录与附属文件列表。',
      category: 'extensions',
      auditCategory: 'read',
      inputSchema: {
        filter: z.string().optional().describe('可选关键字，按名称或描述过滤'),
      },
    },
    async ({ filter }) => {
      const current = configStore.get();
      let skills = scanLocalSkills(current.extensions.skillsDirs);
      if (filter?.trim()) {
        const q = filter.trim().toLowerCase();
        skills = skills.filter(
          (s) => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q),
        );
      }
      return formatJsonResult({
        count: skills.length,
        skillsDirs: current.extensions.skillsDirs,
        skills,
      });
    },
  );

  registry.register(
    server,
    {
      name: 'skills_read',
      title: '读取本机 Skill 规范与资源',
      description:
        '读取本机指定 Skill 的 SKILL.md 完整指令或附属参考文件（如 Stitch 设计规范、组件生成指南等）。',
      category: 'extensions',
      auditCategory: 'read',
      inputSchema: {
        name: z.string().min(1).describe('Skill 名称（可通过 skills_list 获取）'),
        file: z.string().optional().describe('可选：相对文件路径，默认读取 SKILL.md'),
      },
    },
    async ({ name, file }) => {
      const current = configStore.get();
      const res = readLocalSkill(current.extensions.skillsDirs, name, file);
      return formatJsonResult(res);
    },
  );

  registry.register(
    server,
    {
      name: 'extensions_list_servers',
      title: '查看已聚合的外部 MCP 服务',
      description:
        '查看 GeminiDesk MCP 当前已关联的全部外部 MCP 服务（如 Stitch MCP）、连接状态与已聚合工具列表。',
      category: 'extensions',
      auditCategory: 'read',
      inputSchema: {},
    },
    async () => {
      const current = configStore.get();
      const statuses = upstreamMcpManager.getStatuses(current.extensions.upstreamServers);
      return formatJsonResult({
        enabled: current.extensions.enabled,
        count: statuses.length,
        servers: statuses,
      });
    },
  );

  registry.register(
    server,
    {
      name: 'extensions_sync_servers',
      title: '重新同步外部 MCP 工具',
      description: '重新连接并拉取所有已启用的外部 MCP 服务工具清单，返回最新连接状态与工具数量。',
      category: 'extensions',
      auditCategory: 'control',
      inputSchema: {
        serverId: z.string().optional().describe('可选：仅同步指定外部 MCP 服务 ID'),
      },
    },
    async ({ serverId }) => {
      const current = configStore.get();
      if (serverId?.trim()) {
        const target = current.extensions.upstreamServers.find((s) => s.id === serverId.trim());
        if (!target) throw new Error(`未找到外部 MCP 服务：${serverId}`);
        await upstreamMcpManager.syncServer(target);
      } else {
        await upstreamMcpManager.syncAll(current.extensions.upstreamServers);
      }
      return formatJsonResult({
        servers: upstreamMcpManager.getStatuses(current.extensions.upstreamServers),
      });
    },
  );

  const syncedTools = upstreamMcpManager.getAllSyncedTools(cfg.extensions.upstreamServers);
  for (const toolDef of syncedTools) {
    if (registry.has(toolDef.registeredName)) continue;
    const zodShape = jsonSchemaToZodShape(toolDef.inputSchema);
    registry.register(
      server,
      {
        name: toolDef.registeredName,
        title: `${toolDef.serverName} · ${toolDef.originalName}`,
        description: toolDef.description,
        category: 'extensions',
        auditCategory: 'control',
        inputSchema: zodShape,
      },
      async (args) => {
        const latestCfg = configStore
          .get()
          .extensions.upstreamServers.find((s) => s.id === toolDef.serverId);
        if (!latestCfg || !latestCfg.enabled) {
          throw new Error(`外部 MCP 服务「${toolDef.serverName}」已停用或已移除`);
        }
        return upstreamMcpManager.callTool(
          latestCfg,
          toolDef.originalName,
          (args ?? {}) as Record<string, unknown>,
        );
      },
    );
  }
}
