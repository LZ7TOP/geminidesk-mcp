import React, { useState } from 'react';
import { Check, Copy, KeyRound, Loader2, Sparkles } from 'lucide-react';
import {
  btnPrimary,
  btnSecondary,
  FormInput,
  IconActionButton,
  ModalDialog,
} from '../components/ui';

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
        className="space-y-4"
      >
        <p className="text-xs leading-relaxed text-[var(--text-muted)]">
          {hasAuthToken
            ? '服务端已启用 HTTP Token 鉴权。请输入与 mcp-config.json 一致的密钥，或在本机直接点击「一键生成」重置并自动保存新密钥：'
            : '请输入现有 Bearer Token，或在本机点击「一键生成」自动创建并保存安全鉴权密钥：'}
        </p>

        <div className="flex items-center gap-2">
          <FormInput
            kind="password"
            mono
            autoFocus
            value={value}
            onValueChange={onChange}
            placeholder="输入或一键生成 Bearer Token"
            className="flex-1"
            suffix={
              <IconActionButton
                label="复制 Token"
                disabled={!value.trim()}
                onClick={() => void handleCopy()}
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-[#34c759]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </IconActionButton>
            }
          />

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
                <Sparkles className="h-3.5 w-3.5 text-[#0071e3] dark:text-[#64b5ff]" />
              )}
              <span>{generatingToken ? '生成中...' : '一键生成'}</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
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
