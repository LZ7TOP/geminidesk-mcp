import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Lock,
  RefreshCw,
  Save,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { apiFetch, setStoredToken } from '../../../lib/api';
import type { AccessMode, SanitizedConfig } from '../../../types';
import {
  Badge,
  btnDanger,
  btnPrimary,
  btnSecondary,
  Card,
  inputCls,
  Select,
} from '../../../components/ui';
import { ConsoleAuthCard } from './ConsoleAuthCard';

interface SecurityStatusSnapshot {
  activeMcpSessions: number;
  activeSseSessions: number;
  activeArtifacts: number;
  lockedIps: Array<{ ip: string; retryAfterSec: number }>;
  localOnly: boolean;
  hasAuthToken: boolean;
  allowQueryToken: boolean;
  accessMode: AccessMode;
}

export interface PolicySecurityTabProps {
  config: SanitizedConfig | null;
  onConfigUpdated: (next: SanitizedConfig) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function PolicySecurityTab({ config, onConfigUpdated, notify }: PolicySecurityTabProps) {
  const [accessMode, setAccessMode] = useState<AccessMode>(config?.accessMode || 'full');
  const [allowedRootsText, setAllowedRootsText] = useState((config?.allowedRoots || []).join('\n'));
  const [blockedPathsText, setBlockedPathsText] = useState((config?.blockedPaths || []).join('\n'));
  const [allowedIpsText, setAllowedIpsText] = useState((config?.http?.allowedIps || []).join('\n'));
  const [requireConfirm, setRequireConfirm] = useState(Boolean(config?.ui?.requireConfirm));
  const [localOnly, setLocalOnly] = useState(config?.ui?.localOnly !== false);
  const [protectSensitiveFiles, setProtectSensitiveFiles] = useState(
    config?.security?.protectSensitiveFiles !== false,
  );
  const [allowMcpPolicyUpdate, setAllowMcpPolicyUpdate] = useState(
    Boolean(config?.security?.allowMcpPolicyUpdate),
  );
  const [allowMcpAuditCleanup, setAllowMcpAuditCleanup] = useState(
    Boolean(config?.security?.allowMcpAuditCleanup),
  );
  const [readOnlyRemote, setReadOnlyRemote] = useState(Boolean(config?.security?.readOnlyRemote));

  const [secStatus, setSecStatus] = useState<SecurityStatusSnapshot | null>(null);
  const [stopTunnelOnRevoke, setStopTunnelOnRevoke] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadSecStatus = useCallback(async () => {
    try {
      const res = await apiFetch<{ ok: true } & SecurityStatusSnapshot>('/api/security/status');
      setSecStatus(res);
    } catch {
      // ignore initial failure
    }
  }, []);

  useEffect(() => {
    void loadSecStatus();
  }, [loadSecStatus]);

  useEffect(() => {
    if (!config) return;
    setAccessMode(config.accessMode);
    setAllowedRootsText((config.allowedRoots || []).join('\n'));
    setBlockedPathsText((config.blockedPaths || []).join('\n'));
    setAllowedIpsText((config.http?.allowedIps || []).join('\n'));
    setRequireConfirm(Boolean(config.ui.requireConfirm));
    setLocalOnly(config.ui.localOnly !== false);
    setProtectSensitiveFiles(config.security?.protectSensitiveFiles !== false);
    setAllowMcpPolicyUpdate(Boolean(config.security?.allowMcpPolicyUpdate));
    setAllowMcpAuditCleanup(Boolean(config.security?.allowMcpAuditCleanup));
    setReadOnlyRemote(Boolean(config.security?.readOnlyRemote));
  }, [config]);

  const handleSavePolicy = async (overrideMode?: AccessMode) => {
    const mode = overrideMode ?? accessMode;
    setBusy(true);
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
          ui: { requireConfirm, localOnly },
          security: {
            protectSensitiveFiles,
            allowMcpPolicyUpdate,
            allowMcpAuditCleanup,
            readOnlyRemote,
          },
          http: {
            allowedIps: allowedIpsText
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean),
          },
        }),
      });
      await apiFetch('/api/config/save', { method: 'POST', body: '{}' });
      setAccessMode(mode);
      onConfigUpdated(res.config);
      await loadSecStatus();
      notify('权限与纵深安全策略已保存并热更新生效', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleOneClickHarden = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config', {
        method: 'PUT',
        body: JSON.stringify({
          accessMode: 'restricted',
          ui: { localOnly: true },
          security: {
            protectSensitiveFiles: true,
            allowMcpPolicyUpdate: false,
            allowMcpAuditCleanup: false,
          },
          http: {
            allowQueryToken: false,
          },
        }),
      });
      await apiFetch('/api/config/save', { method: 'POST', body: '{}' });
      onConfigUpdated(res.config);
      await loadSecStatus();
      notify(
        '已完成一键安全加固：已切换白名单受限模式、仅本机控制台、敏感文件屏蔽及禁止远端改策略',
        'ok',
      );
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleEmergencyRevoke = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{
        ok: true;
        closedSessions: number;
        revokedArtifacts: number;
        newToken: string | null;
        tunnelStopped: boolean;
        config: SanitizedConfig;
      }>('/api/auth/emergency-revoke', {
        method: 'POST',
        body: JSON.stringify({ rotateToken: true, stopTunnel: stopTunnelOnRevoke }),
      });
      if (res.newToken) {
        setStoredToken(res.newToken);
      }
      onConfigUpdated(res.config);
      await loadSecStatus();
      notify(
        `紧急熔断完成：已断开 ${res.closedSessions} 个会话、作废 ${res.revokedArtifacts} 条临时外链并轮换新 Token`,
        'ok',
      );
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const hasToken = Boolean(config?.http?.hasAuthToken);
  const queryTokenOff = config?.http?.allowQueryToken === false;
  const checks = [
    { label: 'Bearer Token 已配置', ok: hasToken },
    { label: 'Web 控制台仅限本机 (localOnly)', ok: localOnly },
    { label: '目录白名单限制 (restricted)', ok: accessMode === 'restricted' },
    { label: '敏感文件底层屏蔽 (SSH/密钥/浏览器)', ok: protectSensitiveFiles },
    { label: '禁止远端 MCP 修改安全策略', ok: !allowMcpPolicyUpdate },
    { label: '关闭 URL ?token= 明文传参', ok: queryTokenOff },
  ];
  const passedCount = checks.filter((c) => c.ok).length;

  return (
    <div className="space-y-4">
      <ConsoleAuthCard notify={notify} />

      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            <h3 className="text-sm font-semibold">
              纵深安全态势自检 ({passedCount}/{checks.length})
            </h3>
            <Badge tone={passedCount >= 5 ? 'ok' : passedCount >= 3 ? 'warn' : 'err'}>
              {passedCount >= 5 ? '高安全防护' : passedCount >= 3 ? '存在待加固项' : '公网高风险'}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadSecStatus()}
              className={btnSecondary}
              disabled={busy}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>刷新状态</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOneClickHarden()}
              className={btnPrimary}
              disabled={busy}
            >
              <Lock className="h-3.5 w-3.5" />
              <span>一键安全加固（推荐）</span>
            </button>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
          {checks.map((item) => (
            <div
              key={item.label}
              className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2"
            >
              {item.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              )}
              <span
                className={
                  item.ok ? 'text-slate-700 dark:text-slate-200' : 'text-amber-500 font-medium'
                }
              >
                {item.label}
              </span>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-indigo-500" />
            <h3 className="text-sm font-semibold">访问权限模式与工具边界控制</h3>
            <Badge tone={accessMode === 'full' ? 'warn' : 'ok'}>
              {accessMode === 'full' ? '完全开放 (full)' : '目录白名单 (restricted)'}
            </Badge>
          </div>
          <button
            type="button"
            onClick={() => void handleSavePolicy('full')}
            className={btnSecondary}
            disabled={busy}
          >
            <Unlock className="h-3.5 w-3.5 text-amber-500" />
            <span>临时切换 full 模式</span>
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
                  value: 'restricted',
                  label: 'restricted（白名单受限 · 推荐）',
                  description: '仅限下方 allowedRoots 根目录内读写，自动拦截危险终端命令',
                },
                {
                  value: 'full',
                  label: 'full（全盘访问 · 高权限）',
                  description: '允许访问全部本机目录（blockedPaths 与底层敏感盾仍生效）',
                },
              ]}
            />
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={localOnly}
                onChange={(e) => setLocalOnly(e.target.checked)}
              />
              <span>Web 管理控制台与 `/api/*` 仅限本机 localhost 访问（防止公网打开管理页）</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={protectSensitiveFiles}
                onChange={(e) => setProtectSensitiveFiles(e.target.checked)}
              />
              <span>
                强制屏蔽高危凭据文件（`mcp-config.json`、`~/.ssh`、`~/.aws`、浏览器密码库）
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={readOnlyRemote}
                onChange={(e) => setReadOnlyRemote(e.target.checked)}
              />
              <span>远端 MCP 只读模式（禁止远端写入、删除、执行命令与控制进程）</span>
            </label>
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={!allowMcpPolicyUpdate}
              onChange={(e) => setAllowMcpPolicyUpdate(!e.target.checked)}
            />
            <span>禁止远端 MCP 客户端调用 `system_update_policy` 提权修改白名单（推荐开启）</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={!allowMcpAuditCleanup}
              onChange={(e) => setAllowMcpAuditCleanup(!e.target.checked)}
            />
            <span>禁止远端 MCP 客户端调用 `system_cleanup_audit_logs` 擦除审计痕迹</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
            <input
              type="checkbox"
              checked={requireConfirm}
              onChange={(e) => setRequireConfirm(e.target.checked)}
            />
            <span>控制台危险操作需弹窗二次确认</span>
          </label>

          <label className="space-y-1">
            <span>允许根目录白名单（restricted 模式下生效，每行一个）</span>
            <textarea
              rows={4}
              value={allowedRootsText}
              onChange={(e) => setAllowedRootsText(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="space-y-1">
            <span>显式屏蔽路径（全模式优先生效，每行一个）</span>
            <textarea
              rows={4}
              value={blockedPathsText}
              onChange={(e) => setBlockedPathsText(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span>
              公网来源 IP 白名单（可选，留空允许持 Token 的任意 IP；支持精确 IP 或前缀如
              `203.0.113.`）
            </span>
            <textarea
              rows={2}
              value={allowedIpsText}
              onChange={(e) => setAllowedIpsText(e.target.value)}
              placeholder="例如：203.0.113.10 或 192.168.1."
              className={`${inputCls} font-mono`}
            />
          </label>
        </div>

        <button
          type="button"
          onClick={() => void handleSavePolicy()}
          className={btnPrimary}
          disabled={busy}
        >
          <Save className="h-3.5 w-3.5" />
          <span>保存并热更新安全策略</span>
        </button>
      </Card>

      <Card className="p-5 space-y-3 border-rose-500/30">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertOctagon className="h-4 w-4 text-rose-500" />
            <h3 className="text-sm font-semibold text-rose-500">
              紧急安全熔断（链接疑似泄露时使用）
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
            <span>
              在线会话: {(secStatus?.activeMcpSessions ?? 0) + (secStatus?.activeSseSessions ?? 0)}
            </span>
            <span>· 有效外链: {secStatus?.activeArtifacts ?? 0}</span>
            <span>· 暴力破解封禁 IP: {secStatus?.lockedIps?.length ?? 0}</span>
          </div>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          立即断开所有已建立的远端 MCP/SSE 会话、作废全部 `/artifacts/` 临时文件链接，并自动生成新的
          Bearer Token 保存到配置文件。
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={stopTunnelOnRevoke}
              onChange={(e) => setStopTunnelOnRevoke(e.target.checked)}
            />
            <span>同时立即关闭公网 HTTPS 隧道</span>
          </label>
          <button
            type="button"
            onClick={() => void handleEmergencyRevoke()}
            className={btnDanger}
            disabled={busy}
          >
            <AlertOctagon className="h-3.5 w-3.5" />
            <span>立即熔断（断会话 + 作废外链 + 换密钥）</span>
          </button>
        </div>
      </Card>
    </div>
  );
}
