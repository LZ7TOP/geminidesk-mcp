import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ConfigStore } from './config.js';
import { registerAntigravityTools } from './tools/antigravity.js';
import { registerAppTools } from './tools/apps.js';
import { registerBrowserTools } from './tools/browser.js';
import { registerClipboardTools } from './tools/clipboard.js';
import { registerDockerTools } from './tools/docker.js';
import { registerExtensionTools } from './tools/extensions.js';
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

const BRAND_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none"><defs><linearGradient id="lsm-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#6366f1"/><stop offset="55%" stop-color="#4f46e5"/><stop offset="100%" stop-color="#3730a3"/></linearGradient><linearGradient id="lsm-accent" x1="16" y1="16" x2="48" y2="48" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#c7d2fe"/></linearGradient></defs><rect x="2" y="2" width="60" height="60" rx="16" fill="url(#lsm-bg)"/><rect x="2.75" y="2.75" width="58.5" height="58.5" rx="15.25" stroke="#ffffff" stroke-opacity="0.18" stroke-width="1.5"/><path d="M17 22L28 32L17 42" stroke="url(#lsm-accent)" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M31 42H46" stroke="url(#lsm-accent)" stroke-width="4.5" stroke-linecap="round"/><circle cx="46" cy="21" r="4" fill="#34d399"/><circle cx="46" cy="21" r="7" stroke="#34d399" stroke-opacity="0.35" stroke-width="2"/></svg>`;
const BRAND_ICON_DATA_URI = `data:image/svg+xml;base64,${Buffer.from(BRAND_ICON_SVG, 'utf8').toString('base64')}`;

function buildServerIcons(publicUrl?: string) {
  const icons: Array<{ src: string; mimeType: string; sizes?: string[] }> = [];
  const cleanOrigin = publicUrl?.trim().replace(/\/+$/, '');
  if (cleanOrigin && /^https?:\/\//i.test(cleanOrigin)) {
    icons.push(
      { src: `${cleanOrigin}/icon-192.png`, mimeType: 'image/png', sizes: ['192x192'] },
      { src: `${cleanOrigin}/favicon.svg`, mimeType: 'image/svg+xml', sizes: ['any'] },
    );
  }
  icons.push({ src: BRAND_ICON_DATA_URI, mimeType: 'image/svg+xml', sizes: ['any'] });
  return icons;
}

export function createMcpServerBundle(configStore: ConfigStore, audit: AuditLogger): ServerBundle {
  const initialCfg = configStore.get();
  const cleanOrigin = initialCfg.tunnel.customPublicUrl?.trim().replace(/\/+$/, '');
  const server = new McpServer({
    name: 'geminidesk-mcp',
    title: 'GeminiDesk MCP',
    version: '1.6.0',
    description:
      'Cross-platform local system management MCP server & visual Web Console built for Gemini and AI agents',
    ...(cleanOrigin && /^https?:\/\//i.test(cleanOrigin) ? { websiteUrl: cleanOrigin } : {}),
    icons: buildServerIcons(cleanOrigin),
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
  registerExtensionTools(server, registry, configStore);

  return { server, registry };
}
