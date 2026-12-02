import React, { useState } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, Loader2, Sparkles } from 'lucide-react';
import { btnPrimary, btnSecondary, inputCls, ModalDialog } from '../components/ui';

export interface AuthModalProps {
  open: boolean;
  value: string;
  hasAuthToken?: boolean;
  generatingToken?: boolean;
  onChange: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
  onGenerateToken?: () => void;
}

export function AuthModal({
  open,
  value,
  hasAuthToken,
  generatingToken,
  onChange,
  onClose,
  onSubmit,
  onGenerateToken,
}: AuthModalProps) {
  const [reveal, setReveal] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value.trim());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Bearer Token 鉴权"
      widthClass="w-[min(92vw,480px)]"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        className="space-y-3.5"
      >
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {hasAuthToken
            ? '服务端已启用 HTTP Token 鉴权。请输入与 mcp-config.json 一致的密钥，或在本机直接点击「一键生成」重置并自动保存新密钥：'
            : '请输入现有 Bearer Token，或在本机点击「一键生成」自动创建并保存安全鉴权密钥：'}
        </p>

        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <input
              type={reveal ? 'text' : 'password'}
              autoFocus
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder="输入或一键生成 Bearer Token"
              className={`${inputCls} pr-16 font-mono`}
            />
            <div className="absolute inset-y-0 right-1.5 flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setReveal((r) => !r)}
                title={reveal ? '隐藏密钥' : '显示密钥'}
                className="rounded-md p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                {reveal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => void handleCopy()}
                disabled={!value.trim()}
                title="复制 Token"
                className="rounded-md p-1 text-slate-400 hover:text-slate-600 disabled:opacity-40 dark:hover:text-slate-200"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {onGenerateToken && (
            <button
              type="button"
              disabled={generatingToken}
              onClick={onGenerateToken}
              className={`${btnSecondary} shrink-0`}
              title="在本机自动生成随机 Bearer Token 并保存到配置文件"
            >
              {generatingToken ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
              )}
              <span>{generatingToken ? '生成中...' : '一键生成'}</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
            <KeyRound className="h-3 w-3" />
            <span>仅本机回环地址可直接免密重置 Token</span>
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={btnSecondary}>
              取消
            </button>
            <button type="submit" className={btnPrimary}>
              保存并重连
            </button>
          </div>
        </div>
      </form>
    </ModalDialog>
  );
}
