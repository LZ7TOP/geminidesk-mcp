import React from 'react';
import { btnPrimary, btnSecondary, inputCls, ModalDialog } from '../components/ui';

export interface AuthModalProps {
  open: boolean;
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}

export function AuthModal({ open, value, onChange, onClose, onSubmit }: AuthModalProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Bearer Token 鉴权"
      widthClass="w-[min(90vw,440px)]"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        className="space-y-3"
      >
        <p className="text-xs text-slate-500 dark:text-slate-400">
          服务端当前启用了 HTTP Token 鉴权，请输入与 mcp-config.json 一致的密钥：
        </p>
        <input
          type="password"
          autoFocus
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="输入 Bearer Token"
          className={`${inputCls} font-mono`}
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnSecondary}>
            取消
          </button>
          <button type="submit" className={btnPrimary}>
            保存并重连
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
