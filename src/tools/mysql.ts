import fs from 'node:fs/promises';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ConfigStore, MysqlProfile } from '../config.js';
import { runProcess } from '../utils/exec.js';
import {
  assertFeatureEnabled,
  formatErrorResult,
  formatJsonResult,
  resolveAuthorizedPath,
} from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

interface MysqlOverrides {
  profile?: string;
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  database?: string;
}

function resolveMysqlConnection(configStore: ConfigStore, overrides: MysqlOverrides): MysqlProfile {
  const cfg = configStore.get();
  assertFeatureEnabled(cfg.mysql.enabled, 'mysql');

  const profileName = overrides.profile ?? cfg.mysql.defaultProfile;
  const matched = cfg.mysql.profiles.find((p) => p.name === profileName) ?? cfg.mysql.profiles[0];

  return {
    name: matched?.name ?? 'custom',
    host: overrides.host ?? matched?.host ?? '127.0.0.1',
    port: overrides.port ?? matched?.port ?? 3306,
    user: overrides.user ?? matched?.user ?? 'root',
    password: overrides.password ?? matched?.password ?? '',
    database: overrides.database ?? matched?.database,
  };
}

function unescapeMysqlField(value: string): string | null {
  if (value === '\\N' || value === 'NULL') return null;
  return value
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\r/g, '\r')
    .replace(/\\\\/g, '\\');
}

function parseMysqlBatchOutput(stdout: string): {
  columns: string[];
  rows: Array<Record<string, string | null>>;
} {
  const lines = stdout.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length === 0) return { columns: [], rows: [] };

  const columns = lines[0].split('\t');
  const rows: Array<Record<string, string | null>> = [];

  for (let i = 1; i < lines.length; i += 1) {
    const vals = lines[i].split('\t');
    const row: Record<string, string | null> = {};
    for (let c = 0; c < columns.length; c += 1) {
      row[columns[c]] = vals[c] !== undefined ? unescapeMysqlField(vals[c]) : null;
    }
    rows.push(row);
  }

  return { columns, rows };
}

async function execMysqlSql(configStore: ConfigStore, overrides: MysqlOverrides, sql: string) {
  const cfg = configStore.get();
  const conn = resolveMysqlConnection(configStore, overrides);

  const args = [
    '--batch',
    '--default-character-set=utf8mb4',
    '-h',
    conn.host,
    '-P',
    String(conn.port),
    '-u',
    conn.user,
  ];
  if (conn.database) {
    args.push('-D', conn.database);
  }
  args.push('-e', sql);

  const res = await runProcess(cfg.mysql.binaryPath, args, {
    timeoutMs: cfg.terminal.timeoutMs,
    maxOutputBytes: cfg.terminal.maxOutputBytes,
    env: conn.password ? { MYSQL_PWD: conn.password } : undefined,
  });

  if (res.exitCode !== 0) {
    throw new Error(res.stderr.trim() || `mysql exited with ${res.exitCode}`);
  }

  const parsed = parseMysqlBatchOutput(res.stdout);
  return {
    profile: conn.name,
    host: `${conn.host}:${conn.port}`,
    database: conn.database ?? null,
    columns: parsed.columns,
    rowCount: parsed.rows.length,
    rows: parsed.rows,
    durationMs: res.durationMs,
  };
}

export function registerMysqlTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  registry.register(
    server,
    {
      name: 'mysql_list_profiles',
      title: 'List Configured MySQL Profiles',
      description: '列出当前已配置的 MySQL 连接配置档案（自动脱敏密码）。',
      category: 'mysql',
      auditCategory: 'read',
      inputSchema: {},
    },
    async () => {
      try {
        const sanitized = configStore.getSanitized();
        assertFeatureEnabled(sanitized.mysql.enabled, 'mysql');
        return formatJsonResult({
          binaryPath: sanitized.mysql.binaryPath,
          defaultProfile: sanitized.mysql.defaultProfile,
          profiles: sanitized.mysql.profiles,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'mysql_list_databases',
      title: 'List MySQL Databases',
      description: '查询 MySQL 实例中的全部数据库名称。',
      category: 'mysql',
      auditCategory: 'read',
      inputSchema: {
        profile: z.string().optional().describe('连接配置档案名，默认使用 defaultProfile'),
        host: z.string().optional().describe('可选覆盖主机'),
        port: z.number().int().optional().describe('可选覆盖端口'),
        user: z.string().optional().describe('可选覆盖用户名'),
        password: z.string().optional().describe('可选覆盖密码'),
      },
    },
    async (args) => {
      try {
        const result = await execMysqlSql(configStore, args, 'SHOW DATABASES;');
        const databases = result.rows.map((r) => Object.values(r)[0]).filter(Boolean);
        return formatJsonResult({
          profile: result.profile,
          host: result.host,
          databases,
          durationMs: result.durationMs,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'mysql_list_tables',
      title: 'List MySQL Tables & Status',
      description: '查询指定 MySQL 数据库中的全部表名、引擎、行数估算与占用空间。',
      category: 'mysql',
      auditCategory: 'read',
      inputSchema: {
        database: z.string().optional().describe('数据库名（留空使用 profile 默认库）'),
        profile: z.string().optional().describe('连接配置档案名'),
      },
    },
    async ({ database, profile }) => {
      try {
        const result = await execMysqlSql(configStore, { database, profile }, 'SHOW TABLE STATUS;');
        return formatJsonResult(result);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'mysql_describe_table',
      title: 'Describe MySQL Table Schema',
      description: '查看指定数据表的字段结构（DESCRIBE）与建表语句（SHOW CREATE TABLE）。',
      category: 'mysql',
      auditCategory: 'read',
      inputSchema: {
        table: z.string().min(1).describe('数据表名'),
        database: z.string().optional().describe('数据库名'),
        profile: z.string().optional().describe('连接配置档案名'),
      },
    },
    async ({ table, database, profile }) => {
      try {
        if (!/^[a-zA-Z0-9_]+$/.test(table)) {
          throw new Error(`Invalid table name "${table}".`);
        }
        const [descRes, createRes] = await Promise.all([
          execMysqlSql(configStore, { database, profile }, `DESCRIBE \`${table}\`;`),
          execMysqlSql(configStore, { database, profile }, `SHOW CREATE TABLE \`${table}\`;`),
        ]);
        const createRow = createRes.rows[0];
        const createSql = createRow ? (Object.values(createRow)[1] ?? null) : null;

        return formatJsonResult({
          table,
          database: descRes.database,
          columns: descRes.rows,
          createTableSql: createSql,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'mysql_query',
      title: 'Execute MySQL SQL Statement',
      description: '执行 SQL 查询或变更语句，返回结构化 JSON 结果集与执行耗时。',
      category: 'mysql',
      auditCategory: 'exec',
      inputSchema: {
        sql: z.string().min(1).describe('要执行的 SQL 语句'),
        database: z.string().optional().describe('目标数据库名'),
        profile: z.string().optional().describe('连接配置档案名'),
        host: z.string().optional().describe('可选覆盖主机'),
        port: z.number().int().optional().describe('可选覆盖端口'),
        user: z.string().optional().describe('可选覆盖用户名'),
        password: z.string().optional().describe('可选覆盖密码'),
      },
    },
    async ({ sql, ...connArgs }) => {
      try {
        const result = await execMysqlSql(configStore, connArgs, sql);
        return formatJsonResult(result);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'mysql_backup',
      title: 'Backup MySQL Database (mysqldump)',
      description: '使用 mysqldump 将指定数据库导出备份为本地 .sql 文件。',
      category: 'mysql',
      auditCategory: 'write',
      inputSchema: {
        database: z.string().min(1).describe('要导出的数据库名称'),
        outputPath: z.string().min(1).describe('导出的 .sql 文件路径'),
        profile: z.string().optional().describe('连接配置档案名'),
      },
    },
    async ({ database, outputPath, profile }) => {
      try {
        const cfg = configStore.get();
        assertFeatureEnabled(cfg.mysql.enabled, 'mysql');
        assertFeatureEnabled(cfg.filesystem.write, 'filesystem.write');

        if (!/^[a-zA-Z0-9_-]+$/.test(database)) {
          throw new Error(`Invalid database name "${database}".`);
        }

        const conn = resolveMysqlConnection(configStore, { profile, database });
        const resolvedOut = await resolveAuthorizedPath(outputPath, cfg);
        await fs.mkdir(path.dirname(resolvedOut), { recursive: true });

        const args = [
          '--single-transaction',
          '--routines',
          '--triggers',
          '-h',
          conn.host,
          '-P',
          String(conn.port),
          '-u',
          conn.user,
          '--result-file',
          resolvedOut,
          database,
        ];

        const res = await runProcess(cfg.mysql.mysqldumpPath, args, {
          timeoutMs: Math.max(cfg.terminal.timeoutMs, 120_000),
          maxOutputBytes: 256 * 1024,
          env: conn.password ? { MYSQL_PWD: conn.password } : undefined,
        });

        if (res.exitCode !== 0) {
          throw new Error(res.stderr.trim() || `mysqldump exited with ${res.exitCode}`);
        }

        const stat = await fs.stat(resolvedOut);
        return formatJsonResult({
          success: true,
          database,
          outputPath: resolvedOut,
          sizeBytes: stat.size,
          durationMs: res.durationMs,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
