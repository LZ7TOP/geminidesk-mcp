import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z, type ZodTypeAny } from 'zod';
import type { UpstreamMcpServerConfig } from '../config.js';
import { runtimeLogger } from './logger.js';

export interface UpstreamToolDef {
  serverId: string;
  serverName: string;
  originalName: string;
  registeredName: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface UpstreamServerStatus {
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
  tools: Array<{
    originalName: string;
    registeredName: string;
    description: string;
  }>;
  lastSyncedAt?: string;
  lastError?: string;
  sourceClient?: string;
  headerKeys: string[];
  envKeys: string[];
}

interface LiveConnection {
  client: Client;
  close: () => Promise<void>;
  configFingerprint: string;
}

function fingerprintConfig(cfg: UpstreamMcpServerConfig): string {
  return JSON.stringify({
    transport: cfg.transport,
    url: cfg.url,
    command: cfg.command,
    args: cfg.args,
    headers: cfg.headers,
    env: cfg.env,
    toolPrefix: cfg.toolPrefix,
  });
}

function sanitizeToolSegment(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

export function buildRegisteredToolName(prefix: string, originalName: string): string {
  const cleanPrefix = sanitizeToolSegment(prefix || 'ext').toLowerCase() || 'ext';
  const cleanOriginal = sanitizeToolSegment(originalName) || 'tool';
  if (cleanOriginal.toLowerCase().startsWith(`${cleanPrefix}_`)) {
    return cleanOriginal;
  }
  return `${cleanPrefix}_${cleanOriginal}`;
}

function jsonSchemaPropToZod(prop: Record<string, unknown>): ZodTypeAny {
  const description = typeof prop.description === 'string' ? prop.description : undefined;
  let schema: ZodTypeAny;

  if (
    Array.isArray(prop.enum) &&
    prop.enum.length > 0 &&
    prop.enum.every((v) => typeof v === 'string')
  ) {
    schema = z.enum(prop.enum as [string, ...string[]]);
  } else {
    const typeVal = Array.isArray(prop.type) ? prop.type.find((t) => t !== 'null') : prop.type;

    switch (typeVal) {
      case 'string':
        schema = z.string();
        break;
      case 'number':
      case 'integer':
        schema = z.number();
        break;
      case 'boolean':
        schema = z.boolean();
        break;
      case 'array': {
        const itemSchema =
          prop.items && typeof prop.items === 'object' && !Array.isArray(prop.items)
            ? jsonSchemaPropToZod(prop.items as Record<string, unknown>)
            : z.unknown();
        schema = z.array(itemSchema);
        break;
      }
      case 'object':
        schema = z.record(z.unknown());
        break;
      default:
        schema = z.any();
        break;
    }
  }

  return description ? schema.describe(description) : schema;
}

export function jsonSchemaToZodShape(
  inputSchema: Record<string, unknown> | undefined,
): Record<string, ZodTypeAny> {
  if (!inputSchema || typeof inputSchema !== 'object') return {};
  const properties = inputSchema.properties;
  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return {};

  const requiredSet = new Set<string>(
    Array.isArray(inputSchema.required)
      ? inputSchema.required.filter((x): x is string => typeof x === 'string')
      : [],
  );

  const shape: Record<string, ZodTypeAny> = {};
  for (const [key, propRaw] of Object.entries(properties as Record<string, unknown>)) {
    if (!propRaw || typeof propRaw !== 'object' || Array.isArray(propRaw)) {
      shape[key] = requiredSet.has(key) ? z.any() : z.any().optional();
      continue;
    }
    const base = jsonSchemaPropToZod(propRaw as Record<string, unknown>);
    shape[key] = requiredSet.has(key) ? base : base.optional();
  }
  return shape;
}

class UpstreamMcpManager {
  private readonly connections = new Map<string, LiveConnection>();
  private readonly cachedTools = new Map<string, UpstreamToolDef[]>();
  private readonly lastSyncedAt = new Map<string, string>();
  private readonly lastErrors = new Map<string, string>();
  private readonly serverConfigs = new Map<string, UpstreamMcpServerConfig>();

  private async connectServer(cfg: UpstreamMcpServerConfig): Promise<LiveConnection> {
    const fp = fingerprintConfig(cfg);
    const existing = this.connections.get(cfg.id);
    if (existing && existing.configFingerprint === fp) {
      return existing;
    }
    if (existing) {
      await existing.close().catch(() => {});
      this.connections.delete(cfg.id);
    }

    const client = new Client({
      name: 'geminidesk-mcp-gateway',
      version: '1.9.0',
    });

    if (cfg.transport === 'http') {
      if (!cfg.url) {
        throw new Error(`Upstream MCP "${cfg.id}" missing url`);
      }
      const transport = new StreamableHTTPClientTransport(new URL(cfg.url), {
        requestInit: {
          headers: cfg.headers,
        },
      });
      await client.connect(transport);
      const conn: LiveConnection = {
        client,
        configFingerprint: fp,
        close: async () => {
          await client.close().catch(() => {});
          await transport.close().catch(() => {});
        },
      };
      this.connections.set(cfg.id, conn);
      return conn;
    }

    if (!cfg.command) {
      throw new Error(`Upstream MCP "${cfg.id}" missing command`);
    }
    const mergedEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) mergedEnv[k] = v;
    }
    for (const [k, v] of Object.entries(cfg.env || {})) {
      mergedEnv[k] = v;
    }
    const transport = new StdioClientTransport({
      command: cfg.command,
      args: cfg.args ?? [],
      env: mergedEnv,
    });
    await client.connect(transport);
    const conn: LiveConnection = {
      client,
      configFingerprint: fp,
      close: async () => {
        await client.close().catch(() => {});
        await transport.close().catch(() => {});
      },
    };
    this.connections.set(cfg.id, conn);
    return conn;
  }

  async syncServer(cfg: UpstreamMcpServerConfig): Promise<UpstreamToolDef[]> {
    this.serverConfigs.set(cfg.id, cfg);
    if (!cfg.enabled) {
      await this.disconnectServer(cfg.id);
      this.cachedTools.delete(cfg.id);
      this.lastErrors.delete(cfg.id);
      return [];
    }

    try {
      const conn = await this.connectServer(cfg);
      const res = await conn.client.listTools();
      const defs: UpstreamToolDef[] = (res.tools || []).map((t) => ({
        serverId: cfg.id,
        serverName: cfg.name,
        originalName: t.name,
        registeredName: buildRegisteredToolName(cfg.toolPrefix || cfg.id, t.name),
        description: `[${cfg.name}] ${t.description || t.name}`,
        inputSchema: (t.inputSchema ?? {}) as Record<string, unknown>,
      }));
      this.cachedTools.set(cfg.id, defs);
      this.lastSyncedAt.set(cfg.id, new Date().toISOString());
      this.lastErrors.delete(cfg.id);
      runtimeLogger.info(
        'extensions',
        `已同步外部 MCP「${cfg.name}」(${cfg.id})，共 ${defs.length} 个工具`,
      );
      return defs;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.lastErrors.set(cfg.id, message);
      await this.disconnectServer(cfg.id);
      runtimeLogger.warn('extensions', `同步外部 MCP「${cfg.name}」失败: ${message}`);
      return this.cachedTools.get(cfg.id) ?? [];
    }
  }

  async syncAll(servers: UpstreamMcpServerConfig[]): Promise<void> {
    const activeIds = new Set(servers.map((s) => s.id));
    for (const id of Array.from(this.connections.keys())) {
      if (!activeIds.has(id)) {
        await this.disconnectServer(id);
        this.cachedTools.delete(id);
        this.lastErrors.delete(id);
        this.lastSyncedAt.delete(id);
        this.serverConfigs.delete(id);
      }
    }
    await Promise.all(servers.map((srv) => this.syncServer(srv)));
  }

  async disconnectServer(serverId: string): Promise<void> {
    const conn = this.connections.get(serverId);
    if (conn) {
      this.connections.delete(serverId);
      await conn.close().catch(() => {});
    }
  }

  async closeAll(): Promise<void> {
    const entries = Array.from(this.connections.entries());
    this.connections.clear();
    await Promise.all(entries.map(([, conn]) => conn.close().catch(() => {})));
  }

  getAllSyncedTools(enabledServers: UpstreamMcpServerConfig[]): UpstreamToolDef[] {
    const list: UpstreamToolDef[] = [];
    for (const srv of enabledServers) {
      if (!srv.enabled) continue;
      const defs = this.cachedTools.get(srv.id);
      if (defs) list.push(...defs);
    }
    return list;
  }

  getStatuses(servers: UpstreamMcpServerConfig[]): UpstreamServerStatus[] {
    return servers.map((srv) => {
      const tools = this.cachedTools.get(srv.id) ?? [];
      return {
        id: srv.id,
        name: srv.name,
        enabled: srv.enabled,
        transport: srv.transport,
        url: srv.url,
        command: srv.command,
        args: srv.args,
        toolPrefix: srv.toolPrefix,
        connected: srv.enabled && this.connections.has(srv.id) && !this.lastErrors.has(srv.id),
        toolCount: tools.length,
        tools: tools.map((t) => ({
          originalName: t.originalName,
          registeredName: t.registeredName,
          description: t.description,
        })),
        lastSyncedAt: this.lastSyncedAt.get(srv.id),
        lastError: this.lastErrors.get(srv.id),
        sourceClient: srv.sourceClient,
        headerKeys: Object.keys(srv.headers || {}),
        envKeys: Object.keys(srv.env || {}),
      };
    });
  }

  async callTool(
    cfg: UpstreamMcpServerConfig,
    originalToolName: string,
    args: Record<string, unknown>,
  ): Promise<CallToolResult> {
    const invoke = async (): Promise<CallToolResult> => {
      const conn = await this.connectServer(cfg);
      const result = await conn.client.callTool({
        name: originalToolName,
        arguments: args,
      });
      return result as CallToolResult;
    };

    try {
      return await invoke();
    } catch (firstErr) {
      await this.disconnectServer(cfg.id);
      try {
        return await invoke();
      } catch (secondErr) {
        const msg = secondErr instanceof Error ? secondErr.message : String(secondErr);
        this.lastErrors.set(cfg.id, msg);
        throw firstErr instanceof Error ? firstErr : secondErr;
      }
    }
  }
}

export const upstreamMcpManager = new UpstreamMcpManager();
