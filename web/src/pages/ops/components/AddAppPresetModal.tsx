import React from 'react';
import type { AppPreset } from '../../../types';
import { btnPrimary, btnSecondary, inputCls, ModalDialog } from '../../../components/ui';

export interface AddAppPresetModalProps {
  open: boolean;
  form: AppPreset;
  onChange: (next: AppPreset) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function AddAppPresetModal({
  open,
  form,
  onChange,
  onClose,
  onSubmit,
}: AddAppPresetModalProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="新增软件快捷预设"
      widthClass="w-[min(92vw,520px)]"
    >
      <form onSubmit={onSubmit} className="space-y-3 text-xs">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span>名称</span>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => onChange({ ...form, name: e.target.value })}
              placeholder="例如：Nginx 状态检测"
              className={inputCls}
            />
          </label>
          <label className="space-y-1">
            <span>分类</span>
            <input
              type="text"
              required
              value={form.category}
              onChange={(e) => onChange({ ...form, category: e.target.value })}
              className={inputCls}
            />
          </label>
        </div>
        <label className="block space-y-1">
          <span>说明</span>
          <input
            type="text"
            value={form.description}
            onChange={(e) => onChange({ ...form, description: e.target.value })}
            className={inputCls}
          />
        </label>
        <label className="block space-y-1">
          <span>执行命令</span>
          <input
            type="text"
            required
            value={form.command}
            onChange={(e) => onChange({ ...form, command: e.target.value })}
            placeholder="brew services list"
            className={`${inputCls} font-mono`}
          />
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={btnSecondary}>
            取消
          </button>
          <button type="submit" className={btnPrimary}>
            保存预设
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
