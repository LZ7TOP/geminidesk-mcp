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
    version: '1.5.0',
  });
  const registry = new ToolRegistry(audit);
  registry.setExecutionGuard((source, toolName, auditCategory) => {
    if (source !== 'mcp') return null;
    const cfg = configStore.get();
    if (toolName === 'system_update_policy' && !cfg.security.allowMcpPolicyUpdate) {
      return 'Remote MCP clients are not allowed to modify security policy (security.allowMcpPolicyUpdate=false). Modify policy from the local Web Console instead.';
    }
    if (toolName === 'system_cleanup_audit_logs' && !cfg.security.allowMcpAuditCleanup) {
      return 'Remote MCP clients are not allowed to delete audit logs (security.allowMcpAuditCleanup=false).';
    }
    if (cfg.security.readOnlyRemote && auditCategory !== 'read') {
      return `Server is in remote read-only mode (security.readOnlyRemote=true); tool "${toolName}" (${auditCategory}) is blocked.`;
    }
    return null;
  });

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
