import React, { useEffect, useState } from 'react';
import { Database, Edit3, Plus, Save, Star, Trash2 } from 'lucide-react';
import type { MysqlProfile, SanitizedConfig } from '../../../types';
import { Badge, Button, Card, inputCls, Select } from '../../../components/ui';
import type { ConfigApplyFn, MysqlProfileDraft } from '../types';
import { MysqlProfileModal } from './MysqlProfileModal';

const EMPTY_DRAFT: MysqlProfileDraft = {
  originalName: null,
  name: '',
  host: '127.0.0.1',
  port: '3306',
  user: 'root',
  password: '',
  clearPassword: false,
  hasPassword: false,
  database: '',
};

export interface MysqlConfigTabProps {
  config: SanitizedConfig | null;
  saving: boolean;
  applyAndSave: ConfigApplyFn;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function MysqlConfigTab({ config, saving, applyAndSave, notify }: MysqlConfigTabProps) {
  const [mysqlEnabled, setMysqlEnabled] = useState(true);
  const [mysqlBin, setMysqlBin] = useState('');
  const [mysqldumpBin, setMysqldumpBin] = useState('');
  const [mysqlDefaultProfile, setMysqlDefaultProfile] = useState('');
  const [mysqlModalOpen, setMysqlModalOpen] = useState(false);
  const [mysqlDraft, setMysqlDraft] = useState<MysqlProfileDraft>(EMPTY_DRAFT);

  useEffect(() => {
    if (!config) return;
    setMysqlEnabled(config.mysql.enabled);
    setMysqlBin(config.mysql.binaryPath || '');
    setMysqldumpBin(config.mysql.mysqldumpPath || '');
    setMysqlDefaultProfile(config.mysql.defaultProfile || '');
  }, [config]);

  const profiles = config?.mysql.profiles || [];

  const openCreate = () => {
    setMysqlDraft(EMPTY_DRAFT);
    setMysqlModalOpen(true);
  };

  const openEdit = (p: MysqlProfile) => {
    setMysqlDraft({
      originalName: p.name,
      name: p.name,
      host: p.host,
      port: String(p.port),
      user: p.user,
      password: '',
      clearPassword: false,
      hasPassword: p.hasPassword,
      database: p.database || '',
    });
    setMysqlModalOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = mysqlDraft.name.trim();
    if (!name) return notify('请输入配置档案名称', 'err');
    const portNum = Number(mysqlDraft.port);
    if (!Number.isInteger(portNum) || portNum <= 0 || portNum > 65535) {
      return notify('请输入有效的端口号 (1-65535)', 'err');
    }

    const mapped = profiles
      .filter((p) => p.name !== mysqlDraft.originalName)
      .map((p) => ({
        name: p.name,
        host: p.host,
        port: p.port,
        user: p.user,
        database: p.database,
      }));

    if (mapped.some((p) => p.name === name)) return notify(`档案名称 "${name}" 已存在`, 'err');

    const nextEntry: Record<string, unknown> = {
      name,
      host: mysqlDraft.host.trim() || '127.0.0.1',
      port: portNum,
      user: mysqlDraft.user.trim() || 'root',
      database: mysqlDraft.database.trim() || undefined,
    };
    if (mysqlDraft.clearPassword) nextEntry.password = '';
    else if (mysqlDraft.password.length > 0) nextEntry.password = mysqlDraft.password;
    else if (!mysqlDraft.originalName) nextEntry.password = '';

    const nextDefault =
      !mysqlDefaultProfile || mysqlDefaultProfile === mysqlDraft.originalName
        ? name
        : mysqlDefaultProfile;

    await applyAndSave(
      {
        mysql: {
          enabled: mysqlEnabled,
          binaryPath: mysqlBin.trim() || undefined,
          mysqldumpPath: mysqldumpBin.trim() || undefined,
          defaultProfile: nextDefault,
          profiles: [...mapped, nextEntry],
        },
      },
      `已保存 MySQL 档案 "${name}"`,
    );
    setMysqlModalOpen(false);
  };

  const handleDeleteProfile = async (name: string) => {
    const remaining = profiles
      .filter((p) => p.name !== name)
      .map((p) => ({
        name: p.name,
        host: p.host,
        port: p.port,
        user: p.user,
        database: p.database,
      }));
    const nextDefault =
      mysqlDefaultProfile === name ? (remaining[0]?.name ?? '') : mysqlDefaultProfile;
    await applyAndSave(
      { mysql: { defaultProfile: nextDefault, profiles: remaining } },
      `已删除 MySQL 档案 "${name}"`,
    );
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-sky-500" />
            <h3 className="text-sm font-semibold">MySQL 模块与二进制路径</h3>
          </div>
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={mysqlEnabled}
              onChange={(e) => setMysqlEnabled(e.target.checked)}
            />
            <span>启用 MySQL 工具</span>
          </label>
        </div>

        <div className="grid gap-3 md:grid-cols-3 text-xs">
          <label className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400">mysql 可执行路径</span>
            <input
              type="text"
              value={mysqlBin}
              onChange={(e) => setMysqlBin(e.target.value)}
              placeholder="留空自动探测（如 mysql）"
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400">mysqldump 路径</span>
            <input
              type="text"
              value={mysqldumpBin}
              onChange={(e) => setMysqldumpBin(e.target.value)}
              placeholder="留空自动探测（如 mysqldump）"
              className={`${inputCls} font-mono`}
            />
          </label>
          <div className="space-y-1">
            <span className="block text-slate-500 dark:text-slate-400">默认连接档案</span>
            <Select
              value={mysqlDefaultProfile}
              onChange={setMysqlDefaultProfile}
              placeholder="尚未配置连接档案"
              className="w-full"
              options={profiles.map((p) => ({
                value: p.name,
                label: p.name,
                description: `${p.host}:${p.port}`,
              }))}
            />
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            variant="primary"
            loading={saving}
            onClick={() =>
              void applyAndSave(
                {
                  mysql: {
                    enabled: mysqlEnabled,
                    binaryPath: mysqlBin.trim() || undefined,
                    mysqldumpPath: mysqldumpBin.trim() || undefined,
                    defaultProfile: mysqlDefaultProfile,
                  },
                },
                'MySQL 配置已保存并热更新',
              )
            }
            icon={<Save className="h-3.5 w-3.5" />}
          >
            保存 MySQL 基础设置
          </Button>
        </div>
      </Card>

      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">MySQL 连接档案 ({profiles.length})</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              配置保存在本机 mcp-config.json（已被 .gitignore 忽略），不会提交到 Git 仓库。
            </p>
          </div>
          <Button variant="primary" onClick={openCreate} icon={<Plus className="h-3.5 w-3.5" />}>
            新增连接档案
          </Button>
        </div>

        {profiles.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-400">
            暂未配置任何 MySQL 连接档案，点击右上角「新增连接档案」即可添加本地或远程数据库。
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {profiles.map((p) => {
              const isDefault = p.name === config?.mysql.defaultProfile;
              return (
                <div
                  key={p.name}
                  className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {p.name}
                        </span>
                        {isDefault && <Badge tone="info">默认</Badge>}
                      </div>
                      <Badge tone={p.hasPassword ? 'ok' : 'neutral'}>
                        {p.hasPassword ? '已设密码' : '无密码'}
                      </Badge>
                    </div>
                    <div className="font-mono text-xs text-slate-600 dark:text-slate-300">
                      {p.user}@{p.host}:{p.port}
                      {p.database ? ` / ${p.database}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {!isDefault && (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() =>
                          void applyAndSave(
                            { mysql: { defaultProfile: p.name } },
                            `已将 "${p.name}" 设为默认 MySQL 档案`,
                          )
                        }
                        icon={<Star className="h-3 w-3 text-amber-500" />}
                      >
                        设为默认
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => openEdit(p)}
                      icon={<Edit3 className="h-3 w-3" />}
                    >
                      编辑
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => void handleDeleteProfile(p.name)}
                      icon={<Trash2 className="h-3 w-3 text-rose-500" />}
                    >
                      删除
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <MysqlProfileModal
        open={mysqlModalOpen}
        saving={saving}
        draft={mysqlDraft}
        onChange={setMysqlDraft}
        onClose={() => setMysqlModalOpen(false)}
        onSubmit={(e) => void handleSaveProfile(e)}
      />
    </div>
  );
}
