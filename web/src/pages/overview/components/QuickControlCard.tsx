import React from 'react';
import {
  CheckCircle2,
  CircleX,
  Cloud,
  Loader2,
  Power,
  PowerOff,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import type {
  CloudGeminiInfo,
  DaemonStatus,
  QuickStartStep,
  SanitizedConfig,
  TunnelStatus,
} from '../../../types';
import { Badge, btnDanger, btnPrimary, btnSecondary, Card, CopyBox } from '../../../components/ui';

export interface QuickControlCardProps {
  config: SanitizedConfig | null;
  daemon: DaemonStatus | null;
  tunnel: TunnelStatus | null;
  cloudGemini: CloudGeminiInfo | null;
  quickBusy: 'start' | 'stop' | null;
  busyDaemon: boolean;
  lastQuickSteps: QuickStartStep[];
  onQuickStart: () => void;
  onQuickStop: () => void;
  onRestartDaemon: () => void;
  onCopiedUrl: () => void;
}

export function QuickControlCard({
  config,
  daemon,
  tunnel,
  cloudGemini,
  quickBusy,
  busyDaemon,
  lastQuickSteps,
  onQuickStart,
  onQuickStop,
  onRestartDaemon,
  onCopiedUrl,
}: QuickControlCardProps) {
  return (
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
            <Badge
              tone={
                daemon?.running
                  ? 'ok'
                  : daemon && (!daemon.supported || (daemon.backend === 'pm2' && !daemon.installed))
                    ? 'info'
                    : 'warn'
              }
            >
              <Server className="h-3.5 w-3.5" />
              {daemon?.running
                ? `${daemon.backend === 'pm2' ? 'PM2 ' : ''}守护运行中 (PID ${daemon.pid ?? '-'})`
                : daemon && !daemon.supported
                  ? '本机服务运行中'
                  : daemon?.backend === 'pm2' && !daemon.installed
                    ? '本机服务运行中 (可安装 PM2 守护)'
                    : '守护进程未运行'}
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
            onClick={onQuickStart}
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
            onClick={onQuickStop}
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
          {daemon?.installed && (
            <button
              type="button"
              onClick={onRestartDaemon}
              disabled={busyDaemon}
              className={btnSecondary}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyDaemon ? 'animate-spin' : ''}`} />
              <span>重启守护</span>
            </button>
          )}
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
                onCopied={onCopiedUrl}
              />
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
