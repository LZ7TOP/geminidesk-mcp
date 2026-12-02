import React, { useCallback, useEffect, useState } from 'react';
import {
  Database,
  Download,
  GitBranch,
  Layers,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCw,
  Server,
  Square,
  Trash2,
} from 'lucide-react';
import { apiFetch, callTool, confirmDangerous } from '../lib/api';
import { useDebouncedValue } from '../lib/useDebouncedValue';
import type { AppPreset, LaunchdServiceItem, PortListenerItem, SanitizedConfig } from '../types';
import { AntigravityPanel } from '../components/AntigravityPanel';
import {
  Badge,
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  Card,
  inputCls,
  ModalDialog,
  SegmentedTabs,
  Select,
} from '../components/ui';

type OpsTab = 'services' | 'git' | 'mysql' | 'apps' | 'antigravity';
type LaunchdAction = 'kickstart' | 'enable' | 'disable';

const LAUNCHD_ACTION_LABEL: Record<LaunchdAction, string> = {
  kickstart: '重启',
  enable: '启用',
  disable: '停用',
};

export function OpsView({
  config,
  onConfigUpdated,
  notify,
}: {
  config: SanitizedConfig | null;
  onConfigUpdated: (next: SanitizedConfig) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}) {
  const [tab, setTab] = useState<OpsTab>('services');

  // Services & Ports
  const [svcFilter, setSvcFilter] = useState('');
  const svcFilterDebounced = useDebouncedValue(svcFilter);
  const [svcStatus, setSvcStatus] = useState<'all' | 'running' | 'stopped'>('all');
  const [services, setServices] = useState<LaunchdServiceItem[]>([]);
  const [ports, setPorts] = useState<PortListenerItem[]>([]);

  // Git
  const [repoPath, setRepoPath] = useState(config?.git?.defaultRepoPath || '');
  const [gitOutput, setGitOutput] = useState('点击“检查状态”查看 Git 仓库情况。');
  const [commitMsg, setCommitMsg] = useState('');

  // MySQL
  const [mysqlProfile, setMysqlProfile] = useState(config?.mysql?.defaultProfile || '');
  const [mysqlDb, setMysqlDb] = useState('');
  const [mysqlSql, setMysqlSql] = useState('SHOW DATABASES;');
  const [mysqlOutput, setMysqlOutput] = useState('');

  // Apps Presets
  const [appOutput, setAppOutput] = useState('');
  const [newPresetOpen, setNewPresetOpen] = useState(false);
  const [presetForm, setPresetForm] = useState<AppPreset>({
    id: '',
    name: '',
    category: 'Custom',
    description: '',
    command: '',
  });

  // config arrives asynchronously; backfill defaults that depend on it
  useEffect(() => {
    if (!config) return;
    setRepoPath((prev) => prev || config.git.defaultRepoPath || '');
    setMysqlProfile((prev) =>
      config.mysql.profiles.some((p) => p.name === prev)
        ? prev
        : config.mysql.defaultProfile || config.mysql.profiles[0]?.name || '',
    );
  }, [config]);

  const loadServices = useCallback(async () => {
    try {
      const [sRes, pRes] = await Promise.all([
        callTool<{ services?: LaunchdServiceItem[]; rawLines?: string[] }>('services_list_system', {
          filter: svcFilterDebounced.trim() || undefined,
          status: svcStatus,
          limit: 200,
        }),
        callTool<{ ports?: PortListenerItem[] }>('services_list_ports', {
          filter: svcFilterDebounced.trim() || undefined,
        }),
      ]);
      setServices(
        sRes.services ??
          (sRes.rawLines ?? []).map((line) => ({
            label: line,
            pid: null,
            statusCode: null,
            running: false,
          })),
      );
      setPorts(pRes.ports || []);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  }, [notify, svcFilterDebounced, svcStatus]);

  useEffect(() => {
    if (tab === 'services') {
      void loadServices();
    }
  }, [tab, loadServices]);

  const handleControlService = async (label: string, action: LaunchdAction) => {
    const verb = LAUNCHD_ACTION_LABEL[action];
    if (
      !confirmDangerous(
        config?.ui.requireConfirm,
        `确认${verb} launchd 服务「${label}」（${action}）？`,
      )
    ) {
      return;
    }
    try {
      await callTool('services_control_launchd', { label, action });
      notify(`已${verb} ${label}`, 'ok');
      await loadServices();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleKillPid = async (pid: number, label: string) => {
    if (pid <= 1) {
      notify(`PID ${pid} 不允许结束`, 'err');
      return;
    }
    if (
      !confirmDangerous(
        config?.ui.requireConfirm,
        `确认向进程 ${label} (PID ${pid}) 发送 SIGTERM？`,
      )
    ) {
      return;
    }
    try {
      await callTool('services_signal_process', { pid, signal: 'SIGTERM' });
      notify(`已终止进程 PID ${pid}`, 'ok');
      await loadServices();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const runGitAction = async (tool: string, extra: Record<string, unknown> = {}) => {
    try {
      const res = await callTool<Record<string, unknown>>(tool, {
        repoPath: repoPath.trim() || undefined,
        ...extra,
      });
      setGitOutput(JSON.stringify(res, null, 2));
      notify(`${tool} 完成`, 'ok');
    } catch (err) {
      const msg = (err as Error).message;
      setGitOutput(`[错误] ${msg}`);
      notify(msg, 'err');
    }
  };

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
      const outputPath = `/tmp/${mysqlDb.trim()}-${stamp}.sql`;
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

  const handleRunPreset = async (presetId: string) => {
    try {
      const res = await callTool<{ stdout?: string; stderr?: string; exitCode?: number }>(
        'apps_run_preset',
        {
          id: presetId,
        },
      );
      setAppOutput(
        `[Exit ${res.exitCode ?? '-'}]\n${res.stdout || ''}${res.stderr ? `\n[stderr]\n${res.stderr}` : ''}`.trim() ||
          '(无输出)',
      );
      notify(`预设 ${presetId} 执行完成`, res.exitCode === 0 ? 'ok' : 'err');
    } catch (err) {
      const msg = (err as Error).message;
      setAppOutput(`[错误] ${msg}`);
      notify(msg, 'err');
    }
  };

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await callTool('apps_save_preset', {
        action: 'upsert',
        ...presetForm,
        id: presetForm.id.trim() || `custom-${Date.now()}`,
      });
      const cfgRes = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config');
      onConfigUpdated(cfgRes.config);
      setNewPresetOpen(false);
      notify('快捷预设已保存', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleDeletePreset = async (id: string) => {
    if (!confirmDangerous(config?.ui.requireConfirm, `确认删除预设「${id}」？`)) return;
    try {
      await callTool('apps_save_preset', { action: 'delete', id });
      const cfgRes = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config');
      onConfigUpdated(cfgRes.config);
      notify(`已删除预设 ${id}`, 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'services', label: '系统服务与端口', badge: services.length },
            { value: 'git', label: 'Git 快捷管理' },
            { value: 'mysql', label: 'MySQL 数据库', badge: config?.mysql?.profiles?.length ?? 0 },
            { value: 'apps', label: '常用软件预设', badge: config?.apps?.presets?.length ?? 0 },
            { value: 'antigravity', label: 'Antigravity 联动' },
          ]}
        />
      </div>

      {/* Tab 1: Services & Ports */}
      {tab === 'services' && (
        <div className="space-y-4">
          <Card className="p-4 flex flex-wrap items-center gap-2.5">
            <input
              type="search"
              value={svcFilter}
              onChange={(e) => setSvcFilter(e.target.value)}
              placeholder="过滤服务名称、命令或端口号..."
              className={`${inputCls} max-w-xs`}
            />
            <Select
              value={svcStatus}
              onChange={(val) => setSvcStatus(val as 'all' | 'running' | 'stopped')}
              ariaLabel="按服务状态筛选"
              className="w-32"
              options={[
                { value: 'all', label: '全部状态' },
                { value: 'running', label: '仅运行中' },
                { value: 'stopped', label: '已停止' },
              ]}
            />
            <button type="button" onClick={() => void loadServices()} className={btnPrimary}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>刷新</span>
            </button>
          </Card>

          <div className="grid gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-7 overflow-hidden flex flex-col h-[460px]">
              <div className="border-b border-slate-100 dark:border-slate-800 px-4 py-3 flex items-center justify-between">
                <h3 className="text-xs font-semibold flex items-center gap-1.5">
                  <Server className="h-4 w-4 text-indigo-500" />
                  <span>系统守护服务 ({services.length})</span>
                </h3>
              </div>
              <div className="table-scroll flex-1">
                <table className="sticky-table w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Label</th>
                      <th className="px-3 py-2">PID</th>
                      <th className="px-3 py-2">状态</th>
                      <th className="px-3 py-2 text-right">快捷控制</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {services.map((s) => {
                      const running = s.running || Boolean(s.pid);
                      return (
                        <tr
                          key={s.label}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <td
                            className="px-3 py-2 font-mono truncate max-w-[220px]"
                            title={s.label}
                          >
                            {s.label}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums">{s.pid ?? '-'}</td>
                          <td className="px-3 py-2">
                            <Badge tone={running ? 'ok' : 'neutral'}>
                              {running ? '运行中' : '未运行'}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                            {(['kickstart', 'enable', 'disable'] as LaunchdAction[]).map(
                              (action) => (
                                <button
                                  key={action}
                                  type="button"
                                  onClick={() => void handleControlService(s.label, action)}
                                  title={`${LAUNCHD_ACTION_LABEL[action]} (${action})`}
                                  aria-label={`${LAUNCHD_ACTION_LABEL[action]} ${s.label}`}
                                  className={btnGhost}
                                >
                                  {action === 'kickstart' ? (
                                    <RotateCw className="h-3.5 w-3.5 text-indigo-500" />
                                  ) : action === 'enable' ? (
                                    <Power className="h-3.5 w-3.5 text-emerald-500" />
                                  ) : (
                                    <Square className="h-3.5 w-3.5 text-rose-500" />
                                  )}
                                </button>
                              ),
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card className="lg:col-span-5 overflow-hidden flex flex-col h-[460px]">
              <div className="border-b border-slate-100 dark:border-slate-800 px-4 py-3">
                <h3 className="text-xs font-semibold">网络监听端口 ({ports.length})</h3>
              </div>
              <div className="table-scroll flex-1">
                <table className="sticky-table w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">进程</th>
                      <th className="px-3 py-2">PID</th>
                      <th className="px-3 py-2">地址/端口</th>
                      <th className="px-3 py-2 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {ports.map((p, i) => {
                      const endpoint = `${p.protocol ? `${p.protocol} ` : ''}${p.address || '-'}`;
                      return (
                        <tr
                          key={`${p.pid}-${p.address}-${i}`}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <td
                            className="px-3 py-2 font-mono truncate max-w-[160px]"
                            title={p.command}
                          >
                            {p.command}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums">{p.pid || '-'}</td>
                          <td
                            className="px-3 py-2 font-mono text-[11px] truncate max-w-[180px]"
                            title={`${endpoint}${p.state ? ` (${p.state})` : ''} · ${p.user}`}
                          >
                            {endpoint}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => void handleKillPid(p.pid, p.command)}
                              disabled={p.pid <= 1}
                              className="text-xs text-rose-500 hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer disabled:cursor-not-allowed"
                            >
                              结束
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Tab 2: Git */}
      {tab === 'git' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="p-4 lg:col-span-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <GitBranch className="h-4 w-4 text-indigo-500" />
              <span>Git 仓库操作</span>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-500">仓库目录路径</span>
              <input
                type="text"
                value={repoPath}
                onChange={(e) => setRepoPath(e.target.value)}
                placeholder="例如 ~/projects/my-repo"
                className={`${inputCls} font-mono`}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void runGitAction('git_status')}
                className={btnPrimary}
              >
                状态 (Status)
              </button>
              <button
                type="button"
                onClick={() => void runGitAction('git_diff')}
                className={btnSecondary}
              >
                查看 Diff
              </button>
              <button
                type="button"
                onClick={() => void runGitAction('git_log', { limit: 15 })}
                className={btnSecondary}
              >
                提交历史
              </button>
              <button
                type="button"
                onClick={() => void runGitAction('git_sync', { action: 'pull' })}
                className={btnSecondary}
              >
                Pull 拉取
              </button>
            </div>
            <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
              <input
                type="text"
                value={commitMsg}
                onChange={(e) => setCommitMsg(e.target.value)}
                placeholder="输入提交信息（Commit Message）"
                className={inputCls}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!commitMsg.trim()}
                  onClick={() =>
                    void runGitAction('git_commit', { message: commitMsg.trim(), addAll: true })
                  }
                  className={btnPrimary}
                >
                  暂存并提交 (git add -A & commit)
                </button>
                <button
                  type="button"
                  onClick={() => void runGitAction('git_sync', { action: 'push' })}
                  className={btnSecondary}
                >
                  Push 推送
                </button>
              </div>
            </div>
          </Card>

          <Card className="p-4 lg:col-span-7">
            <h3 className="mb-2 text-xs font-semibold">Git 输出结果</h3>
            <pre className="h-96 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200 whitespace-pre-wrap">
              {gitOutput}
            </pre>
          </Card>
        </div>
      )}

      {/* Tab 3: MySQL */}
      {tab === 'mysql' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="p-4 lg:col-span-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Database className="h-4 w-4 text-sky-500" />
              <span>MySQL 查询与导出</span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="space-y-1 text-xs">
                <span className="block text-slate-500">连接配置 Profile</span>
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
              <label className="space-y-1 text-xs">
                <span className="text-slate-500">指定数据库（可选）</span>
                <input
                  type="text"
                  value={mysqlDb}
                  onChange={(e) => setMysqlDb(e.target.value)}
                  placeholder="database name"
                  className={inputCls}
                />
              </label>
            </div>
            <textarea
              rows={5}
              value={mysqlSql}
              onChange={(e) => setMysqlSql(e.target.value)}
              className={`${inputCls} font-mono`}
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
      )}

      {/* Tab 4: Apps Presets */}
      {tab === 'apps' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Layers className="h-4 w-4 text-indigo-500" />
              <span>一键触发本地软件与工具链常用检测/管理指令</span>
            </div>
            <button type="button" onClick={() => setNewPresetOpen(true)} className={btnPrimary}>
              <Plus className="h-3.5 w-3.5" />
              <span>新增快捷预设</span>
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(config?.apps?.presets || []).map((p) => (
              <Card key={p.id} className="p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="info">{p.category}</Badge>
                    <button
                      type="button"
                      onClick={() => void handleDeletePreset(p.id)}
                      className="text-slate-400 hover:text-rose-500 cursor-pointer"
                      title="删除预设"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{p.name}</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{p.description}</p>
                  <pre className="rounded-lg bg-slate-100 dark:bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto">
                    {p.command}
                  </pre>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRunPreset(p.id)}
                  className={btnSecondary}
                >
                  <Play className="h-3.5 w-3.5 text-emerald-500" />
                  <span>一键运行</span>
                </button>
              </Card>
            ))}
          </div>

          {appOutput && (
            <Card className="p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold">最近预设执行输出</h3>
                <button type="button" onClick={() => setAppOutput('')} className={btnGhost}>
                  清空
                </button>
              </div>
              <pre className="max-h-72 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-200 whitespace-pre-wrap">
                {appOutput}
              </pre>
            </Card>
          )}
        </div>
      )}

      {/* Tab 5: Antigravity Bridge */}
      {tab === 'antigravity' && <AntigravityPanel config={config} notify={notify} />}

      {/* Add Preset Modal */}
      <ModalDialog
        open={newPresetOpen}
        onClose={() => setNewPresetOpen(false)}
        title="新增软件快捷预设"
        widthClass="w-[min(92vw,520px)]"
      >
        <form onSubmit={handleSavePreset} className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span>名称</span>
              <input
                type="text"
                required
                value={presetForm.name}
                onChange={(e) => setPresetForm({ ...presetForm, name: e.target.value })}
                placeholder="例如：Nginx 状态检测"
                className={inputCls}
              />
            </label>
            <label className="space-y-1">
              <span>分类</span>
              <input
                type="text"
                required
                value={presetForm.category}
                onChange={(e) => setPresetForm({ ...presetForm, category: e.target.value })}
                className={inputCls}
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span>说明</span>
            <input
              type="text"
              value={presetForm.description}
              onChange={(e) => setPresetForm({ ...presetForm, description: e.target.value })}
              className={inputCls}
            />
          </label>
          <label className="block space-y-1">
            <span>执行命令</span>
            <input
              type="text"
              required
              value={presetForm.command}
              onChange={(e) => setPresetForm({ ...presetForm, command: e.target.value })}
              placeholder="brew services list"
              className={`${inputCls} font-mono`}
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewPresetOpen(false)} className={btnSecondary}>
              取消
            </button>
            <button type="submit" className={btnPrimary}>
              保存预设
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
