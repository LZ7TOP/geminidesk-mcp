import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ConfigStore } from './config.js';
import { registerAntigravityTools } from './tools/antigravity.js';
import { registerAppTools } from './tools/apps.js';
import { registerBrowserTools } from './tools/browser.js';
import { registerClipboardTools } from './tools/clipboard.js';
import { registerDockerTools } from './tools/docker.js';
import { registerFilesystemTools } from './tools/filesystem.js';
import { registerGitTools } from './tools/git.js';
import { registerLogTools } from './tools/logs.js';
import { registerMysqlTools } from './tools/mysql.js';
import { registerNetworkTools } from './tools/network.js';
import { registerServiceTools } from './tools/services.js';
import { registerSystemTools } from './tools/system.js';
import { registerTerminalTools } from './tools/terminal.js';
import type { AuditLogger } from './utils/audit.js';
import { ToolRegistry } from './utils/toolRegistry.js';

export interface ServerBundle {
  server: McpServer;
  registry: ToolRegistry;
}

export function createMcpServerBundle(configStore: ConfigStore, audit: AuditLogger): ServerBundle {
  const server = new McpServer({
    name: 'geminidesk-mcp',
    version: '1.3.0',
  });
  const registry = new ToolRegistry(audit);

  registerSystemTools(server, registry, configStore, audit);
  registerLogTools(server, registry, configStore);
  registerFilesystemTools(server, registry, configStore);
  registerTerminalTools(server, registry, configStore);
  registerServiceTools(server, registry, configStore);
  registerGitTools(server, registry, configStore);
  registerMysqlTools(server, registry, configStore);
  registerAppTools(server, registry, configStore);
  registerAntigravityTools(server, registry, configStore);
  registerNetworkTools(server, registry, configStore);
  registerClipboardTools(server, registry, configStore);
  registerDockerTools(server, registry, configStore);
  registerBrowserTools(server, registry, configStore);

  return { server, registry };
}
