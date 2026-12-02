import React, { useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  Edit3,
  FolderCog,
  GitBranch,
  Layers,
  Plus,
  RefreshCw,
  Save,
  Star,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiFetch, callTool } from '../lib/api';
import type { AppPreset, MysqlProfile, SanitizedConfig } from '../types';
import {
  Badge,
  Button,
  Card,
  inputCls,
  ModalDialog,
  SegmentedTabs,
  Select,
} from '../components/ui';

type ConfigTab = 'mysql' | 'git' | 'apps' | 'antigravity' | 'runtime';

interface MysqlProfileDraft {
  originalName: string | null;
  name: string;
  host: string;
  port: string;
  user: string;
  password: string;
  clearPassword: boolean;
  hasPassword: boolean;
  database: string;
}

interface DetectedCliTool {
  name: string;
  installed: boolean;
  path: string | null;
  version: string | null;
}

export function ConfigView({
  config,
  onConfigUpdated,
  notify,
}: {
  config: SanitizedConfig | null;
  onConfigUpdated: (next: SanitizedConfig) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}) {
  const [tab, setTab] = useState<ConfigTab>('mysql');
  const [saving, setSaving] = useState(false);

  // MySQL state
  const [mysqlEnabled, setMysqlEnabled] = useState(true);
  const [mysqlBin, setMysqlBin] = useState('');
  const [mysqldumpBin, setMysqldumpBin] = useState('');
  const [mysqlDefaultProfile, setMysqlDefaultProfile] = useState('');
  const [mysqlModalOpen, setMysqlModalOpen] = useState(false);
  const [mysqlDraft, setMysqlDraft] = useState<MysqlProfileDraft>({
    originalName: null,
    name: '',
    host: '127.0.0.1',
    port: '3306',
    user: 'root',
    password: '',
    clearPassword: false,
    hasPassword: false,
    database: '',
  });

  // Git & CLI detection state
  const [gitEnabled, setGitEnabled] = useState(true);
  const [gitBin, setGitBin] = useState('');
  const [gitDefaultRepo, setGitDefaultRepo] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [detectedTools, setDetectedTools] = useState<DetectedCliTool[]>([]);
  const [desktopAppCount, setDesktopAppCount] = useState<number | null>(null);

  // Apps presets state
  const [appsEnabled, setAppsEnabled] = useState(true);
  const [presetModalOpen, setPresetModalOpen] = useState(false);
  const [presetEditingId, setPresetEditingId] = useState<string | null>(null);
  const [presetDraft, setPresetDraft] = useState<AppPreset>({
    id: '',
    name: '',
    category: '自定义',
    description: '',
    command: '',
    cwd: '',
  });

  // Runtime (Terminal / Filesystem / Audit) state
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

  // Antigravity state
  const [agyEnabled, setAgyEnabled] = useState(true);
  const [agyBin, setAgyBin] = useState('agy');
  const [agyWorkspace, setAgyWorkspace] = useState('');
  const [agyTimeoutSec, setAgyTimeoutSec] = useState('300');
  const [agyAutoApprove, setAgyAutoApprove] = useState(true);
  const [agySandbox, setAgySandbox] = useState(false);

  useEffect(() => {
    if (!config) return;
    setMysqlEnabled(config.mysql.enabled);
    setMysqlBin(config.mysql.binaryPath || '');
    setMysqldumpBin(config.mysql.mysqldumpPath || '');
    setMysqlDefaultProfile(config.mysql.defaultProfile || '');

    setGitEnabled(config.git.enabled);
    setGitBin(config.git.binaryPath || '');
    setGitDefaultRepo(config.git.defaultRepoPath || '');

    setAppsEnabled(config.apps.enabled);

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

    if (config.antigravity) {
      setAgyEnabled(config.antigravity.enabled);
      setAgyBin(config.antigravity.binaryPath || 'agy');
      setAgyWorkspace(config.antigravity.defaultWorkspace || '');
      setAgyTimeoutSec(String(config.antigravity.defaultTimeoutSec));
      setAgyAutoApprove(config.antigravity.autoApprovePermissions);
      setAgySandbox(config.antigravity.sandbox);
    }
  }, [config]);

  const applyAndSave = async (patch: Record<string, unknown>, successMsg: string) => {
    setSaving(true);
    try {
      const res = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      await apiFetch('/api/config/save', { method: 'POST', body: '{}' });
      onConfigUpdated(res.config);
      notify(successMsg, 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setSaving(false);
    }
  };

  // MySQL handlers
  const openCreateMysqlProfile = () => {
    setMysqlDraft({
      originalName: null,
      name: '',
      host: '127.0.0.1',
      port: '3306',
      user: 'root',
      password: '',
      clearPassword: false,
      hasPassword: false,
      database: '',
    });
    setMysqlModalOpen(true);
  };

  const openEditMysqlProfile = (p: MysqlProfile) => {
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

  const handleSaveMysqlProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = mysqlDraft.name.trim();
    if (!name) {
      notify('请输入配置档案名称', 'err');
      return;
    }
    const portNum = Number(mysqlDraft.port);
    if (!Number.isInteger(portNum) || portNum <= 0 || portNum > 65535) {
      notify('请输入有效的端口号 (1-65535)', 'err');
      return;
    }

    const existing = config?.mysql.profiles || [];
    const mapped = existing
      .filter((p) => p.name !== mysqlDraft.originalName)
      .map((p) => ({
        name: p.name,
        host: p.host,
        port: p.port,
        user: p.user,
        database: p.database,
        // Omit password so server preserves existing password
      }));

    if (mapped.some((p) => p.name === name)) {
      notify(`档案名称 "${name}" 已存在`, 'err');
      return;
    }

    const nextEntry: Record<string, unknown> = {
      name,
      host: mysqlDraft.host.trim() || '127.0.0.1',
      port: portNum,
      user: mysqlDraft.user.trim() || 'root',
      database: mysqlDraft.database.trim() || undefined,
    };

    if (mysqlDraft.clearPassword) {
      nextEntry.password = '';
    } else if (mysqlDraft.password.length > 0) {
      nextEntry.password = mysqlDraft.password;
    } else if (!mysqlDraft.originalName) {
      nextEntry.password = '';
    }

    const nextProfiles = [...mapped, nextEntry];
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
          profiles: nextProfiles,
        },
      },
      `已保存 MySQL 档案 "${name}"`,
    );
    setMysqlModalOpen(false);
  };

  const handleDeleteMysqlProfile = async (name: string) => {
    const existing = config?.mysql.profiles || [];
    const remaining = existing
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
      {
        mysql: {
          defaultProfile: nextDefault,
          profiles: remaining,
        },
      },
      `已删除 MySQL 档案 "${name}"`,
    );
  };

  const handleSaveMysqlGeneral = async () => {
    await applyAndSave(
      {
        mysql: {
          enabled: mysqlEnabled,
          binaryPath: mysqlBin.trim() || undefined,
          mysqldumpPath: mysqldumpBin.trim() || undefined,
          defaultProfile: mysqlDefaultProfile,
        },
      },
      'MySQL 配置已保存并热更新',
    );
  };

  // Git & Tool detect handlers
  const handleSaveGit = async () => {
    await applyAndSave(
      {
        git: {
          enabled: gitEnabled,
          binaryPath: gitBin.trim() || undefined,
          defaultRepoPath: gitDefaultRepo.trim() || undefined,
        },
      },
      'Git 配置已保存并热更新',
    );
  };

  const handleDetectTools = async () => {
    setDetecting(true);
    try {
      const res = await callTool<{ cliTools?: DetectedCliTool[]; desktopApps?: string[] }>(
        'apps_detect_installed',
        { includeMacApps: true },
      );
      setDetectedTools(res.cliTools || []);
      setDesktopAppCount(res.desktopApps?.length ?? 0);
      notify(`已完成本机工具探测（共检查 ${res.cliTools?.length ?? 0} 项）`, 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setDetecting(false);
    }
  };

  // App Presets handlers
  const openCreatePreset = () => {
    setPresetEditingId(null);
    setPresetDraft({
      id: '',
      name: '',
      category: '自定义',
      description: '',
      command: '',
      cwd: '',
    });
    setPresetModalOpen(true);
  };

  const openEditPreset = (preset: AppPreset) => {
    setPresetEditingId(preset.id);
    setPresetDraft({
      id: preset.id,
      name: preset.name,
      category: preset.category,
      description: preset.description,
      command: preset.command,
      cwd: preset.cwd || '',
    });
    setPresetModalOpen(true);
  };

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetDraft.id.trim() || !presetDraft.name.trim() || !presetDraft.command.trim()) {
      notify('ID、名称和执行命令为必填项', 'err');
      return;
    }
    const existing = config?.apps.presets || [];
    const entry: AppPreset = {
      id: presetDraft.id.trim(),
      name: presetDraft.name.trim(),
      category: presetDraft.category.trim() || '自定义',
      description: presetDraft.description.trim(),
      command: presetDraft.command.trim(),
      cwd: presetDraft.cwd?.trim() || undefined,
    };
    const nextPresets = [
      ...existing.filter((p) => p.id !== presetEditingId && p.id !== entry.id),
      entry,
    ];
    await applyAndSave(
      { apps: { enabled: appsEnabled, presets: nextPresets } },
      `已保存快捷预设 "${entry.name}"`,
    );
    setPresetModalOpen(false);
  };

  const handleDeletePreset = async (id: string) => {
    const existing = config?.apps.presets || [];
    const nextPresets = existing.filter((p) => p.id !== id);
    await applyAndSave({ apps: { presets: nextPresets } }, `已删除快捷预设 "${id}"`);
  };

  // Runtime handlers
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

  const profiles = config?.mysql.profiles || [];
  const presets = config?.apps.presets || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'mysql', label: 'MySQL 数据库', badge: profiles.length },
            { value: 'git', label: 'Git 与本机工具' },
            { value: 'apps', label: '软件快捷预设', badge: presets.length },
            { value: 'antigravity', label: 'Antigravity' },
            { value: 'runtime', label: '终端 / 文件 / 审计' },
          ]}
        />
        {config?.configFilePath && (
          <Badge tone="neutral" className="font-mono max-w-full truncate">
            配置文件：{config.configFilePath}
          </Badge>
        )}
      </div>

      {/* Tab 1: MySQL */}
      {tab === 'mysql' && (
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
                onClick={() => void handleSaveMysqlGeneral()}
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
              <Button
                variant="primary"
                onClick={openCreateMysqlProfile}
                icon={<Plus className="h-3.5 w-3.5" />}
              >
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
                          onClick={() => openEditMysqlProfile(p)}
                          icon={<Edit3 className="h-3 w-3" />}
                        >
                          编辑
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => void handleDeleteMysqlProfile(p.name)}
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
        </div>
      )}

      {/* Tab 2: Git & Local Tool Detection */}
      {tab === 'git' && (
        <div className="space-y-4">
          <Card className="p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-orange-500" />
                <h3 className="text-sm font-semibold">Git 仓库与可执行路径</h3>
              </div>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={gitEnabled}
                  onChange={(e) => setGitEnabled(e.target.checked)}
                />
                <span>启用 Git 工具</span>
              </label>
            </div>
            <div className="grid gap-3 md:grid-cols-2 text-xs">
              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">git 可执行路径</span>
                <input
                  type="text"
                  value={gitBin}
                  onChange={(e) => setGitBin(e.target.value)}
                  placeholder="留空自动探测（如 git）"
                  className={`${inputCls} font-mono`}
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">默认仓库路径</span>
                <input
                  type="text"
                  value={gitDefaultRepo}
                  onChange={(e) => setGitDefaultRepo(e.target.value)}
                  placeholder="例如 ~/projects/my-repo 或 C:\workspace"
                  className={`${inputCls} font-mono`}
                />
              </label>
            </div>
            <div className="flex justify-end">
              <Button
                variant="primary"
                loading={saving}
                onClick={() => void handleSaveGit()}
                icon={<Save className="h-3.5 w-3.5" />}
              >
                保存 Git 配置
              </Button>
            </div>
          </Card>

          <Card className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-indigo-500" />
                  <span>本机开发工具探测</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  自动检测 Git、MySQL、Redis、Docker、Node、Python、ripgrep、cloudflared
                  等工具的安装路径与版本。
                </p>
              </div>
              <Button
                variant="secondary"
                loading={detecting}
                onClick={() => void handleDetectTools()}
                icon={<RefreshCw className="h-3.5 w-3.5" />}
              >
                立即探测本机工具
              </Button>
            </div>

            {detectedTools.length > 0 && (
              <div className="space-y-2.5">
                {desktopAppCount !== null && (
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    已扫描到本机桌面应用：{desktopAppCount} 个
                  </div>
                )}
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {detectedTools.map((t) => (
                    <div
                      key={t.name}
                      className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">
                          {t.name}
                        </span>
                        <Badge tone={t.installed ? 'ok' : 'neutral'}>
                          {t.installed ? (
                            <>
                              <CheckCircle2 className="h-3 w-3" />
                              <span>已安装</span>
                            </>
                          ) : (
                            <>
                              <XCircle className="h-3 w-3" />
                              <span>未安装</span>
                            </>
                          )}
                        </Badge>
                      </div>
                      {t.path && (
                        <div
                          className="font-mono text-[11px] text-slate-500 truncate"
                          title={t.path}
                        >
                          {t.path}
                        </div>
                      )}
                      {t.version && (
                        <div
                          className="text-[11px] text-slate-500 dark:text-slate-400 truncate"
                          title={t.version}
                        >
                          {t.version}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Tab 3: Software Presets */}
      {tab === 'apps' && (
        <Card className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Layers className="h-4 w-4 text-violet-500" />
                <span>常用软件快捷命令预设 ({presets.length})</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                可自由增删针对 Redis、Docker、Nginx、Python、本地脚本等常用软件的一键命令，AI
                与控制台均可直接调用。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={appsEnabled}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setAppsEnabled(next);
                    void applyAndSave(
                      { apps: { enabled: next } },
                      `快捷预设模块已${next ? '开启' : '关闭'}`,
                    );
                  }}
                />
                <span>启用模块</span>
              </label>
              <Button
                variant="primary"
                onClick={openCreatePreset}
                icon={<Plus className="h-3.5 w-3.5" />}
              >
                新增软件预设
              </Button>
            </div>
          </div>

          {presets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-400">
              当前暂无软件预设，点击右上角「新增软件预设」自定义常用命令。
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {presets.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-xs text-slate-900 dark:text-white">
                        {p.name}
                      </span>
                      <Badge tone="info">{p.category}</Badge>
                    </div>
                    {p.description && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {p.description}
                      </p>
                    )}
                    <div className="rounded-lg bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 break-all">
                      {p.command}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="font-mono text-[10px] text-slate-400">ID: {p.id}</span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => openEditPreset(p)}
                        icon={<Edit3 className="h-3 w-3" />}
                      >
                        编辑
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => void handleDeletePreset(p.id)}
                        icon={<Trash2 className="h-3 w-3 text-rose-500" />}
                      >
                        删除
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Tab 3.5: Antigravity */}
      {tab === 'antigravity' && (
        <Card className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Bot className="h-4 w-4 text-indigo-500" />
                <span>Antigravity CLI 联动配置</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                配置本机 agy CLI 路径、默认工作区与自动权限策略，供网页端 Gemini 指挥 Antigravity
                模型执行和修改代码。
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={agyEnabled}
                onChange={(e) => setAgyEnabled(e.target.checked)}
              />
              <span>启用 Antigravity 联动</span>
            </label>
          </div>

          <div className="grid gap-3 md:grid-cols-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">agy 可执行路径</span>
              <input
                type="text"
                value={agyBin}
                onChange={(e) => setAgyBin(e.target.value)}
                placeholder="agy（自动探测 ~/.local/bin/agy）"
                className={`${inputCls} font-mono`}
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">默认代码工作区</span>
              <input
                type="text"
                value={agyWorkspace}
                onChange={(e) => setAgyWorkspace(e.target.value)}
                placeholder="留空使用终端默认目录"
                className={`${inputCls} font-mono`}
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">默认超时时间 (秒)</span>
              <input
                type="number"
                min={15}
                max={1800}
                value={agyTimeoutSec}
                onChange={(e) => setAgyTimeoutSec(e.target.value)}
                className={`${inputCls} font-mono`}
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-5 text-xs text-slate-600 dark:text-slate-300">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={agyAutoApprove}
                onChange={(e) => setAgyAutoApprove(e.target.checked)}
              />
              <span>自动批准工具权限（--dangerously-skip-permissions，无头模式推荐开启）</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={agySandbox}
                onChange={(e) => setAgySandbox(e.target.checked)}
              />
              <span>启用终端受限沙箱（--sandbox）</span>
            </label>
          </div>

          <div className="flex justify-end">
            <Button
              variant="primary"
              loading={saving}
              onClick={() =>
                void applyAndSave(
                  {
                    antigravity: {
                      enabled: agyEnabled,
                      binaryPath: agyBin.trim() || 'agy',
                      defaultWorkspace: agyWorkspace.trim() || undefined,
                      defaultTimeoutSec: Math.min(1800, Math.max(15, Number(agyTimeoutSec) || 300)),
                      autoApprovePermissions: agyAutoApprove,
                      sandbox: agySandbox,
                    },
                  },
                  'Antigravity 联动配置已保存并热更新',
                )
              }
              icon={<Save className="h-3.5 w-3.5" />}
            >
              保存 Antigravity 配置
            </Button>
          </div>
        </Card>
      )}

      {/* Tab 4: Terminal, Filesystem & Audit Runtime Config */}
      {tab === 'runtime' && (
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
                  <label
                    key={item.label}
                    className="inline-flex items-center gap-1.5 cursor-pointer"
                  >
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
      )}

      {/* Config File Documentation Card */}
      <Card className="p-4 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            配置文件与热更新说明
          </h3>
          <Badge tone="ok">自动热重载 (~1s)</Badge>
        </div>
        <div className="grid gap-2.5 md:grid-cols-3 text-slate-600 dark:text-slate-300">
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-1">
            <div className="font-semibold text-slate-800 dark:text-slate-100">加载优先级</div>
            <p className="leading-relaxed text-[11px] text-slate-500 dark:text-slate-400">
              CLI 参数 &gt; 环境变量（MCP_* / MYSQL_*）&gt; 本地配置文件（mcp-config.json）&gt;
              系统默认值。
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-1">
            <div className="font-semibold text-slate-800 dark:text-slate-100">查找顺序与同步</div>
            <p className="leading-relaxed text-[11px] text-slate-500 dark:text-slate-400">
              按 --config → MCP_CONFIG_PATH → ./mcp-config.json →
              ~/.local-system-mcp/mcp-config.json 顺序加载；保存后所有运行中的 stdio/HTTP
              进程自动热重载。
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-1">
            <div className="font-semibold text-slate-800 dark:text-slate-100">开源防泄漏保护</div>
            <p className="leading-relaxed text-[11px] text-slate-500 dark:text-slate-400">
              mcp-config.json 与审计日志均已加入 .gitignore，你的数据库密码、路径白名单与鉴权 Token
              仅存于本机，不会随 Git 提交泄漏。
            </p>
          </div>
        </div>
      </Card>

      {/* Modal: Add / Edit MySQL Profile */}
      <ModalDialog
        open={mysqlModalOpen}
        onClose={() => setMysqlModalOpen(false)}
        title={
          mysqlDraft.originalName
            ? `编辑 MySQL 档案: ${mysqlDraft.originalName}`
            : '新增 MySQL 连接档案'
        }
        widthClass="w-[min(92vw,520px)]"
        footer={
          <>
            <Button variant="secondary" onClick={() => setMysqlModalOpen(false)}>
              取消
            </Button>
            <Button variant="primary" loading={saving} type="submit" form="mysql-profile-form">
              保存档案
            </Button>
          </>
        }
      >
        <form
          id="mysql-profile-form"
          onSubmit={(e) => void handleSaveMysqlProfile(e)}
          className="space-y-3 text-xs"
        >
          <label className="block space-y-1">
            <span>档案名称 *</span>
            <input
              type="text"
              value={mysqlDraft.name}
              onChange={(e) => setMysqlDraft((d) => ({ ...d, name: e.target.value }))}
              placeholder="如 local / dev / staging"
              className={`${inputCls} font-mono`}
              required
            />
          </label>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <label className="sm:col-span-2 space-y-1">
              <span>主机地址 Host</span>
              <input
                type="text"
                value={mysqlDraft.host}
                onChange={(e) => setMysqlDraft((d) => ({ ...d, host: e.target.value }))}
                placeholder="127.0.0.1"
                className={`${inputCls} font-mono`}
              />
            </label>
            <label className="space-y-1">
              <span>端口 Port</span>
              <input
                type="number"
                value={mysqlDraft.port}
                onChange={(e) => setMysqlDraft((d) => ({ ...d, port: e.target.value }))}
                placeholder="3306"
                className={`${inputCls} font-mono`}
              />
            </label>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="space-y-1">
              <span>用户名 User</span>
              <input
                type="text"
                value={mysqlDraft.user}
                onChange={(e) => setMysqlDraft((d) => ({ ...d, user: e.target.value }))}
                placeholder="root"
                className={`${inputCls} font-mono`}
              />
            </label>
            <label className="space-y-1">
              <span>默认数据库（可选）</span>
              <input
                type="text"
                value={mysqlDraft.database}
                onChange={(e) => setMysqlDraft((d) => ({ ...d, database: e.target.value }))}
                placeholder="留空不限定"
                className={`${inputCls} font-mono`}
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span>密码 Password{mysqlDraft.hasPassword ? '（留空保持原密码不变）' : ''}</span>
            <input
              type="password"
              value={mysqlDraft.password}
              disabled={mysqlDraft.clearPassword}
              onChange={(e) => setMysqlDraft((d) => ({ ...d, password: e.target.value }))}
              placeholder={mysqlDraft.hasPassword ? '••••••••（留空不修改）' : '可选'}
              className={`${inputCls} font-mono`}
            />
          </label>
          {mysqlDraft.hasPassword && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-500 cursor-pointer">
              <input
                type="checkbox"
                checked={mysqlDraft.clearPassword}
                onChange={(e) =>
                  setMysqlDraft((d) => ({ ...d, clearPassword: e.target.checked, password: '' }))
                }
              />
              <span>清空已有密码</span>
            </label>
          )}
        </form>
      </ModalDialog>

      {/* Modal: Add / Edit App Preset */}
      <ModalDialog
        open={presetModalOpen}
        onClose={() => setPresetModalOpen(false)}
        title={presetEditingId ? `编辑软件预设: ${presetEditingId}` : '新增软件快捷预设'}
        widthClass="w-[min(92vw,540px)]"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPresetModalOpen(false)}>
              取消
            </Button>
            <Button variant="primary" loading={saving} type="submit" form="app-preset-form">
              保存预设
            </Button>
          </>
        }
      >
        <form
          id="app-preset-form"
          onSubmit={(e) => void handleSavePreset(e)}
          className="space-y-3 text-xs"
        >
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="space-y-1">
              <span>唯一 ID *</span>
              <input
                type="text"
                value={presetDraft.id}
                onChange={(e) => setPresetDraft((d) => ({ ...d, id: e.target.value }))}
                placeholder="如 redis-ping"
                className={`${inputCls} font-mono`}
                required
              />
            </label>
            <label className="space-y-1">
              <span>分类</span>
              <input
                type="text"
                value={presetDraft.category}
                onChange={(e) => setPresetDraft((d) => ({ ...d, category: e.target.value }))}
                placeholder="如 Redis / Docker / 自定义"
                className={inputCls}
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span>展示名称 *</span>
            <input
              type="text"
              value={presetDraft.name}
              onChange={(e) => setPresetDraft((d) => ({ ...d, name: e.target.value }))}
              placeholder="如 检查 Redis 状态"
              className={inputCls}
              required
            />
          </label>
          <label className="block space-y-1">
            <span>执行命令 *</span>
            <input
              type="text"
              value={presetDraft.command}
              onChange={(e) => setPresetDraft((d) => ({ ...d, command: e.target.value }))}
              placeholder="如 redis-cli ping && redis-cli dbsize"
              className={`${inputCls} font-mono`}
              required
            />
          </label>
          <label className="block space-y-1">
            <span>固定工作目录（可选）</span>
            <input
              type="text"
              value={presetDraft.cwd || ''}
              onChange={(e) => setPresetDraft((d) => ({ ...d, cwd: e.target.value }))}
              placeholder="留空使用终端默认目录"
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="block space-y-1">
            <span>功能说明（可选）</span>
            <input
              type="text"
              value={presetDraft.description}
              onChange={(e) => setPresetDraft((d) => ({ ...d, description: e.target.value }))}
              placeholder="简短描述该快捷命令的用途"
              className={inputCls}
            />
          </label>
        </form>
      </ModalDialog>
    </div>
  );
}
