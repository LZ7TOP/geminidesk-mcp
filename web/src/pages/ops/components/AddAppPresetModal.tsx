import React from 'react';
import type { AppPreset } from '../../../types';
import { btnPrimary, btnSecondary, FormInput, ModalDialog } from '../../../components/ui';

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
      <form onSubmit={onSubmit} className="space-y-3.5">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormInput
            kind="text"
            required
            label="名称"
            value={form.name}
            onValueChange={(v) => onChange({ ...form, name: v })}
            placeholder="例如：Nginx 状态检测"
          />
          <FormInput
            kind="text"
            required
            label="分类"
            value={form.category}
            onValueChange={(v) => onChange({ ...form, category: v })}
          />
        </div>
        <FormInput
          kind="textarea"
          rows={2}
          label="说明"
          value={form.description}
          onValueChange={(v) => onChange({ ...form, description: v })}
        />
        <FormInput
          kind="text"
          mono
          required
          label="执行命令"
          value={form.command}
          onValueChange={(v) => onChange({ ...form, command: v })}
          placeholder="brew services list"
        />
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
