import React, { useEffect, useState } from 'react';
import { Database, Download, Play } from 'lucide-react';
import { callTool } from '../../../lib/api';
import type { SanitizedConfig } from '../../../types';
import {
  btnPrimary,
  btnSecondary,
  Card,
  FormInput,
  IconTile,
  Select,
} from '../../../components/ui';

export interface MysqlOpsTabProps {
  config: SanitizedConfig | null;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function MysqlOpsTab({ config, notify }: MysqlOpsTabProps) {
  const [mysqlProfile, setMysqlProfile] = useState(config?.mysql?.defaultProfile || '');
  const [mysqlDb, setMysqlDb] = useState('');
  const [mysqlSql, setMysqlSql] = useState('SHOW DATABASES;');
  const [mysqlOutput, setMysqlOutput] = useState('');

  useEffect(() => {
    if (!config) return;
    setMysqlProfile((prev) =>
      config.mysql.profiles.some((p) => p.name === prev)
        ? prev
        : config.mysql.defaultProfile || config.mysql.profiles[0]?.name || '',
    );
  }, [config]);

  const handleRunSql = async (sqlText?: string) => {
    const query = (sqlText ?? mysqlSql).trim();
    if (!query) return;
    try {
      const res = await callTool<Record<string, unknown>>('mysql_query', {
        profile: mysqlProfile || undefined,
        database: mysqlDb.trim() || undefined,
        sql: query,
      });
      setMysqlOutput(JSON.stringify(res, null, 2));
      notify('SQL 查询完成', 'ok');
    } catch (err) {
      const msg = (err as Error).message;
      setMysqlOutput(`[错误] ${msg}`);
      notify(msg, 'err');
    }
  };

  const handleMysqlDump = async () => {
    if (!mysqlDb.trim()) {
      notify('请先填写需要导出的数据库名', 'info');
      return;
    }
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const outputPath = `~/.local-system-mcp/backups/${mysqlDb.trim()}-${stamp}.sql`;
      const res = await callTool<Record<string, unknown>>('mysql_backup', {
        profile: mysqlProfile || undefined,
        database: mysqlDb.trim(),
        outputPath,
      });
      setMysqlOutput(JSON.stringify(res, null, 2));
      notify(`数据库已备份到 ${outputPath}`, 'ok');
    } catch (err) {
      const msg = (err as Error).message;
      setMysqlOutput(`[错误] ${msg}`);
      notify(msg, 'err');
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Card className="p-5 lg:col-span-5 space-y-3.5">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-[var(--text-main)]">
          <IconTile tone="sky" size="sm" variant="solid">
            <Database className="h-3.5 w-3.5" />
          </IconTile>
          <span>MySQL 查询与导出</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 text-xs">
            <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
              连接配置 Profile
            </span>
            <Select
              value={mysqlProfile}
              onChange={setMysqlProfile}
              ariaLabel="选择 MySQL 连接配置"
              className="w-full"
              placeholder="暂无配置"
              options={(config?.mysql?.profiles || []).map((p) => ({
                value: p.name,
                label: p.name,
                description: `${p.host}:${p.port}${p.database ? ` / ${p.database}` : ''}`,
              }))}
            />
          </div>
          <FormInput
            kind="text"
            mono
            label="指定数据库（可选）"
            value={mysqlDb}
            onValueChange={setMysqlDb}
            placeholder="database name"
          />
        </div>
        <FormInput
          kind="textarea"
          mono
          rows={5}
          label="SQL 语句"
          value={mysqlSql}
          onValueChange={setMysqlSql}
          placeholder="输入 SQL 语句..."
        />
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void handleRunSql()} className={btnPrimary}>
            <Play className="h-3.5 w-3.5" />
            <span>执行 SQL</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunSql('SHOW DATABASES;')}
            className={btnSecondary}
          >
            查看所有库
          </button>
          <button
            type="button"
            onClick={() => void handleRunSql('SHOW TABLES;')}
            className={btnSecondary}
          >
            查看表
          </button>
          <button type="button" onClick={() => void handleMysqlDump()} className={btnSecondary}>
            <Download className="h-3.5 w-3.5" />
            <span>导出 SQL</span>
          </button>
        </div>
      </Card>

      <Card className="p-4 lg:col-span-7">
        <h3 className="mb-2 text-xs font-semibold">查询 / 备份输出</h3>
        <pre className="h-96 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200 whitespace-pre-wrap">
          {mysqlOutput || '执行 SQL 后在此展示结果。'}
        </pre>
      </Card>
    </div>
  );
}
