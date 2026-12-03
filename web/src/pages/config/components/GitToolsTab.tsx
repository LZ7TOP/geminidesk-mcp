import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, GitBranch, RefreshCw, Save, XCircle } from 'lucide-react';
import { callTool } from '../../../lib/api';
import type { SanitizedConfig } from '../../../types';
import { Badge, Button, Card, FormInput, IconTile, Switch } from '../../../components/ui';
import type { ConfigApplyFn, DetectedCliTool } from '../types';

export interface GitToolsTabProps {
  config: SanitizedConfig | null;
  saving: boolean;
  applyAndSave: ConfigApplyFn;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function GitToolsTab({ config, saving, applyAndSave, notify }: GitToolsTabProps) {
  const [gitEnabled, setGitEnabled] = useState(true);
  const [gitBin, setGitBin] = useState('');
  const [gitDefaultRepo, setGitDefaultRepo] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [detectedTools, setDetectedTools] = useState<DetectedCliTool[]>([]);
  const [desktopAppCount, setDesktopAppCount] = useState<number | null>(null);

  useEffect(() => {
    if (!config) return;
    setGitEnabled(config.git.enabled);
    setGitBin(config.git.binaryPath || '');
    setGitDefaultRepo(config.git.defaultRepoPath || '');
  }, [config]);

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

  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <IconTile tone="amber" size="sm" variant="solid">
              <GitBranch className="h-3.5 w-3.5" />
            </IconTile>
            <h3 className="text-sm font-semibold text-[var(--text-main)]">Git 仓库与可执行路径</h3>
          </div>
          <Switch checked={gitEnabled} onChange={setGitEnabled} label="启用 Git 工具" />
        </div>
        <div className="grid gap-3.5 md:grid-cols-2">
          <FormInput
            kind="text"
            mono
            label="git 可执行路径"
            value={gitBin}
            onValueChange={setGitBin}
            placeholder="留空自动探测（如 git）"
          />
          <FormInput
            kind="text"
            mono
            label="默认仓库路径"
            value={gitDefaultRepo}
            onValueChange={setGitDefaultRepo}
            placeholder="例如 ~/projects/my-repo 或 C:\workspace"
          />
        </div>
        <div className="flex justify-end">
          <Button
            variant="primary"
            loading={saving}
            onClick={() =>
              void applyAndSave(
                {
                  git: {
                    enabled: gitEnabled,
                    binaryPath: gitBin.trim() || undefined,
                    defaultRepoPath: gitDefaultRepo.trim() || undefined,
                  },
                },
                'Git 配置已保存并热更新',
              )
            }
            icon={<Save className="h-3.5 w-3.5" />}
          >
            保存 Git 配置
          </Button>
        </div>
      </Card>

      <Card className="p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <IconTile tone="blue" size="sm" variant="solid">
              <Cpu className="h-3.5 w-3.5" />
            </IconTile>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-main)]">本机开发工具探测</h3>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                自动检测 Git、MySQL、Redis、Docker、Node、Python、ripgrep、cloudflared
                等工具的安装路径与版本。
              </p>
            </div>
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
              <div className="text-xs text-[var(--text-muted)]">
                已扫描到本机桌面应用：{desktopAppCount} 个
              </div>
            )}
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {detectedTools.map((t) => (
                <div
                  key={t.name}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[var(--text-main)]">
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
                      className="font-mono text-[11px] text-[var(--text-muted)] truncate"
                      title={t.path}
                    >
                      {t.path}
                    </div>
                  )}
                  {t.version && (
                    <div
                      className="text-[11px] text-[var(--text-muted)] truncate"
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
  );
}
