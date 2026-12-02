import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Fingerprint,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import { isWebAuthnSupported, registerPasskeyCredential } from '../../../lib/webauthn';
import { Badge, btnDanger, btnPrimary, btnSecondary, Card, inputCls } from '../../../components/ui';

interface ConsoleAuthManageState {
  enabled: boolean;
  requireOnLocalhost: boolean;
  requireMfa: boolean;
  sessionTtlHours: number;
  hasPassword: boolean;
  totpEnabled: boolean;
  passkeys: Array<{
    id: string;
    name: string;
    alg: number;
    createdAt: number;
    lastUsedAt: number | null;
  }>;
}

export interface ConsoleAuthCardProps {
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function ConsoleAuthCard({ notify }: ConsoleAuthCardProps) {
  const [manage, setManage] = useState<ConsoleAuthManageState | null>(null);
  const [rpId, setRpId] = useState('');
  const [busy, setBusy] = useState(false);

  const [passkeyName, setPasskeyName] = useState('MacBook Touch ID');
  const [newPassword, setNewPassword] = useState('');
  const [totpSetup, setTotpSetup] = useState<{
    setupId: string;
    secretBase32: string;
    otpauthUri: string;
  } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  const loadManage = useCallback(async () => {
    try {
      const res = await apiFetch<{ ok: true; manage: ConsoleAuthManageState; rpId: string }>(
        '/api/console-auth/manage',
      );
      setManage(res.manage);
      setRpId(res.rpId);
    } catch {
      // ignore initial error
    }
  }, []);

  useEffect(() => {
    void loadManage();
  }, [loadManage]);

  const handleRegisterPasskey = async () => {
    setBusy(true);
    try {
      const optRes = await apiFetch<{
        ok: true;
        options: Parameters<typeof registerPasskeyCredential>[0];
      }>('/api/console-auth/passkey/register/options', {
        method: 'POST',
        body: JSON.stringify({ name: passkeyName }),
      });
      const cred = await registerPasskeyCredential(optRes.options);
      const res = await apiFetch<{ ok: true; manage: ConsoleAuthManageState }>(
        '/api/console-auth/passkey/register/verify',
        {
          method: 'POST',
          body: JSON.stringify({ ...cred, name: passkeyName }),
        },
      );
      setManage(res.manage);
      notify('通行密钥已注册并自动开启控制台安全锁', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePasskey = async (id: string) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: true; manage: ConsoleAuthManageState }>(
        `/api/console-auth/passkey/${encodeURIComponent(id)}`,
        { method: 'DELETE' },
      );
      setManage(res.manage);
      notify('已移除通行密钥', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePassword = async () => {
    if (newPassword.length < 6) {
      notify('控制台密码至少需要 6 位字符', 'err');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: true; manage: ConsoleAuthManageState }>(
        '/api/console-auth/password',
        {
          method: 'POST',
          body: JSON.stringify({ password: newPassword }),
        },
      );
      setManage(res.manage);
      setNewPassword('');
      notify('控制台独立密码已保存并启用安全锁', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleClearPassword = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: true; manage: ConsoleAuthManageState }>(
        '/api/console-auth/password',
        {
          method: 'POST',
          body: JSON.stringify({ password: null }),
        },
      );
      setManage(res.manage);
      notify('已清除控制台独立密码', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleSetupTotp = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{
        ok: true;
        setupId: string;
        secretBase32: string;
        otpauthUri: string;
      }>('/api/console-auth/totp/setup', {
        method: 'POST',
        body: JSON.stringify({ label: rpId || 'GeminiDesk MCP' }),
      });
      setTotpSetup(res);
      setTotpCode('');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyTotp = async () => {
    if (!totpSetup) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: true; manage: ConsoleAuthManageState }>(
        '/api/console-auth/totp/verify',
        {
          method: 'POST',
          body: JSON.stringify({ setupId: totpSetup.setupId, code: totpCode }),
        },
      );
      setManage(res.manage);
      setTotpSetup(null);
      setTotpCode('');
      notify('TOTP 动态口令（2FA）已启用', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDisableTotp = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: true; manage: ConsoleAuthManageState }>(
        '/api/console-auth/totp',
        { method: 'DELETE' },
      );
      setManage(res.manage);
      notify('已停用 TOTP 动态口令', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setBusy(false);
    }
  };

  const updatePolicy = async (patch: {
    enabled?: boolean;
    requireOnLocalhost?: boolean;
    requireMfa?: boolean;
    sessionTtlHours?: number;
  }) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: true; manage: ConsoleAuthManageState }>(
        '/api/console-auth/policy',
        {
          method: 'PUT',
          body: JSON.stringify(patch),
        },
      );
      setManage(res.manage);
      notify('控制台门禁策略已更新', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeAll = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/console-auth/revoke-sessions', { method: 'POST', body: '{}' });
      window.location.reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
      setBusy(false);
    }
  };

  return (
    <Card className="p-5 space-y-4 border-indigo-500/25">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-indigo-500" />
          <h3 className="text-sm font-semibold">
            控制台安全门禁（通行密钥 Passkey · 独立密码 · TOTP 2FA）
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={manage?.enabled ? 'ok' : 'warn'}>
            {manage?.enabled ? '已开启门禁保护' : '未开启（建议配置）'}
          </Badge>
          {rpId && <Badge tone="neutral">RP: {rpId}</Badge>}
        </div>
      </div>

      <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        开启后，无论在本机还是公网打开控制台，均必须先通过通行密钥（Touch ID / Face ID）或独立密码 +
        TOTP 动态验证码解锁，才能访问任何 `/api/*` 管理接口或查看配置（完全独立于 MCP Bearer
        Token）。
      </p>

      {/* Passkeys */}
      <div className="rounded-xl border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Fingerprint className="h-4 w-4 text-indigo-500" />
            <span>通行密钥（WebAuthn / Touch ID / Face ID / 硬件密钥）</span>
          </div>
          <Badge tone={(manage?.passkeys.length ?? 0) > 0 ? 'ok' : 'neutral'}>
            {manage?.passkeys.length ?? 0} 台已绑定
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={passkeyName}
            onChange={(e) => setPasskeyName(e.target.value)}
            placeholder="设备备注名，如 MacBook Touch ID"
            className={`${inputCls} max-w-xs`}
          />
          <button
            type="button"
            disabled={busy || !isWebAuthnSupported()}
            onClick={() => void handleRegisterPasskey()}
            className={btnPrimary}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>注册当前设备通行密钥</span>
          </button>
        </div>

        {!isWebAuthnSupported() && (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">
            请通过 `http://localhost:3000` 或 `https://` 域名访问以启用 WebAuthn
            通行密钥（`127.0.0.1` IP 浏览器不支持 WebAuthn）。
          </p>
        )}

        {(manage?.passkeys.length ?? 0) > 0 && (
          <div className="space-y-1.5">
            {manage?.passkeys.map((pk) => (
              <div
                key={pk.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 dark:bg-slate-900/60 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium truncate">{pk.name}</div>
                  <div className="text-[11px] text-slate-400">
                    绑定时间 {new Date(pk.createdAt).toLocaleString()}
                    {pk.lastUsedAt ? ` · 最近使用 ${new Date(pk.lastUsedAt).toLocaleString()}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDeletePasskey(pk.id)}
                  className={btnSecondary}
                  title="移除此通行密钥"
                >
                  <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Independent Console Password & TOTP */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <KeyRound className="h-4 w-4 text-indigo-500" />
              <span>独立控制台密码</span>
            </span>
            <Badge tone={manage?.hasPassword ? 'ok' : 'neutral'}>
              {manage?.hasPassword ? '已设置' : '未设置'}
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={
                manage?.hasPassword ? '输入新密码以修改（>=6位）' : '设置独立密码（>=6位）'
              }
              className={inputCls}
            />
            <button
              type="button"
              disabled={busy || newPassword.length < 6}
              onClick={() => void handleSavePassword()}
              className={`${btnPrimary} shrink-0`}
            >
              保存
            </button>
          </div>
          {manage?.hasPassword && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleClearPassword()}
              className="text-[11px] text-rose-500 hover:underline cursor-pointer"
            >
              清除控制台密码
            </button>
          )}
        </div>

        <div className="rounded-xl border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <Smartphone className="h-4 w-4 text-emerald-500" />
              <span>TOTP 动态口令（2FA / 验证器）</span>
            </span>
            <Badge tone={manage?.totpEnabled ? 'ok' : 'neutral'}>
              {manage?.totpEnabled ? '已启用' : '未启用'}
            </Badge>
          </div>

          {!totpSetup && !manage?.totpEnabled && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSetupTotp()}
              className={btnSecondary}
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              <span>生成 2FA 密钥（支持 Google / Apple / 1Password）</span>
            </button>
          )}

          {totpSetup && (
            <div className="space-y-2 text-xs">
              <div className="flex items-center gap-2 rounded-lg bg-slate-100 dark:bg-slate-900 px-2.5 py-1.5 font-mono text-[11px]">
                <span className="truncate flex-1">{totpSetup.secretBase32}</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(totpSetup.secretBase32);
                    setCopiedSecret(true);
                    setTimeout(() => setCopiedSecret(false), 1500);
                  }}
                  className="text-indigo-500 cursor-pointer"
                  title="复制 Base32 密钥"
                >
                  {copiedSecret ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="输入验证器生成的 6 位数字"
                  className={`${inputCls} font-mono`}
                />
                <button
                  type="button"
                  disabled={busy || totpCode.length !== 6}
                  onClick={() => void handleVerifyTotp()}
                  className={`${btnPrimary} shrink-0`}
                >
                  验证启用
                </button>
              </div>
            </div>
          )}

          {manage?.totpEnabled && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDisableTotp()}
              className="text-[11px] text-rose-500 hover:underline cursor-pointer"
            >
              停用 TOTP 动态口令
            </button>
          )}
        </div>
      </div>

      {/* Policy toggles */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
        <div className="space-y-1.5">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(manage?.enabled)}
              disabled={busy}
              onChange={(e) => void updatePolicy({ enabled: e.target.checked })}
            />
            <span>启用控制台安全门禁（至少配置一种验证方式后可开启）</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={manage?.requireOnLocalhost !== false}
              disabled={busy}
              onChange={(e) => void updatePolicy({ requireOnLocalhost: e.target.checked })}
            />
            <span>本机 localhost 访问也必须先通过验证（防止同机他人/恶意脚本直接打开）</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(manage?.requireMfa)}
              disabled={busy || !manage?.hasPassword || !manage?.totpEnabled}
              onChange={(e) => void updatePolicy({ requireMfa: e.target.checked })}
            />
            <span>强制双因素（密码 + TOTP 缺一不可；通行密钥本身已包含生物识别双因素）</span>
          </label>
        </div>

        <button
          type="button"
          disabled={busy || !manage?.enabled}
          onClick={() => void handleRevokeAll()}
          className={btnDanger}
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>立即锁屏并踢出全部已登录浏览器</span>
        </button>
      </div>
    </Card>
  );
}
