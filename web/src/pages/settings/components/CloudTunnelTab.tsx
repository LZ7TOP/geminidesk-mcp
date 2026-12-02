import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Power,
  PowerOff,
  Save,
  Sparkles,
} from 'lucide-react';
import { apiFetch, getStoredToken, setStoredToken } from '../../../lib/api';
import type { CloudGeminiInfo, DaemonStatus, SanitizedConfig, TunnelStatus } from '../../../types';
import {
  Badge,
  btnDanger,
  btnPrimary,
  btnSecondary,
  Card,
  CopyBox,
  inputCls,
  Select,
} from '../../../components/ui';

export interface CloudTunnelTabProps {
  config: SanitizedConfig | null;
  quickBusy: 'start' | 'stop' | null;
  onConfigUpdated: (next: SanitizedConfig) => void;
  onQuickStart: () => Promise<void>;
  onQuickStop: () => Promise<void>;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function CloudTunnelTab({
  config,
  quickBusy,
  onConfigUpdated,
  onQuickStart,
  onQuickStop,
  notify,
}: CloudTunnelTabProps) {
  const [daemon, setDaemon] = useState<DaemonStatus | null>(null);
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(null);
  const [cloudGemini, setCloudGemini] = useState<CloudGeminiInfo | null>(null);
  const [stdioJson, setStdioJson] = useState('');
  const [httpJson, setHttpJson] = useState('');
  const [tunnelProvider, setTunnelProvider] = useState<
    'cloudflared' | 'ngrok' | 'tailscale' | 'custom'
  >(config?.tunnel?.provider || 'cloudflared');
  const [cfToken, setCfToken] = useState('');
  const [ngrokToken, setNgrokToken] = useState('');
  const [ngrokDomain, setNgrokDomain] = useState(config?.tunnel?.ngrokDomain || '');
  const [customUrl, setCustomUrl] = useState(config?.tunnel?.customPublicUrl || '');
  const [keepAliveOnRestart, setKeepAliveOnRestart] = useState(
    config?.tunnel?.keepAliveOnRestart !== false,
  );
  const [autoTunnel, setAutoTunnel] = useState(Boolean(config?.tunnel?.autoStartQuickTunnel));
  const [allowQueryToken, setAllowQueryToken] = useState(config?.http?.allowQueryToken !== false);
  const [tokenInput, setTokenInput] = useState(getStoredToken());
  const [copiedToken, setCopiedToken] = useState(false);
  const [installingCloudflared, setInstallingCloudflared] = useState(false);

  const loadCloudAndExport = useCallback(async () => {
    try {
      const [dRes, tRes, eRes] = await Promise.all([
        apiFetch<{ ok: true; daemon: DaemonStatus }>('/api/daemon/status'),
        apiFetch<{ ok: true; tunnel: TunnelStatus }>('/api/tunnel/status'),
        apiFetch<{
          ok: true;
          cloudGemini: CloudGeminiInfo;
          stdioConfig: unknown;
          httpConfig: unknown;
        }>('/api/export-client-config'),
      ]);
      setDaemon(dRes.daemon);
      setTunnel(tRes.tunnel);
      setCloudGemini(eRes.cloudGemini);
      setStdioJson(JSON.stringify(eRes.stdioConfig, null, 2));
      setHttpJson(JSON.stringify(eRes.httpConfig, null, 2));
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  }, [notify]);

  useEffect(() => {
    if (!config) return;
    setTunnelProvider(config.tunnel.provider || 'cloudflared');
    setNgrokDomain(config.tunnel.ngrokDomain || '');
    setCustomUrl(config.tunnel.customPublicUrl || '');
    setKeepAliveOnRestart(config.tunnel.keepAliveOnRestart !== false);
    setAutoTunnel(Boolean(config.tunnel.autoStartQuickTunnel));
    setAllowQueryToken(config.http.allowQueryToken !== false);
    const stored = getStoredToken();
    if (stored) setTokenInput(stored);
  }, [config]);

  useEffect(() => {
    void loadCloudAndExport();
  }, [loadCloudAndExport, quickBusy]);

  const handleCopyToken = async () => {
    if (!tokenInput.trim()) return;
    try {
      await navigator.clipboard.writeText(tokenInput.trim());
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
      notify('已复制 Bearer Token', 'ok');
    } catch {
      // ignore clipboard errors
    }
  };

  const handleInstallCloudflared = async () => {
    setInstallingCloudflared(true);
    try {
      const res = await apiFetch<{ ok: true; output: string; tunnel: TunnelStatus }>(
        '/api/tunnel/install-cloudflared',
        { method: 'POST', body: '{}' },
      );
      setTunnel(res.tunnel);
      notify('cloudflared 安装成功，可立即启动公网隧道', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setInstallingCloudflared(false);
    }
  };

  const handleGenerateToken = async () => {
    try {
      const res = await apiFetch<{ ok: true; token: string; config: SanitizedConfig }>(
        '/api/auth/generate-token',
        { method: 'POST', body: JSON.stringify({ save: true }) },
      );
      setStoredToken(res.token);
      setTokenInput(res.token);
      onConfigUpdated(res.config);
      notify('已生成并保存新 Bearer Token', 'ok');
      await loadCloudAndExport();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleSaveCloudSettings = async () => {
    try {
      const res = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config', {
        method: 'PUT',
        body: JSON.stringify({
          tunnel: {
            provider: tunnelProvider,
            customPublicUrl: customUrl.trim(),
            ngrokDomain: ngrokDomain.trim(),
            keepAliveOnRestart,
            autoStartQuickTunnel: autoTunnel,
            ...(cfToken.trim() ? { cloudflareToken: cfToken.trim() } : {}),
            ...(ngrokToken.trim() ? { ngrokAuthToken: ngrokToken.trim() } : {}),
          },
          http: {
            allowQueryToken,
            ...(tokenInput.trim() ? { authToken: tokenInput.trim() } : {}),
          },
        }),
      });
      await apiFetch('/api/config/save', { method: 'POST', body: '{}' });
      if (tokenInput.trim()) setStoredToken(tokenInput.trim());
      onConfigUpdated(res.config);
      notify('隧道与鉴权配置已热更新并保存', 'ok');
      await loadCloudAndExport();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-indigo-500" />
            <h3 className="text-sm font-semibold">公网 HTTPS 隧道一键开关</h3>
            <Badge tone={tunnel?.running && tunnel.publicUrl ? 'ok' : 'neutral'}>
              {tunnel?.running ? (tunnel.publicUrl ? '公网在线' : '连接中...') : '未启动'}
            </Badge>
            <Badge tone={config?.ui?.localOnly !== false ? 'ok' : 'err'}>
              {config?.ui?.localOnly !== false
                ? '控制台仅本机 (localOnly)'
                : '控制台允许公网 (高风险)'}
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
              {daemon?.running
                ? `${daemon.backend === 'pm2' ? 'PM2' : 'launchd'} 运行中 (${daemon.pid ?? '-'})`
                : daemon && !daemon.supported
                  ? '本机服务运行中'
                  : daemon?.backend === 'pm2' && !daemon.installed
                    ? '本机服务运行中 (可安装 PM2 守护)'
                    : '守护进程未运行'}
            </Badge>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            隧道工具检测：cloudflared（{tunnel?.cloudflaredInstalled ? '已安装' : '未安装'}）·
            ngrok（{tunnel?.ngrokInstalled ? '已安装' : '未安装'}）· Tailscale（
            {tunnel?.tailscaleInstalled ? '已安装' : '未安装'}）
            {tunnel?.detached ? ' · 独立常驻保护中（重启不换地址）' : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {tunnel && !tunnel.cloudflaredInstalled && (
            <button
              type="button"
              disabled={installingCloudflared}
              onClick={() => void handleInstallCloudflared()}
              className={btnSecondary}
            >
              {installingCloudflared ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5 text-indigo-500" />
              )}
              <span>{installingCloudflared ? '正在安装...' : '一键安装 cloudflared'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={quickBusy !== null}
            onClick={() => void onQuickStart()}
            className={btnPrimary}
          >
            <Power className="h-3.5 w-3.5" />
            <span>一键启动公网 + 鉴权</span>
          </button>
          <button
            type="button"
            disabled={quickBusy !== null}
            onClick={() => void onQuickStop()}
            className={btnDanger}
          >
            <PowerOff className="h-3.5 w-3.5" />
            <span>一键关闭公网隧道</span>
          </button>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-indigo-500" />
            <span>鉴权密钥与域名配置</span>
          </h3>
          <div className="flex gap-2">
            <input
              type="text"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Bearer Token（建议点击右侧一键生成）"
              className={`${inputCls} font-mono`}
            />
            <button
              type="button"
              disabled={!tokenInput.trim()}
              onClick={() => void handleCopyToken()}
              title="复制 Token"
              className={`${btnSecondary} shrink-0 px-2.5`}
            >
              {copiedToken ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleGenerateToken()}
              className={`${btnSecondary} shrink-0`}
            >
              <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
              <span>一键生成</span>
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={allowQueryToken}
              onChange={(e) => setAllowQueryToken(e.target.checked)}
            />
            <span>
              允许通过 URL `?token=...` 鉴权（仅建议无 Header
              表单时开启，链接易留存在浏览器历史/日志中）
            </span>
          </label>

          <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs">
            <div className="font-medium text-slate-700 dark:text-slate-200">
              公网隧道模式（支持固定域名与重启保活）
            </div>
            <Select
              value={tunnelProvider}
              onChange={(v) =>
                setTunnelProvider(v as 'cloudflared' | 'ngrok' | 'tailscale' | 'custom')
              }
              options={[
                {
                  value: 'cloudflared',
                  label: 'Cloudflare 隧道（独立常驻 · 重启不换地址）',
                  description: '免域名即开即用，或填 Zero Trust Token 绑定自有域名',
                },
                {
                  value: 'ngrok',
                  label: 'ngrok 静态域名（免费永久固定 · 无需买域名）',
                  description: '绑定 *.ngrok-free.app 免费永久域名，电脑重启地址也不变',
                },
                {
                  value: 'tailscale',
                  label: 'Tailscale Funnel（免费永久固定 HTTPS）',
                  description: '自动使用本机 *.ts.net 永久 HTTPS 域名',
                },
                {
                  value: 'custom',
                  label: '自有反向代理 / 自定义公网 URL',
                  description: '由 Nginx / Caddy 等外部反代暴露',
                },
              ]}
            />

            {tunnelProvider === 'ngrok' && (
              <div className="space-y-2 pt-1">
                <label className="block space-y-1">
                  <span className="text-slate-500">
                    ngrok 免费静态域名（如 xxx.ngrok-free.app）
                  </span>
                  <input
                    type="text"
                    value={ngrokDomain}
                    onChange={(e) => setNgrokDomain(e.target.value)}
                    placeholder="your-static-name.ngrok-free.app"
                    className={inputCls}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-500">
                    ngrok Authtoken（
                    {config?.tunnel?.hasNgrokAuthToken
                      ? '已保存，留空保持不变'
                      : '留空则使用本机 ngrok 默认配置'}
                    ）
                  </span>
                  <input
                    type="password"
                    value={ngrokToken}
                    onChange={(e) => setNgrokToken(e.target.value)}
                    placeholder="可选，从 dashboard.ngrok.com 获取"
                    className={inputCls}
                  />
                </label>
              </div>
            )}

            {tunnelProvider === 'tailscale' && (
              <div className="rounded-lg bg-slate-100 dark:bg-slate-800/70 p-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                Tailscale Funnel 将直接把本地端口暴露到你的永久{' '}
                <code className="font-mono">https://&lt;设备名&gt;.&lt;tailnet&gt;.ts.net</code>{' '}
                地址。
                {!tunnel?.tailscaleInstalled && (
                  <div className="mt-1 text-amber-600 dark:text-amber-400">
                    当前未检测到 tailscale CLI，请先安装并登录 Tailscale 客户端。
                  </div>
                )}
              </div>
            )}

            {tunnelProvider === 'cloudflared' && (
              <div className="space-y-2 pt-1">
                <label className="block space-y-1">
                  <span className="text-slate-500">
                    Cloudflare Zero Trust Token（可选，留空自动使用独立常驻临时隧道）
                  </span>
                  <input
                    type="password"
                    value={cfToken}
                    onChange={(e) => setCfToken(e.target.value)}
                    placeholder="可选"
                    className={inputCls}
                  />
                </label>
              </div>
            )}

            {(tunnelProvider === 'custom' || tunnelProvider === 'cloudflared') && (
              <label className="block space-y-1">
                <span className="text-slate-500">自有 HTTPS 公网 URL（可选）</span>
                <input
                  type="text"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="https://mcp.example.com"
                  className={inputCls}
                />
              </label>
            )}

            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={keepAliveOnRestart}
                onChange={(e) => setKeepAliveOnRestart(e.target.checked)}
              />
              <span>重启 MCP 服务时保留后台隧道进程（不更换公网地址，推荐开启）</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoTunnel}
                onChange={(e) => setAutoTunnel(e.target.checked)}
              />
              <span>每次后台服务启动时自动拉起公网隧道</span>
            </label>
          </div>

          <button
            type="button"
            onClick={() => void handleSaveCloudSettings()}
            className={btnPrimary}
          >
            <Save className="h-3.5 w-3.5" />
            <span>保存隧道与鉴权设置</span>
          </button>
        </Card>

        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-semibold">网页端 Gemini / 客户端绑定地址</h3>
          {cloudGemini && (
            <>
              <CopyBox
                label="Streamable HTTP 地址（含 Token）"
                value={cloudGemini.streamableUrlWithToken}
                onCopied={() => notify('已复制 Streamable HTTP URL', 'ok')}
              />
              <CopyBox
                label="SSE 兼容地址（旧版客户端备用）"
                value={cloudGemini.sseUrlWithToken}
                onCopied={() => notify('已复制 SSE URL', 'ok')}
              />
            </>
          )}
          <details className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-2">
            <summary className="font-medium cursor-pointer">
              桌面端 MCP JSON 配置导入（Claude / Gemini / Cursor）
            </summary>
            <div className="space-y-2 pt-2">
              <CopyBox label="本地 stdio 配置" value={stdioJson} />
              <CopyBox label="远程 Streamable HTTP 配置" value={httpJson} />
            </div>
          </details>
        </Card>
      </div>
    </div>
  );
}
