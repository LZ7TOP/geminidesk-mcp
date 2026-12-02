import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  CircleX,
  Cloud,
  Cpu,
  Database,
  FileCode2,
  FolderOpen,
  GitBranch,
  HardDrive,
  Layers,
  Loader2,
  Power,
  PowerOff,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { apiFetch, callTool, formatBytes, formatUptime } from '../lib/api';
import type {
  AuditEntry,
  CloudGeminiInfo,
  DaemonStatus,
  DiskUsageResult,
  EnvInfo,
  QuickStartStep,
  RuntimeLogEntry,
  SanitizedConfig,
  TunnelStatus,
  ViewKey,
} from '../types';
import {
  AuditDetailModal,
  Badge,
  BrandLogo,
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  Card,
  CopyBox,
} from '../components/ui';

export function OverviewView({
  config,
  envInfo,
  toolCount,
  liveLogs,
  onJumpView,
  onConfigUpdated,
  onQuickStart,
  onQuickStop,
  quickBusy,
  lastQuickSteps,
  notify,
}: {
  config: SanitizedConfig | null;
  envInfo: EnvInfo | null;
  toolCount: number;
  liveLogs: RuntimeLogEntry[];
  onJumpView: (view: ViewKey) => void;
  onConfigUpdated: (next: SanitizedConfig) => void;
  onQuickStart: () => Promise<void>;
  onQuickStop: () => Promise<void>;
  quickBusy: 'start' | 'stop' | null;
  lastQuickSteps: QuickStartStep[];
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}) {
  const [daemon, setDaemon] = useState<DaemonStatus | null>(null);
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(null);
  const [cloudGemini, setCloudGemini] = useState<CloudGeminiInfo | null>(null);
  const [recentAudit, setRecentAudit] = useState<AuditEntry[]>([]);
  const [selectedAudit, setSelectedAudit] = useState<AuditEntry | null>(null);
  const [diskInfo, setDiskInfo] = useState<DiskUsageResult['partition'] | null>(null);
  const [busyDaemon, setBusyDaemon] = useState(false);

  const loadOverviewData = useCallback(async () => {
    try {
      const [dRes, tRes, eRes, aRes] = await Promise.all([
        apiFetch<{ ok: true; daemon: DaemonStatus }>('/api/daemon/status'),
        apiFetch<{ ok: true; tunnel: TunnelStatus }>('/api/tunnel/status'),
        apiFetch<{ ok: true; cloudGemini: CloudGeminiInfo }>('/api/export-client-config'),
        apiFetch<{ ok: true; entries: AuditEntry[] }>('/api/audit?limit=6'),
      ]);
      setDaemon(dRes.daemon);
      setTunnel(tRes.tunnel);
      setCloudGemini(eRes.cloudGemini);
      setRecentAudit(aRes.entries || []);

      const diskTarget = config?.allowedRoots?.[0] || '.';
      const disk = await callTool<DiskUsageResult>('fs_disk_usage', { path: diskTarget }).catch(
        () => null,
      );
      if (disk?.partition) {
        setDiskInfo(disk.partition);
      }
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  }, [notify]);

  useEffect(() => {
    void loadOverviewData();
  }, [loadOverviewData, quickBusy]);

  const toggleCapability = async (key: 'terminal' | 'services' | 'git' | 'mysql' | 'apps') => {
    if (!config) return;
    const current = config[key].enabled;
    try {
      const res = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config', {
        method: 'PUT',
        body: JSON.stringify({ [key]: { enabled: !current } }),
      });
      await apiFetch('/api/config/save', { method: 'POST', body: '{}' });
      onConfigUpdated(res.config);
      notify(`${key} 模块已${!current ? '开启' : '关闭'}`, 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleRestartDaemon = async () => {
    setBusyDaemon(true);
    try {
      const res = await apiFetch<{ ok: true; daemon: DaemonStatus }>('/api/daemon/restart', {
        method: 'POST',
        body: '{}',
      });
      setDaemon(res.daemon);
      notify('后台守护服务已重启', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusyDaemon(false);
    }
  };

  const memTotal = envInfo?.memory.totalBytes ?? 0;
  const memFree = envInfo?.memory.freeBytes ?? 0;
  const memUsed = Math.max(0, memTotal - memFree);
  const memPct = memTotal > 0 ? Math.round((memUsed / memTotal) * 100) : 0;
  const cpuLoad = envInfo?.loadAvg?.[0] ?? 0;
  const cpuPct = envInfo?.cpus ? Math.min(100, Math.round((cpuLoad / envInfo.cpus) * 100)) : 0;
  const diskPct = diskInfo?.usedPercent ?? 0;

  return (
    <div className="space-y-5">
      {/* Global One-Click Control Center */}
      <Card className="overflow-hidden border-indigo-500/25 bg-gradient-to-br from-indigo-500/[0.06] via-white to-sky-500/[0.05] dark:from-indigo-500/[0.12] dark:via-slate-900 dark:to-sky-500/[0.08] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  tunnel?.running && tunnel.publicUrl && tunnel.connected !== false
                    ? 'ok'
                    : tunnel?.running
                      ? 'warn'
                      : 'info'
                }
              >
                <Cloud className="h-3.5 w-3.5" />
                {tunnel?.running && tunnel.publicUrl
                  ? tunnel.connected === false
                    ? '隧道注册边缘节点中...'
                    : '公网 Cloud MCP 在线'
                  : '仅本机 HTTP 在线'}
              </Badge>
              <Badge tone={daemon?.running ? 'ok' : 'warn'}>
                <Server className="h-3.5 w-3.5" />
                {daemon?.running ? `守护进程运行中 (PID ${daemon.pid ?? '-'})` : '守护进程未运行'}
              </Badge>
              <Badge tone={config?.http.hasAuthToken ? 'ok' : 'warn'}>
                <ShieldCheck className="h-3.5 w-3.5" />
                {config?.http.hasAuthToken ? 'Token 鉴权已开启' : '未设置 Token'}
              </Badge>
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              一键总控中心：秒级连通网页端 Gemini 与本地 MCP 服务
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              点击「一键启动」自动完成密钥生成、隧道拉起与双协议自检；点击「一键关闭」立刻断开公网暴露并中止活跃任务。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void onQuickStart()}
              disabled={quickBusy !== null}
              className={`${btnPrimary} px-4 py-2.5 text-sm shadow-indigo-500/20 shadow-md`}
            >
              {quickBusy === 'start' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Power className="h-4 w-4" />
              )}
              <span>{quickBusy === 'start' ? '正在一键启动...' : '一键启动全部'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onQuickStop()}
              disabled={quickBusy !== null}
              className={`${btnDanger} px-4 py-2.5 text-sm`}
            >
              {quickBusy === 'stop' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <PowerOff className="h-4 w-4" />
              )}
              <span>{quickBusy === 'stop' ? '正在关闭...' : '一键关闭公网与任务'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRestartDaemon()}
              disabled={busyDaemon}
              className={btnSecondary}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyDaemon ? 'animate-spin' : ''}`} />
              <span>重启守护</span>
            </button>
          </div>
        </div>

        {(lastQuickSteps.length > 0 || cloudGemini?.hasPublicHttps) && (
          <div className="mt-4 grid gap-4 border-t border-slate-200/70 dark:border-slate-800 pt-4 lg:grid-cols-2">
            {lastQuickSteps.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  最近一键编排流水线
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {lastQuickSteps.map((step) => (
                    <div
                      key={step.key}
                      className="flex items-start gap-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-950/60 p-2.5"
                    >
                      {step.ok ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                      ) : (
                        <CircleX className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                          {step.label}
                        </div>
                        <div
                          className="truncate text-[11px] text-slate-500 dark:text-slate-400"
                          title={step.detail}
                        >
                          {step.detail}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {cloudGemini && (
              <div className="space-y-2">
                <CopyBox
                  label={
                    cloudGemini.hasPublicHttps
                      ? '网页端 Gemini 接入 URL（已含认证 Token，可直接粘贴绑定）'
                      : '当前本机 MCP URL（点击上方「一键启动全部」可自动分配 HTTPS 公网地址）'
                  }
                  value={cloudGemini.streamableUrlWithToken || cloudGemini.streamableUrl}
                  onCopied={() => notify('已复制接入 URL', 'ok')}
                />
              </div>
            )}
          </div>
        )}
      </Card>

      {/* KPI Metrics Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>主机与 CPU 负载</span>
            <Cpu className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <div className="text-xl font-semibold text-slate-900 dark:text-white truncate">
              {envInfo?.hostname || '-'}
            </div>
            <span className="text-xs font-mono text-indigo-600 dark:text-indigo-400">
              {cpuPct}%
            </span>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-indigo-500 transition-all"
              style={{ width: `${cpuPct}%` }}
            />
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {envInfo
              ? `${envInfo.cpus} 核心 · Load ${cpuLoad.toFixed(2)} · 运行 ${formatUptime(envInfo.uptimeSeconds)}`
              : '-'}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>内存占用</span>
            <Activity className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <div className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {memTotal ? `${memPct}%` : '-'}
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {memTotal ? `${formatBytes(memUsed)} / ${formatBytes(memTotal)}` : '-'}
            </span>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${memPct}%` }}
            />
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            可用内存 {formatBytes(memFree)}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>系统磁盘</span>
            <HardDrive className="h-4 w-4 text-sky-500" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <div className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {diskInfo ? `${diskPct}%` : '-'}
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              可用 {formatBytes(diskInfo?.availableBytes)}
            </span>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-sky-500 transition-all"
              style={{ width: `${diskPct}%` }}
            />
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            总容量 {formatBytes(diskInfo?.totalBytes)}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>权限与能力目录</span>
            <Layers className="h-4 w-4 text-violet-500" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <div className="text-xl font-semibold text-slate-900 dark:text-white">
              {config?.accessMode === 'full' ? '完全开放' : '白名单受限'}
            </div>
            <Badge tone="info">{toolCount} 个 MCP 工具</Badge>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 truncate">
            监听 {config ? `${config.http.host}:${config.http.port}${config.http.path}` : '-'}
          </div>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => onJumpView('settings')}
              className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              调整权限与配置
            </button>
          </div>
        </Card>
      </div>

      {/* Capability One-Click Toggles & Workspaces */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="p-4 lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              核心能力开关与工作区直达（点击开关实时生效）
            </h3>
            <button type="button" onClick={() => onJumpView('files')} className={btnGhost}>
              <span>进入工作区</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {[
              {
                key: 'terminal' as const,
                title: '流式终端执行',
                enabled: config?.terminal.enabled ?? false,
                icon: Terminal,
                jump: 'terminal' as ViewKey,
              },
              {
                key: 'services' as const,
                title: '系统服务与端口',
                enabled: config?.services.enabled ?? false,
                icon: Server,
                jump: 'ops' as ViewKey,
              },
              {
                key: 'git' as const,
                title: 'Git 快捷管理',
                enabled: config?.git.enabled ?? false,
                icon: GitBranch,
                jump: 'ops' as ViewKey,
              },
              {
                key: 'mysql' as const,
                title: 'MySQL 数据库',
                enabled: config?.mysql.enabled ?? false,
                icon: Database,
                jump: 'ops' as ViewKey,
              },
              {
                key: 'apps' as const,
                title: '常用软件预设',
                enabled: config?.apps.enabled ?? false,
                icon: Layers,
                jump: 'ops' as ViewKey,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 px-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onJumpView(item.jump)}
                    className="flex items-center gap-2.5 text-left min-w-0 hover:text-indigo-500"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                      {item.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.enabled}
                    onClick={() => void toggleCapability(item.key)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      item.enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        item.enabled ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => onJumpView('files')}
              className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 px-3 py-2.5 text-left hover:border-indigo-400/50 cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                <FolderOpen className="h-4 w-4 text-indigo-500" />
                <span>双栏文件与代码行号检索</span>
              </span>
              <Badge tone="ok">就绪</Badge>
            </button>
          </div>
        </Card>

        {/* Live Logs & Recent Activity */}
        <Card className="p-4 lg:col-span-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <FileCode2 className="h-4 w-4 text-indigo-500" />
              <span>实时运行日志预览</span>
            </h3>
            <button type="button" onClick={() => onJumpView('logs')} className={btnGhost}>
              <span>全部日志 ({liveLogs.length})</span>
            </button>
          </div>

          <div className="h-44 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
            {liveLogs.length === 0 ? (
              <div className="text-slate-500">等待服务输出日志...</div>
            ) : (
              liveLogs.slice(-12).map((entry) => (
                <div
                  key={entry.id}
                  className={
                    entry.level === 'error'
                      ? 'text-rose-400'
                      : entry.level === 'warn'
                        ? 'text-amber-300'
                        : 'text-slate-300'
                  }
                >
                  {entry.line}
                </div>
              ))
            )}
          </div>

          {recentAudit.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span>近期审计：</span>
              {recentAudit.slice(0, 3).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setSelectedAudit(a)}
                  title="点击查看审计详情"
                  className="rounded-full transition hover:opacity-85 active:scale-95 cursor-pointer"
                >
                  <Badge tone={a.success ? 'neutral' : 'err'}>{a.action}</Badge>
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Project Intro Card */}
      <Card className="p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <BrandLogo className="h-10 w-10 shrink-0 drop-shadow-xs" />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                GeminiDesk MCP
              </h3>
              <Badge tone="info">v1.2.0</Badge>
              <Badge tone="ok">{toolCount} 个 MCP 工具</Badge>
              <Badge tone="neutral">macOS / Windows / Linux</Badge>
            </div>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              专为 Gemini 网页端与桌面端 AI Agent 打造的跨平台本地系统管理 MCP
              服务端与可视化工作台。原生兼容 stdio、Streamable HTTP (/mcp) 与 Legacy SSE (/sse)
              三协议，内置 Cloudflare HTTPS 公网隧道一键接入、AI
              代码大纲与精确行号编辑、流式终端、系统服务与端口监控、Git / MySQL 运维及完整操作审计。
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button type="button" onClick={() => onJumpView('config')} className={btnSecondary}>
            <span>软件配置</span>
          </button>
          <button type="button" onClick={() => onJumpView('settings')} className={btnGhost}>
            <span>接入指南</span>
          </button>
        </div>
      </Card>

      <AuditDetailModal
        entry={selectedAudit}
        onClose={() => setSelectedAudit(null)}
        onCopied={(msg) => notify(msg, 'ok')}
      />
    </div>
  );
}
