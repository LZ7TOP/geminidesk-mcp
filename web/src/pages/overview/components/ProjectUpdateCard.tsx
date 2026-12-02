import React, { useState } from 'react';
import { ArrowUpCircle, CheckCircle2, CircleX, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import type { ViewKey } from '../../../types';
import {
  Badge,
  BrandLogo,
  btnGhost,
  btnSecondary,
  Button,
  Card,
  ModalDialog,
} from '../../../components/ui';
import type { ProjectUpdateInfo, UpdateApplyStep } from '../types';

export interface ProjectUpdateCardProps {
  toolCount: number;
  daemonInstalled: boolean;
  onJumpView: (view: ViewKey) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function ProjectUpdateCard({
  toolCount,
  daemonInstalled,
  onJumpView,
  notify,
}: ProjectUpdateCardProps) {
  const [updateInfo, setUpdateInfo] = useState<ProjectUpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateSteps, setUpdateSteps] = useState<UpdateApplyStep[]>([]);

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateSteps([]);
    try {
      const res = await apiFetch<{ ok: true; update: ProjectUpdateInfo }>('/api/update/check');
      setUpdateInfo(res.update);
      setUpdateModalOpen(true);
      if (res.update.warning) notify(res.update.warning, 'info');
      else if (res.update.hasUpdate)
        notify(`发现新版本/新提交（落后 ${res.update.behindCount} 个提交）`, 'info');
      else notify(`当前已是最新版本 (v${res.update.currentVersion})`, 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleApplyUpdate = async () => {
    setApplyingUpdate(true);
    setUpdateSteps([]);
    try {
      const res = await apiFetch<{
        ok: boolean;
        currentVersion: string;
        steps: UpdateApplyStep[];
        willRestartDaemon: boolean;
        error?: string;
      }>('/api/update/apply', {
        method: 'POST',
        body: JSON.stringify({ installDeps: true, restartDaemon: daemonInstalled }),
      });
      setUpdateSteps(res.steps || []);
      if (res.ok) {
        notify(
          res.willRestartDaemon
            ? `更新完成 (v${res.currentVersion})，守护服务正在重启...`
            : `更新并构建完成 (v${res.currentVersion})，刷新页面生效`,
          'ok',
        );
        const refreshed = await apiFetch<{ ok: true; update: ProjectUpdateInfo }>(
          '/api/update/check',
        ).catch(() => null);
        if (refreshed?.update) setUpdateInfo(refreshed.update);
      } else {
        notify(res.error || '更新失败', 'err');
      }
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setApplyingUpdate(false);
    }
  };

  return (
    <>
      <Card className="p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <BrandLogo className="h-10 w-10 shrink-0 drop-shadow-xs" />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                GeminiDesk MCP
              </h3>
              <Badge tone="info">v{updateInfo?.currentVersion || '1.4.0'}</Badge>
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
          <Button
            variant={updateInfo?.hasUpdate ? 'primary' : 'secondary'}
            size="sm"
            loading={checkingUpdate}
            onClick={() => void handleCheckUpdate()}
            icon={<ArrowUpCircle className="h-3.5 w-3.5" />}
          >
            {updateInfo?.hasUpdate ? `有更新 (${updateInfo.behindCount})` : '检查更新'}
          </Button>
          <button type="button" onClick={() => onJumpView('antigravity')} className={btnSecondary}>
            <span>模型协同</span>
          </button>
          <button type="button" onClick={() => onJumpView('config')} className={btnGhost}>
            <span>软件配置</span>
          </button>
        </div>
      </Card>

      <ModalDialog
        open={updateModalOpen}
        onClose={() => setUpdateModalOpen(false)}
        title="GeminiDesk MCP 检查更新"
        subtitle={
          updateInfo
            ? `当前 v${updateInfo.currentVersion} (${updateInfo.branch || '-'} @ ${updateInfo.currentCommit || '-'})`
            : ''
        }
        widthClass="w-[min(92vw,620px)]"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={checkingUpdate}
              onClick={() => void handleCheckUpdate()}
              icon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              重新检查
            </Button>
            <div className="flex items-center gap-2">
              {updateInfo?.isGitRepo && (
                <Button
                  variant="primary"
                  size="sm"
                  loading={applyingUpdate}
                  disabled={updateInfo.dirty}
                  onClick={() => void handleApplyUpdate()}
                  icon={<ArrowUpCircle className="h-3.5 w-3.5" />}
                >
                  {updateInfo.hasUpdate ? '一键拉取并构建更新' : '强制拉取并重建'}
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => setUpdateModalOpen(false)}>
                关闭
              </Button>
            </div>
          </div>
        }
      >
        {updateInfo && (
          <div className="space-y-3.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3">
              <Badge tone={updateInfo.hasUpdate ? 'warn' : 'ok'}>
                {updateInfo.hasUpdate
                  ? `发现 ${updateInfo.behindCount} 个远程新提交`
                  : '当前已是最新代码'}
              </Badge>
              {updateInfo.dirty && (
                <Badge tone="err">存在 {updateInfo.dirtyFilesCount} 个未提交修改</Badge>
              )}
              {updateInfo.latestRelease && (
                <Badge tone="info">最新 Release: {updateInfo.latestRelease.tag}</Badge>
              )}
            </div>

            {updateInfo.warning && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300">
                {updateInfo.warning}
              </div>
            )}

            {updateInfo.dirty && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-rose-700 dark:text-rose-300">
                工作区存在未提交改动，为避免覆盖本地代码，请先 commit 或 stash 后再执行一键更新。
              </div>
            )}

            {updateInfo.commits.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-700 dark:text-slate-200">
                  待更新提交记录：
                </div>
                <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                  {updateInfo.commits.map((c) => (
                    <div key={c.hash} className="px-3 py-2 flex items-start gap-2">
                      <span className="font-mono text-indigo-600 dark:text-indigo-400 shrink-0">
                        {c.hash}
                      </span>
                      <span className="flex-1 text-slate-700 dark:text-slate-200">{c.message}</span>
                      <span className="text-[11px] text-slate-400 shrink-0">{c.date}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {updateSteps.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-700 dark:text-slate-200">
                  更新执行进度：
                </div>
                <div className="space-y-1.5">
                  {updateSteps.map((s) => (
                    <div
                      key={s.key}
                      className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-2.5 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium flex items-center gap-1.5">
                          {s.ok ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                          ) : (
                            <CircleX className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                          )}
                          <span>{s.label}</span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 break-all">
                          {s.detail}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 shrink-0">
                        {(s.durationMs / 1000).toFixed(1)}s
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </ModalDialog>
    </>
  );
}
