import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ConfigStore } from '../config.js';
import type { AuditLogger } from '../utils/audit.js';
import { formatErrorResult, formatJsonResult } from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

export function registerSystemTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
  audit: AuditLogger,
): void {
  registry.register(
    server,
    {
      name: 'system_get_policy',
      title: 'Get MCP Server Access Policy',
      description:
        '查看当前 MCP 服务的权限模式、允许访问目录白名单、敏感路径黑名单及各模块功能开关。',
      category: 'system',
      auditCategory: 'read',
      inputSchema: {},
    },
    async () => formatJsonResult(configStore.getSanitized()),
  );

  registry.register(
    server,
    {
      name: 'system_update_policy',
      title: 'Update MCP Server Access Policy',
      description: '动态更新 MCP 运行时权限与安全设置，可选持久化保存到 mcp-config.json。',
      category: 'system',
      auditCategory: 'write',
      inputSchema: {
        accessMode: z
          .enum(['restricted', 'full'])
          .optional()
          .describe('权限模式：restricted 或 full'),
        allowedRoots: z.array(z.string()).optional().describe('允许访问的目录白名单'),
        blockedPaths: z.array(z.string()).optional().describe('禁止访问的敏感路径黑名单'),
        filesystem: z
          .object({
            read: z.boolean().optional(),
            write: z.boolean().optional(),
            delete: z.boolean().optional(),
            chmod: z.boolean().optional(),
            chown: z.boolean().optional(),
          })
          .optional()
          .describe('文件权限开关'),
        terminal: z
          .object({
            enabled: z.boolean().optional(),
            timeoutMs: z.number().int().min(1000).max(300_000).optional(),
          })
          .optional()
          .describe('终端权限开关与超时'),
        services: z
          .object({
            enabled: z.boolean().optional(),
            manage: z.boolean().optional(),
          })
          .optional()
          .describe('服务查看与管理权限开关'),
        git: z
          .object({
            enabled: z.boolean().optional(),
            defaultRepoPath: z.string().optional(),
          })
          .optional()
          .describe('Git 快捷操作配置'),
        mysql: z
          .object({
            enabled: z.boolean().optional(),
            defaultProfile: z.string().optional(),
          })
          .optional()
          .describe('MySQL 快捷操作配置'),
        apps: z
          .object({
            enabled: z.boolean().optional(),
          })
          .optional()
          .describe('软件快捷操作开关'),
        audit: z
          .object({
            enabled: z.boolean().optional(),
            recordReads: z.boolean().optional(),
            retentionDays: z.number().int().min(1).max(3650).optional(),
          })
          .optional()
          .describe('审计日志配置'),
        saveToFile: z.boolean().optional().default(false).describe('是否同时保存配置到磁盘文件'),
      },
    },
    async ({
      accessMode,
      allowedRoots,
      blockedPaths,
      filesystem,
      terminal,
      services,
      git,
      mysql,
      apps,
      audit: auditPatch,
      saveToFile,
    }) => {
      try {
        configStore.update({
          accessMode,
          allowedRoots,
          blockedPaths,
          filesystem,
          terminal,
          services,
          git,
          mysql,
          apps,
          audit: auditPatch,
        });
        const savedPath = saveToFile ? configStore.saveToFile() : undefined;
        return formatJsonResult({
          success: true,
          savedPath,
          policy: configStore.getSanitized(),
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'system_get_audit_logs',
      title: 'Get Operation Audit Logs & Stats',
      description: '查看分类统计及近期通过 MCP 或 Web 控制台执行的操作审计日志。',
      category: 'system',
      auditCategory: 'read',
      inputSchema: {
        limit: z.number().int().min(1).max(500).optional().default(100).describe('返回条数'),
        source: z.enum(['mcp', 'ui']).optional().describe('按来源过滤'),
        category: z
          .enum(['read', 'write', 'delete', 'exec', 'control'])
          .optional()
          .describe('按操作分类过滤'),
        status: z
          .enum(['all', 'success', 'error'])
          .optional()
          .default('all')
          .describe('按状态过滤'),
        filter: z.string().optional().describe('按工具名、参数或错误信息关键字过滤'),
      },
    },
    async ({ limit, source, category, status, filter }) => {
      try {
        const entries = audit.list({ limit, source, category, status, filter });
        const stats = audit.stats();
        return formatJsonResult({
          totalReturned: entries.length,
          stats,
          entries,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'system_cleanup_audit_logs',
      title: 'Clean Up Audit Logs',
      description:
        '按保留天数、分类、状态或保留最近条数清理 MCP 审计日志（传空参数则保留最近 0 条即全部清空）。',
      category: 'system',
      auditCategory: 'delete',
      inputSchema: {
        olderThanDays: z.number().min(0).optional().describe('清理早于指定天数的记录'),
        category: z
          .enum(['read', 'write', 'delete', 'exec', 'control'])
          .optional()
          .describe('仅清理指定分类的记录'),
        status: z.enum(['success', 'error']).optional().describe('仅清理成功或失败记录'),
        keepLatest: z.number().int().min(0).optional().describe('仅保留最新 N 条记录'),
      },
    },
    async ({ olderThanDays, category, status, keepLatest }) => {
      try {
        const result = audit.cleanup({ olderThanDays, category, status, keepLatest });
        return formatJsonResult({
          success: true,
          ...result,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
