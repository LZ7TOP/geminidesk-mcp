import React, { useState } from 'react';
import { Fingerprint, KeyRound, Loader2, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import { btnPrimary, btnSecondary, inputCls } from '../components/ui';
import { apiFetch } from '../lib/api';
import { authenticatePasskeyCredential, isWebAuthnSupported } from '../lib/webauthn';

export interface ConsoleAuthStatus {
  enabled: boolean;
  locked: boolean;
  requiresVerification: boolean;
  requireOnLocalhost: boolean;
  requireMfa: boolean;
  sessionTtlHours: number;
  methods: {
    passkey: boolean;
    password: boolean;
    totp: boolean;
  };
  passkeyCount: number;
  sessionExpiresAt: number | null;
  rpId?: string;
}

export interface ConsoleLockScreenProps {
  status: ConsoleAuthStatus;
  onUnlocked: () => void;
}

export function ConsoleLockScreen({ status, onUnlocked }: ConsoleLockScreenProps) {
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [busy, setBusy] = useState<'passkey' | 'password' | null>(null);
  const [error, setError] = useState('');

  const passkeySupported = isWebAuthnSupported();
  const showPasswordForm = status.methods.password || status.methods.totp;
  const showTotpInput = status.methods.totp && (status.requireMfa || !status.methods.password);

  const handlePasskeyUnlock = async () => {
    setError('');
    setBusy('passkey');
    try {
      const optRes = await apiFetch<{
        ok: true;
        options: Parameters<typeof authenticatePasskeyCredential>[0];
      }>('/api/console-auth/login/passkey/options', {
        method: 'POST',
        body: '{}',
      });
      const assertion = await authenticatePasskeyCredential(optRes.options);
      await apiFetch('/api/console-auth/login/passkey/verify', {
        method: 'POST',
        body: JSON.stringify(assertion),
      });
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handlePasswordUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy('password');
    try {
      await apiFetch('/api/console-auth/login/password', {
        method: 'POST',
        body: JSON.stringify({
          password: password || undefined,
          totpCode: totpCode.trim() || undefined,
        }),
      });
      setPassword('');
      setTotpCode('');
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex min-h-dvh w-full items-center justify-center bg-[var(--surface-bg)] px-4 py-10 text-[var(--text-main)]">
      <div className="w-full max-w-md rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 p-7 shadow-2xl backdrop-blur">
        <div className="flex items-center gap-3 mb-5">
          <img
            src="/icon-192.png"
            alt="GeminiDesk MCP"
            className="h-11 w-11 rounded-xl shadow-sm"
          />
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-base font-bold text-slate-900 dark:text-white">
                GeminiDesk MCP 控制台
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/12 px-2 py-0.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-300">
                <Lock className="h-3 w-3" />
                安全门禁已锁定
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              完成身份验证后方可查看与管理本地系统、文件、终端与 MCP 权限
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300">
            {error}
          </div>
        )}

        {status.methods.passkey && (
          <div className="mb-4">
            <button
              type="button"
              disabled={busy !== null || !passkeySupported}
              onClick={() => void handlePasskeyUnlock()}
              className={`${btnPrimary} w-full justify-center py-2.5 text-sm`}
            >
              {busy === 'passkey' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Fingerprint className="h-4 w-4" />
              )}
              <span>
                {busy === 'passkey'
                  ? '正在验证通行密钥…'
                  : `使用通行密钥解锁（Touch ID / Passkey · ${status.passkeyCount} 台设备）`}
              </span>
            </button>
            {!passkeySupported && (
              <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                当前连接环境不支持 WebAuthn 通行密钥（需通过 HTTPS 域名或 localhost 访问）
              </p>
            )}
          </div>
        )}

        {status.methods.passkey && showPasswordForm && (
          <div className="my-4 flex items-center gap-2 text-[11px] text-slate-400">
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span>或使用密码 / 动态口令</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>
        )}

        {showPasswordForm && (
          <form onSubmit={(e) => void handlePasswordUnlock(e)} className="space-y-3">
            {status.methods.password && (
              <label className="block space-y-1">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <KeyRound className="h-3.5 w-3.5 text-indigo-500" />
                  <span>控制台独立密码</span>
                </span>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="输入控制台密码"
                  className={inputCls}
                />
              </label>
            )}

            {showTotpInput && (
              <label className="block space-y-1">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <Smartphone className="h-3.5 w-3.5 text-emerald-500" />
                  <span>
                    6 位 TOTP 动态验证码
                    {status.requireMfa ? '（双因素强制）' : ''}
                  </span>
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="例如：123456"
                  className={`${inputCls} font-mono tracking-widest`}
                />
              </label>
            )}

            <button
              type="submit"
              disabled={busy !== null}
              className={`${status.methods.passkey ? btnSecondary : btnPrimary} w-full justify-center py-2.5`}
            >
              {busy === 'password' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              <span>{busy === 'password' ? '验证中…' : '验证并进入控制台'}</span>
            </button>
          </form>
        )}

        <p className="mt-5 text-[11px] leading-relaxed text-slate-400">
          安全说明：控制台门禁独立于 MCP Bearer
          Token。如果忘记密码或丢失通行密钥设备，可在本机终端运行{' '}
          <code className="rounded bg-slate-100 dark:bg-slate-800 px-1 py-0.5 font-mono">
            npm run console-auth:reset
          </code>{' '}
          重置。
        </p>
      </div>
    </div>
  );
}
