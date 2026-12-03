import React from 'react';
import type { AppPreset } from '../../../types';
import { Button, FormInput, ModalDialog } from '../../../components/ui';

export interface AppPresetModalProps {
  open: boolean;
  saving: boolean;
  editingId: string | null;
  draft: AppPreset;
  onChange: React.Dispatch<React.SetStateAction<AppPreset>>;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function AppPresetModal({
  open,
  saving,
  editingId,
  draft,
  onChange,
  onClose,
  onSubmit,
}: AppPresetModalProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={editingId ? `编辑软件预设: ${editingId}` : '新增软件快捷预设'}
      widthClass="w-[min(92vw,540px)]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" loading={saving} type="submit" form="app-preset-form">
            保存预设
          </Button>
        </>
      }
    >
      <form id="app-preset-form" onSubmit={onSubmit} className="space-y-3.5">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormInput
            kind="text"
            mono
            required
            label="唯一 ID"
            value={draft.id}
            onValueChange={(v) => onChange((d) => ({ ...d, id: v }))}
            placeholder="如 redis-ping"
          />
          <FormInput
            kind="text"
            label="分类"
            value={draft.category}
            onValueChange={(v) => onChange((d) => ({ ...d, category: v }))}
            placeholder="如 Redis / Docker / 自定义"
          />
        </div>
        <FormInput
          kind="text"
          required
          label="展示名称"
          value={draft.name}
          onValueChange={(v) => onChange((d) => ({ ...d, name: v }))}
          placeholder="如 检查 Redis 状态"
        />
        <FormInput
          kind="text"
          mono
          required
          label="执行命令"
          value={draft.command}
          onValueChange={(v) => onChange((d) => ({ ...d, command: v }))}
          placeholder="如 redis-cli ping && redis-cli dbsize"
        />
        <FormInput
          kind="text"
          mono
          label="固定工作目录（可选）"
          value={draft.cwd || ''}
          onValueChange={(v) => onChange((d) => ({ ...d, cwd: v }))}
          placeholder="留空使用终端默认目录"
        />
        <FormInput
          kind="textarea"
          rows={2}
          label="功能说明（可选）"
          value={draft.description}
          onValueChange={(v) => onChange((d) => ({ ...d, description: v }))}
          placeholder="简短描述该快捷命令的用途"
        />
      </form>
    </ModalDialog>
  );
}
