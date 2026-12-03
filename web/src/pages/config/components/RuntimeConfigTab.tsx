import React, { useEffect, useState } from 'react';
import { FolderCog, Save, Terminal } from 'lucide-react';
import type { SanitizedConfig } from '../../../types';
import { Button, Card, Checkbox, FormInput, IconTile, Switch } from '../../../components/ui';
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
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-2.5 text-[var(--text-main)]">
              <IconTile tone="slate" size="sm" variant="solid">
                <Terminal className="h-3.5 w-3.5" />
              </IconTile>
              <span>终端运行配置</span>
            </h3>
            <Switch checked={termEnabled} onChange={setTermEnabled} label="启用终端" />
          </div>
          <div className="space-y-3">
            <FormInput
              kind="text"
              mono
              label="默认工作目录"
              value={termCwd}
              onValueChange={setTermCwd}
              placeholder="如 ~ 或项目目录"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <FormInput
                kind="number"
                label="命令超时 (ms)"
                min={1000}
                max={300000}
                value={termTimeout}
                onValueChange={setTermTimeout}
              />
              <FormInput
                kind="number"
                label="最大输出 (KB)"
                min={64}
                value={termMaxOutputKb}
                onValueChange={setTermMaxOutputKb}
              />
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-semibold flex items-center gap-2.5 text-[var(--text-main)]">
            <IconTile tone="emerald" size="sm" variant="solid">
              <FolderCog className="h-3.5 w-3.5" />
            </IconTile>
            <span>文件系统细粒度权限与上限</span>
          </h3>
          <div className="flex flex-wrap gap-2">
            {[
              { label: '允许读取', val: fsRead, set: setFsRead },
              { label: '允许写入', val: fsWrite, set: setFsWrite },
              { label: '允许删除', val: fsDelete, set: setFsDelete },
              { label: '允许 chmod', val: fsChmod, set: setFsChmod },
              { label: '允许 chown', val: fsChown, set: setFsChown },
            ].map((item) => (
              <Checkbox
                key={item.label}
                variant="pill"
                checked={item.val}
                onChange={item.set}
                label={item.label}
              />
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormInput
              kind="number"
              label="单次最大读取 (MB)"
              min={1}
              value={fsMaxReadMb}
              onValueChange={setFsMaxReadMb}
            />
            <FormInput
              kind="number"
              label="单次最大写入 (MB)"
              min={1}
              value={fsMaxWriteMb}
              onValueChange={setFsMaxWriteMb}
            />
          </div>
        </Card>
      </div>

      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-main)]">审计日志存储配置</h3>
          <div className="flex flex-wrap items-center gap-3">
            <Switch checked={auditEnabled} onChange={setAuditEnabled} label="启用审计" />
            <Checkbox
              variant="pill"
              checked={auditRecordReads}
              onChange={setAuditRecordReads}
              label="同时记录只读操作"
            />
          </div>
        </div>
        <div className="grid gap-3.5 md:grid-cols-3">
          <FormInput
            kind="number"
            label="内存保留最大条数"
            min={50}
            value={auditMaxEntries}
            onValueChange={setAuditMaxEntries}
          />
          <FormInput
            kind="number"
            label="磁盘日志保留天数"
            min={1}
            max={3650}
            value={auditRetentionDays}
            onValueChange={setAuditRetentionDays}
          />
          <FormInput
            kind="text"
            mono
            label="JSONL 持久化路径"
            value={auditLogFilePath}
            onValueChange={setAuditLogFilePath}
          />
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
