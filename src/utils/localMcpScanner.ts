import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { UpstreamMcpServerConfig } from '../config.js';

export type LocalClientId = 'antigravity' | 'claude-code' | 'codex' | 'cursor' | 'claude-desktop';

export interface LocalClientSpec {
  id: LocalClientId;
  name: string;
  configPath: string;
  format: 'json-mcpServers' | 'toml-codex';
  editable: boolean;
}

export interface LocalMcpEntryRaw {
  clientId: LocalClientId;
  clientName: string;
  configPath: string;
  serverId: string;
  transport: 'http' | 'stdio';
  url?: string;
  command?: string;
  args?: string[];
  headers: Record<string, string>;
  env: Record<string, string>;
  disabled?: boolean;
}

export interface LocalMcpServerView {
  clientId: LocalClientId;
  clientName: string;
  configPath: string;
  serverId: string;
  transport: 'http' | 'stdio';
  url?: string;
  command?: string;
  args?: string[];
  headerKeys: string[];
  envKeys: string[];
  hasSecrets: boolean;
  disabled?: boolean;
  linked: boolean;
  linkedEnabled: boolean;
  linkedServerId?: string;
  editable: boolean;
}

function getClaudeDesktopConfigPath(): string {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'Claude', 'claude_desktop_config.json');
  }
  if (process.platform === 'darwin') {
    return path.join(
      os.homedir(),
      'Library',
      'Application Support',
      'Claude',
      'claude_desktop_config.json',
    );
  }
  return path.join(os.homedir(), '.config', 'Claude', 'claude_desktop_config.json');
}

export function getLocalClientSpecs(): LocalClientSpec[] {
  const home = os.homedir();
  return [
    {
      id: 'antigravity',
      name: 'Antigravity',
      configPath: path.join(home, '.gemini', 'config', 'mcp_config.json'),
      format: 'json-mcpServers',
      editable: true,
    },
    {
      id: 'claude-code',
      name: 'Claude Code',
      configPath: path.join(home, '.claude.json'),
      format: 'json-mcpServers',
      editable: true,
    },
    {
      id: 'codex',
      name: 'Codex',
      configPath: path.join(home, '.codex', 'config.toml'),
      format: 'toml-codex',
      editable: false,
    },
    {
      id: 'cursor',
      name: 'Cursor',
      configPath: path.join(home, '.cursor', 'mcp.json'),
      format: 'json-mcpServers',
      editable: true,
    },
    {
      id: 'claude-desktop',
      name: 'Claude Desktop',
      configPath: getClaudeDesktopConfigPath(),
      format: 'json-mcpServers',
      editable: true,
    },
  ];
}

function toStringRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === undefined || v === null) continue;
    out[k] = String(v);
  }
  return out;
}

function parseJsonMcpServers(spec: LocalClientSpec): LocalMcpEntryRaw[] {
  if (!fs.existsSync(spec.configPath)) return [];
  try {
    const raw = fs.readFileSync(spec.configPath, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const serversObj = (parsed.mcpServers ?? parsed.servers ?? {}) as Record<string, unknown>;
    if (!serversObj || typeof serversObj !== 'object' || Array.isArray(serversObj)) return [];

    const results: LocalMcpEntryRaw[] = [];
    for (const [serverId, entryRaw] of Object.entries(serversObj)) {
      if (!entryRaw || typeof entryRaw !== 'object' || Array.isArray(entryRaw)) continue;
      const obj = entryRaw as Record<string, unknown>;
      const url =
        typeof obj.url === 'string'
          ? obj.url.trim()
          : typeof obj.serverUrl === 'string'
            ? obj.serverUrl.trim()
            : undefined;
      const command = typeof obj.command === 'string' ? obj.command.trim() : undefined;
      if (!url && !command) continue;

      const transport: 'http' | 'stdio' = url && !command ? 'http' : 'stdio';
      const args = Array.isArray(obj.args) ? obj.args.map((a) => String(a)) : undefined;
      const headers = toStringRecord(obj.headers);
      const env = toStringRecord(obj.env);

      results.push({
        clientId: spec.id,
        clientName: spec.name,
        configPath: spec.configPath,
        serverId,
        transport,
        ...(url ? { url } : {}),
        ...(command ? { command } : {}),
        ...(args ? { args } : {}),
        headers,
        env,
        disabled: obj.disabled === true,
      });
    }
    return results;
  } catch {
    return [];
  }
}

function unquoteTomlString(raw: string): string {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function parseCodexTomlMcpServers(spec: LocalClientSpec): LocalMcpEntryRaw[] {
  if (!fs.existsSync(spec.configPath)) return [];
  try {
    const lines = fs.readFileSync(spec.configPath, 'utf8').split(/\r?\n/);
    const map = new Map<
      string,
      {
        url?: string;
        command?: string;
        args?: string[];
        headers: Record<string, string>;
        env: Record<string, string>;
        disabled?: boolean;
      }
    >();

    let currentServer: string | null = null;
    let currentSubTable: 'root' | 'headers' | 'env' = 'root';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;

      const sectionMatch = /^\[([^\]]+)\]$/.exec(line);
      if (sectionMatch) {
        const sectionName = sectionMatch[1].trim();
        const m = /^mcp_servers\.([^.\s]+)(?:\.([^.\s]+))?$/.exec(sectionName);
        if (m) {
          currentServer = unquoteTomlString(m[1]);
          const sub = m[2]?.trim();
          currentSubTable =
            sub === 'http_headers' || sub === 'headers'
              ? 'headers'
              : sub === 'env'
                ? 'env'
                : 'root';
          if (!map.has(currentServer)) {
            map.set(currentServer, { headers: {}, env: {} });
          }
        } else {
          currentServer = null;
        }
        continue;
      }

      if (!currentServer) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = unquoteTomlString(line.slice(0, eqIdx));
      const valRaw = line.slice(eqIdx + 1).trim();
      const target = map.get(currentServer)!;

      if (currentSubTable === 'headers') {
        target.headers[key] = unquoteTomlString(valRaw);
      } else if (currentSubTable === 'env') {
        target.env[key] = unquoteTomlString(valRaw);
      } else if (key === 'url') {
        target.url = unquoteTomlString(valRaw);
      } else if (key === 'command') {
        target.command = unquoteTomlString(valRaw);
      } else if (key === 'enabled') {
        target.disabled = valRaw === 'false';
      } else if (key === 'args' && valRaw.startsWith('[') && valRaw.endsWith(']')) {
        const inner = valRaw.slice(1, -1).trim();
        target.args = inner
          ? inner
              .split(',')
              .map((s) => unquoteTomlString(s))
              .filter(Boolean)
          : [];
      } else if ((key === 'http_headers' || key === 'headers') && valRaw.startsWith('{')) {
        const inner = valRaw.slice(1, valRaw.lastIndexOf('}')).trim();
        for (const pair of inner.split(',')) {
          const pIdx = pair.indexOf('=');
          if (pIdx > 0) {
            target.headers[unquoteTomlString(pair.slice(0, pIdx))] = unquoteTomlString(
              pair.slice(pIdx + 1),
            );
          }
        }
      }
    }

    const results: LocalMcpEntryRaw[] = [];
    for (const [serverId, entry] of map.entries()) {
      if (!entry.url && !entry.command) continue;
      results.push({
        clientId: spec.id,
        clientName: spec.name,
        configPath: spec.configPath,
        serverId,
        transport: entry.url && !entry.command ? 'http' : 'stdio',
        ...(entry.url ? { url: entry.url } : {}),
        ...(entry.command ? { command: entry.command } : {}),
        ...(entry.args ? { args: entry.args } : {}),
        headers: entry.headers,
        env: entry.env,
        disabled: entry.disabled,
      });
    }
    return results;
  } catch {
    return [];
  }
}

export function scanAllLocalMcpServersRaw(): LocalMcpEntryRaw[] {
  const specs = getLocalClientSpecs();
  const list: LocalMcpEntryRaw[] = [];
  for (const spec of specs) {
    if (spec.format === 'json-mcpServers') {
      list.push(...parseJsonMcpServers(spec));
    } else {
      list.push(...parseCodexTomlMcpServers(spec));
    }
  }
  return list;
}

export function scanLocalMcpServers(linkedServers: UpstreamMcpServerConfig[]): {
  clients: Array<{
    id: LocalClientId;
    name: string;
    configPath: string;
    exists: boolean;
    editable: boolean;
    serverCount: number;
  }>;
  servers: LocalMcpServerView[];
} {
  const specs = getLocalClientSpecs();
  const rawList = scanAllLocalMcpServersRaw();

  const findLinked = (entry: LocalMcpEntryRaw): UpstreamMcpServerConfig | undefined => {
    return linkedServers.find(
      (u) =>
        u.id === entry.serverId ||
        (entry.url && u.url && u.url === entry.url) ||
        (entry.command &&
          u.command &&
          u.command === entry.command &&
          u.id.includes(entry.serverId)),
    );
  };

  const servers: LocalMcpServerView[] = rawList.map((entry) => {
    const linked = findLinked(entry);
    const spec = specs.find((s) => s.id === entry.clientId);
    const headerKeys = Object.keys(entry.headers);
    const envKeys = Object.keys(entry.env);
    return {
      clientId: entry.clientId,
      clientName: entry.clientName,
      configPath: entry.configPath,
      serverId: entry.serverId,
      transport: entry.transport,
      url: entry.url,
      command: entry.command,
      args: entry.args,
      headerKeys,
      envKeys,
      hasSecrets: headerKeys.length > 0 || envKeys.length > 0,
      disabled: entry.disabled,
      linked: Boolean(linked),
      linkedEnabled: Boolean(linked?.enabled),
      linkedServerId: linked?.id,
      editable: Boolean(spec?.editable),
    };
  });

  const clients = specs.map((spec) => ({
    id: spec.id,
    name: spec.name,
    configPath: spec.configPath,
    exists: fs.existsSync(spec.configPath),
    editable: spec.editable,
    serverCount: servers.filter((s) => s.clientId === spec.id).length,
  }));

  return { clients, servers };
}

export function resolveLocalMcpEntryRaw(
  clientId: LocalClientId,
  serverId: string,
): LocalMcpEntryRaw | null {
  const all = scanAllLocalMcpServersRaw();
  return all.find((e) => e.clientId === clientId && e.serverId === serverId) ?? null;
}

export function upsertLocalClientMcpServer(params: {
  clientId: LocalClientId;
  serverId: string;
  transport: 'http' | 'stdio';
  url?: string;
  command?: string;
  args?: string[];
  headers?: Record<string, string>;
  env?: Record<string, string>;
  preserveSecrets?: boolean;
}): { configPath: string; serverId: string } {
  const spec = getLocalClientSpecs().find((s) => s.id === params.clientId);
  if (!spec) {
    throw new Error(`Unsupported local client: ${params.clientId}`);
  }
  if (!spec.editable || spec.format !== 'json-mcpServers') {
    throw new Error(
      `${spec.name} 配置文件 (${spec.configPath}) 暂仅支持只读扫描，请直接编辑该 TOML 文件或通过「聚合网关 MCP」添加。`,
    );
  }

  let doc: Record<string, unknown> = {};
  if (fs.existsSync(spec.configPath)) {
    const parsed = JSON.parse(fs.readFileSync(spec.configPath, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      doc = parsed as Record<string, unknown>;
    }
  }

  const servers =
    doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers)
      ? { ...(doc.mcpServers as Record<string, unknown>) }
      : {};

  const prev =
    servers[params.serverId] && typeof servers[params.serverId] === 'object'
      ? (servers[params.serverId] as Record<string, unknown>)
      : {};

  const nextEntry: Record<string, unknown> = {};
  if (params.transport === 'http') {
    if (!params.url?.trim()) throw new Error('HTTP 模式必须填写 URL');
    nextEntry.url = params.url.trim();
    const mergedHeaders =
      params.headers && Object.keys(params.headers).length > 0
        ? params.headers
        : params.preserveSecrets && prev.headers && typeof prev.headers === 'object'
          ? prev.headers
          : undefined;
    if (mergedHeaders && Object.keys(mergedHeaders as Record<string, unknown>).length > 0) {
      nextEntry.headers = mergedHeaders;
    }
  } else {
    if (!params.command?.trim()) throw new Error('Stdio 模式必须填写启动命令');
    nextEntry.command = params.command.trim();
    if (params.args && params.args.length > 0) {
      nextEntry.args = params.args;
    }
    const mergedEnv =
      params.env && Object.keys(params.env).length > 0
        ? params.env
        : params.preserveSecrets && prev.env && typeof prev.env === 'object'
          ? prev.env
          : undefined;
    if (mergedEnv && Object.keys(mergedEnv as Record<string, unknown>).length > 0) {
      nextEntry.env = mergedEnv;
    }
  }

  servers[params.serverId] = nextEntry;
  doc.mcpServers = servers;

  fs.mkdirSync(path.dirname(spec.configPath), { recursive: true });
  fs.writeFileSync(spec.configPath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  return { configPath: spec.configPath, serverId: params.serverId };
}

export function deleteLocalClientMcpServer(
  clientId: LocalClientId,
  serverId: string,
): { deleted: boolean; configPath: string } {
  const spec = getLocalClientSpecs().find((s) => s.id === clientId);
  if (!spec || !spec.editable || spec.format !== 'json-mcpServers') {
    throw new Error(`客户端 ${clientId} 不支持直接删除配置`);
  }
  if (!fs.existsSync(spec.configPath)) {
    return { deleted: false, configPath: spec.configPath };
  }
  const parsed = JSON.parse(fs.readFileSync(spec.configPath, 'utf8')) as Record<string, unknown>;
  const servers =
    parsed.mcpServers && typeof parsed.mcpServers === 'object' && !Array.isArray(parsed.mcpServers)
      ? { ...(parsed.mcpServers as Record<string, unknown>) }
      : {};
  const existed = Object.prototype.hasOwnProperty.call(servers, serverId);
  if (existed) {
    delete servers[serverId];
    parsed.mcpServers = servers;
    fs.writeFileSync(spec.configPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
  }
  return { deleted: existed, configPath: spec.configPath };
}
