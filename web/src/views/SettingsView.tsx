import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Cloud,
  KeyRound,
  Play,
  Power,
  PowerOff,
  Save,
  Shield,
  TerminalSquare,
  Unlock,
} from 'lucide-react';
import { apiFetch, getStoredToken, setStoredToken } from '../lib/api';
import type {
  AccessMode,
  CloudGeminiInfo,
  DaemonStatus,
  SanitizedConfig,
  ToolDescriptor,
  TunnelStatus,
} from '../types';
import {
  Badge,
  btnDanger,
  btnPrimary,
  btnSecondary,
  Card,
  CopyBox,
  inputCls,
  SegmentedTabs,
  Select,
} from '../components/ui';

type SettingsTab = 'cloud' | 'policy' | 'tools';

const TOOL_CATEGORY_LABELS: Record<ToolDescriptor['category'], string> = {
  filesystem: '文件',
  terminal: '终端',
  services: '服务',
  git: 'Git',
  mysql: 'MySQL',
  apps: '软件',
  antigravity: 'Antigravity',
  system: '系统',
};

export function SettingsView({
  config,
  tools,
  onConfigUpdated,
  onQuickStart,
  onQuickStop,
  quickBusy,
  notify,
}: {
  config: SanitizedConfig | null;
  tools: ToolDescriptor[];
  onConfigUpdated: (next: SanitizedConfig) => void;
  onQuickStart: () => Promise<void>;
  onQuickStop: () => Promise<void>;
  quickBusy: 'start' | 'stop' | null;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}) {
  const [tab, setTab] = useState<SettingsTab>('cloud');

  // Cloud & Tunnel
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
  const [selftestOut, setSelftestOut] = useState<string>('');

  // Policy form
  const [accessMode, setAccessMode] = useState<AccessMode>(config?.accessMode || 'full');
  const [allowedRootsText, setAllowedRootsText] = useState((config?.allowedRoots || []).join('\n'));
  const [blockedPathsText, setBlockedPathsText] = useState((config?.blockedPaths || []).join('\n'));
  const [requireConfirm, setRequireConfirm] = useState(Boolean(config?.ui?.requireConfirm));

  // Playground
  const [selectedToolName, setSelectedToolName] = useState(tools[0]?.name || 'system_get_policy');
  const [toolArgsJson, setToolArgsJson] = useState('{}');
  const [toolResult, setToolResult] = useState('');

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
    if (config) {
      setTunnelProvider(config.tunnel.provider || 'cloudflared');
      setNgrokDomain(config.tunnel.ngrokDomain || '');
      setCustomUrl(config.tunnel.customPublicUrl || '');
      setKeepAliveOnRestart(config.tunnel.keepAliveOnRestart !== false);
      setAutoTunnel(Boolean(config.tunnel.autoStartQuickTunnel));
      setAllowQueryToken(config.http.allowQueryToken !== false);
      setAccessMode(config.accessMode);
      setAllowedRootsText((config.allowedRoots || []).join('\n'));
      setBlockedPathsText((config.blockedPaths || []).join('\n'));
      setRequireConfirm(Boolean(config.ui.requireConfirm));
    }
  }, [config]);

  useEffect(() => {
    if (tab === 'cloud') {
      void loadCloudAndExport();
    }
  }, [tab, loadCloudAndExport, quickBusy]);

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

  const handleSavePolicy = async (overrideMode?: AccessMode) => {
    const mode = overrideMode ?? accessMode;
    try {
      const res = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config', {
        method: 'PUT',
        body: JSON.stringify({
          accessMode: mode,
          allowedRoots: allowedRootsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          blockedPaths: blockedPathsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          ui: { requireConfirm },
        }),
      });
      await apiFetch('/api/config/save', { method: 'POST', body: '{}' });
      setAccessMode(mode);
      onConfigUpdated(res.config);
      notify('权限策略已保存并热更新生效', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleSelfTest = async () => {
    try {
      const res = await apiFetch<{
        streamableHttp?: { ok: boolean };
        sseEndpoint?: { ok: boolean; status: number };
      }>('/api/mcp/selftest', {
        method: 'POST',
        body: '{}',
      });
      setSelftestOut(JSON.stringify(res, null, 2));
      const passed = Boolean(res.streamableHttp?.ok && res.sseEndpoint?.ok);
      notify(
        passed
          ? '双协议 MCP 自检通过'
          : `自检完成，但存在未通过项（Streamable HTTP: ${res.streamableHttp?.ok ? 'ok' : 'fail'}，SSE: ${res.sseEndpoint?.ok ? 'ok' : `HTTP ${res.sseEndpoint?.status ?? '-'}`}）`,
        passed ? 'ok' : 'err',
      );
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleInvokeTool = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const parsed = JSON.parse(toolArgsJson || '{}') as Record<string, unknown>;
      const res = await apiFetch<{ ok: true; data: unknown }>(
        `/api/tools/${encodeURIComponent(selectedToolName)}`,
        { method: 'POST', body: JSON.stringify(parsed) },
      );
      setToolResult(JSON.stringify(res.data, null, 2));
      notify(`工具 ${selectedToolName} 执行成功`, 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const activeTool = tools.find((t) => t.name === selectedToolName);

  return (
    <div className="space-y-4">
      <SegmentedTabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'cloud', label: '网页端 Gemini 与隧道接入' },
          { value: 'policy', label: '权限与安全策略' },
          { value: 'tools', label: '协议自检与工具调试', badge: tools.length },
        ]}
      />

      {/* Tab 1: Cloud Gemini & Tunnel */}
      {tab === 'cloud' && (
        <div className="space-y-4">
          <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Cloud className="h-4 w-4 text-indigo-500" />
                <h3 className="text-sm font-semibold">公网 HTTPS 隧道一键开关</h3>
                <Badge tone={tunnel?.running && tunnel.publicUrl ? 'ok' : 'neutral'}>
                  {tunnel?.running ? (tunnel.publicUrl ? '公网在线' : '连接中...') : '未启动'}
                </Badge>
                <Badge tone={daemon?.running ? 'ok' : 'warn'}>
                  {daemon?.running ? `launchd 运行中 (${daemon.pid})` : '守护进程未运行'}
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
                  placeholder="Bearer Token（建议生成随机密钥）"
                  className={`${inputCls} font-mono`}
                />
                <button
                  type="button"
                  onClick={() => void handleGenerateToken()}
                  className={btnSecondary}
                >
                  随机生成
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowQueryToken}
                  onChange={(e) => setAllowQueryToken(e.target.checked)}
                />
                <span>允许通过 URL `?token=...` 鉴权（适配无 Header 文本框的网页端表单）</span>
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
      )}

      {/* Tab 2: Policy & Security */}
      {tab === 'policy' && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-indigo-500" />
              <h3 className="text-sm font-semibold">访问权限模式</h3>
              <Badge tone={accessMode === 'full' ? 'ok' : 'warn'}>
                {accessMode === 'full' ? '完全开放 (full)' : '目录白名单 (restricted)'}
              </Badge>
            </div>
            <button
              type="button"
              onClick={() => void handleSavePolicy('full')}
              className={btnSecondary}
            >
              <Unlock className="h-3.5 w-3.5 text-emerald-500" />
              <span>一键全部放开 (full)</span>
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 text-xs">
            <div className="space-y-1">
              <span className="block">运行权限模式</span>
              <Select
                value={accessMode}
                onChange={(val) => setAccessMode(val as AccessMode)}
                ariaLabel="选择运行权限模式"
                className="w-full"
                options={[
                  {
                    value: 'full',
                    label: 'full（完全开放）',
                    description: '允许访问全部本机目录（blockedPaths 仍生效）',
                  },
                  {
                    value: 'restricted',
                    label: 'restricted（白名单受限）',
                    description: '仅限下方 allowedRoots 根目录内读写',
                  },
                ]}
              />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireConfirm}
                  onChange={(e) => setRequireConfirm(e.target.checked)}
                />
                <span>危险操作需弹窗二次确认</span>
              </label>
            </div>
            <label className="space-y-1">
              <span>允许根目录白名单（每行一个）</span>
              <textarea
                rows={4}
                value={allowedRootsText}
                onChange={(e) => setAllowedRootsText(e.target.value)}
                className={`${inputCls} font-mono`}
              />
            </label>
            <label className="space-y-1">
              <span>显式屏蔽路径（每行一个，优先生效）</span>
              <textarea
                rows={4}
                value={blockedPathsText}
                onChange={(e) => setBlockedPathsText(e.target.value)}
                className={`${inputCls} font-mono`}
              />
            </label>
          </div>

          <button type="button" onClick={() => void handleSavePolicy()} className={btnPrimary}>
            <Save className="h-3.5 w-3.5" />
            <span>保存并热更新策略</span>
          </button>
        </Card>
      )}

      {/* Tab 3: Self-test & Playground */}
      {tab === 'tools' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="p-4 lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <Activity className="h-4 w-4 text-indigo-500" />
                <span>双协议连通性自检</span>
              </h3>
              <button type="button" onClick={() => void handleSelfTest()} className={btnPrimary}>
                运行自检
              </button>
            </div>
            <pre className="h-36 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-200 whitespace-pre-wrap">
              {selftestOut || '点击“运行自检”验证 /mcp (Streamable HTTP) 与 /sse。'}
            </pre>

            <form
              onSubmit={handleInvokeTool}
              className="space-y-2.5 border-t border-slate-100 dark:border-slate-800 pt-3"
            >
              <div className="space-y-1.5 text-xs">
                <span className="font-semibold flex items-center gap-1.5">
                  <TerminalSquare className="h-3.5 w-3.5 text-indigo-500" />
                  <span>工具调试 ({tools.length})</span>
                </span>
                <Select
                  value={selectedToolName}
                  onChange={(val) => {
                    setSelectedToolName(val);
                    setToolArgsJson('{}');
                  }}
                  searchable
                  searchPlaceholder="搜索工具名、分类或中文说明..."
                  ariaLabel="选择调试工具"
                  className="w-full"
                  menuClassName="w-full max-w-[440px]"
                  options={tools.map((t) => ({
                    value: t.name,
                    label: t.name,
                    badge: TOOL_CATEGORY_LABELS[t.category] || t.category,
                    description: t.description,
                  }))}
                />
              </div>
              {activeTool && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {activeTool.description}
                </p>
              )}
              <textarea
                rows={5}
                value={toolArgsJson}
                onChange={(e) => setToolArgsJson(e.target.value)}
                className={`${inputCls} font-mono`}
                placeholder='输入 JSON 参数，例如 {"path": "."}'
              />
              <button type="submit" className={btnSecondary}>
                <Play className="h-3.5 w-3.5" />
                <span>执行工具</span>
              </button>
            </form>
          </Card>

          <Card className="p-4 lg:col-span-7">
            <h3 className="mb-2 text-xs font-semibold">工具调用输出</h3>
            <pre className="h-[440px] overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-200 whitespace-pre-wrap">
              {toolResult || '选择任意 MCP 工具并输入 JSON 参数后在此显示返回值。'}
            </pre>
          </Card>
        </div>
      )}
    </div>
  );
}
