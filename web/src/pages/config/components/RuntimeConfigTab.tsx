import React, { useEffect, useState } from 'react';
import { FolderCog, Save, Terminal } from 'lucide-react';
import type { SanitizedConfig } from '../../../types';
import { Button, Card, inputCls } from '../../../components/ui';
import type { ConfigApplyFn } from '../types';

export interface RuntimeConfigTabProps {
  config: SanitizedConfig | null;
  saving: boolean;
  applyAndSave: ConfigApplyFn;
}

export function RuntimeConfigTab({ config, saving, applyAndSave }: RuntimeConfigTabProps) {
  const [termEnabled, setTermEnabled] = useState(true);
  const [termCwd, setTermCwd] = useState('');
  const [termTimeout, setTermTimeout] = useState('60000');
  const [termMaxOutputKb, setTermMaxOutputKb] = useState('1024');

  const [fsRead, setFsRead] = useState(true);
  const [fsWrite, setFsWrite] = useState(true);
  const [fsDelete, setFsDelete] = useState(true);
  const [fsChmod, setFsChmod] = useState(true);
  const [fsChown, setFsChown] = useState(true);
  const [fsMaxReadMb, setFsMaxReadMb] = useState('10');
  const [fsMaxWriteMb, setFsMaxWriteMb] = useState('20');

  const [auditEnabled, setAuditEnabled] = useState(true);
  const [auditRecordReads, setAuditRecordReads] = useState(false);
  const [auditMaxEntries, setAuditMaxEntries] = useState('500');
  const [auditRetentionDays, setAuditRetentionDays] = useState('30');
  const [auditLogFilePath, setAuditLogFilePath] = useState('');

  useEffect(() => {
    if (!config) return;
    setTermEnabled(config.terminal.enabled);
    setTermCwd(config.terminal.defaultCwd || '');
    setTermTimeout(String(config.terminal.timeoutMs));
    setTermMaxOutputKb(String(Math.round(config.terminal.maxOutputBytes / 1024)));

    setFsRead(config.filesystem.read);
    setFsWrite(config.filesystem.write);
    setFsDelete(config.filesystem.delete);
    setFsChmod(config.filesystem.chmod);
    setFsChown(config.filesystem.chown);
    setFsMaxReadMb(String(Math.round(config.filesystem.maxReadBytes / (1024 * 1024))));
    setFsMaxWriteMb(String(Math.round(config.filesystem.maxWriteBytes / (1024 * 1024))));

    setAuditEnabled(config.audit.enabled);
    setAuditRecordReads(config.audit.recordReads);
    setAuditMaxEntries(String(config.audit.maxEntries));
    setAuditRetentionDays(String(config.audit.retentionDays));
    setAuditLogFilePath(config.audit.logFilePath || '');
  }, [config]);

  const handleSaveRuntime = async () => {
    const timeoutMs = Math.max(1000, Math.min(300_000, Number(termTimeout) || 60_000));
    const maxOutputBytes = Math.max(64, Number(termMaxOutputKb) || 1024) * 1024;
    const maxReadBytes = Math.max(1, Number(fsMaxReadMb) || 10) * 1024 * 1024;
    const maxWriteBytes = Math.max(1, Number(fsMaxWriteMb) || 20) * 1024 * 1024;
    const maxEntries = Math.max(50, Number(auditMaxEntries) || 500);
    const retentionDays = Math.max(1, Number(auditRetentionDays) || 30);

    await applyAndSave(
      {
        terminal: {
          enabled: termEnabled,
          defaultCwd: termCwd.trim() || undefined,
          timeoutMs,
          maxOutputBytes,
        },
        filesystem: {
          read: fsRead,
          write: fsWrite,
          delete: fsDelete,
          chmod: fsChmod,
          chown: fsChown,
          maxReadBytes,
          maxWriteBytes,
        },
        audit: {
          enabled: auditEnabled,
          recordReads: auditRecordReads,
          maxEntries,
          retentionDays,
          logFilePath: auditLogFilePath.trim() || undefined,
        },
      },
      '终端、文件与审计配置已保存并热更新',
    );
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Terminal className="h-4 w-4 text-indigo-500" />
              <span>终端运行配置</span>
            </h3>
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={termEnabled}
                onChange={(e) => setTermEnabled(e.target.checked)}
              />
              <span>启用终端</span>
            </label>
          </div>
          <div className="space-y-2.5 text-xs">
            <label className="block space-y-1">
              <span className="text-slate-500 dark:text-slate-400">默认工作目录</span>
              <input
                type="text"
                value={termCwd}
                onChange={(e) => setTermCwd(e.target.value)}
                placeholder="如 ~ 或项目目录"
                className={`${inputCls} font-mono`}
              />
            </label>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">命令超时 (ms)</span>
                <input
                  type="number"
                  min={1000}
                  max={300000}
                  value={termTimeout}
                  onChange={(e) => setTermTimeout(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">最大输出 (KB)</span>
                <input
                  type="number"
                  min={64}
                  value={termMaxOutputKb}
                  onChange={(e) => setTermMaxOutputKb(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </label>
            </div>
          </div>
        </Card>

        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <FolderCog className="h-4 w-4 text-emerald-500" />
            <span>文件系统细粒度权限与上限</span>
          </h3>
          <div className="flex flex-wrap gap-4 text-xs">
            {[
              { label: '允许读取', val: fsRead, set: setFsRead },
              { label: '允许写入', val: fsWrite, set: setFsWrite },
              { label: '允许删除', val: fsDelete, set: setFsDelete },
              { label: '允许 chmod', val: fsChmod, set: setFsChmod },
              { label: '允许 chown', val: fsChown, set: setFsChown },
            ].map((item) => (
              <label key={item.label} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={item.val}
                  onChange={(e) => item.set(e.target.checked)}
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">单次最大读取 (MB)</span>
              <input
                type="number"
                min={1}
                value={fsMaxReadMb}
                onChange={(e) => setFsMaxReadMb(e.target.value)}
                className={`${inputCls} font-mono`}
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">单次最大写入 (MB)</span>
              <input
                type="number"
                min={1}
                value={fsMaxWriteMb}
                onChange={(e) => setFsMaxWriteMb(e.target.value)}
                className={`${inputCls} font-mono`}
              />
            </label>
          </div>
        </Card>
      </div>

      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">审计日志存储配置</h3>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={auditEnabled}
                onChange={(e) => setAuditEnabled(e.target.checked)}
              />
              <span>启用审计</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={auditRecordReads}
                onChange={(e) => setAuditRecordReads(e.target.checked)}
              />
              <span>同时记录只读操作</span>
            </label>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-3 text-xs">
          <label className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400">内存保留最大条数</span>
            <input
              type="number"
              min={50}
              value={auditMaxEntries}
              onChange={(e) => setAuditMaxEntries(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400">磁盘日志保留天数</span>
            <input
              type="number"
              min={1}
              max={3650}
              value={auditRetentionDays}
              onChange={(e) => setAuditRetentionDays(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400">JSONL 持久化路径</span>
            <input
              type="text"
              value={auditLogFilePath}
              onChange={(e) => setAuditLogFilePath(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </label>
        </div>

        <div className="flex justify-end pt-1">
          <Button
            variant="primary"
            loading={saving}
            onClick={() => void handleSaveRuntime()}
            icon={<Save className="h-3.5 w-3.5" />}
          >
            保存全部运行参数
          </Button>
        </div>
      </Card>
    </div>
  );
}
