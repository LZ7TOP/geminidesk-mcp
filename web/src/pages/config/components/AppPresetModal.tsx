import React from 'react';
import type { AppPreset } from '../../../types';
import { Button, inputCls, ModalDialog } from '../../../components/ui';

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
      <form id="app-preset-form" onSubmit={onSubmit} className="space-y-3 text-xs">
        <div className="grid gap-2.5 sm:grid-cols-2">
          <label className="space-y-1">
            <span>唯一 ID *</span>
            <input
              type="text"
              value={draft.id}
              onChange={(e) => onChange((d) => ({ ...d, id: e.target.value }))}
              placeholder="如 redis-ping"
              className={`${inputCls} font-mono`}
              required
            />
          </label>
          <label className="space-y-1">
            <span>分类</span>
            <input
              type="text"
              value={draft.category}
              onChange={(e) => onChange((d) => ({ ...d, category: e.target.value }))}
              placeholder="如 Redis / Docker / 自定义"
              className={inputCls}
            />
          </label>
        </div>
        <label className="block space-y-1">
          <span>展示名称 *</span>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => onChange((d) => ({ ...d, name: e.target.value }))}
            placeholder="如 检查 Redis 状态"
            className={inputCls}
            required
          />
        </label>
        <label className="block space-y-1">
          <span>执行命令 *</span>
          <input
            type="text"
            value={draft.command}
            onChange={(e) => onChange((d) => ({ ...d, command: e.target.value }))}
            placeholder="如 redis-cli ping && redis-cli dbsize"
            className={`${inputCls} font-mono`}
            required
          />
        </label>
        <label className="block space-y-1">
          <span>固定工作目录（可选）</span>
          <input
            type="text"
            value={draft.cwd || ''}
            onChange={(e) => onChange((d) => ({ ...d, cwd: e.target.value }))}
            placeholder="留空使用终端默认目录"
            className={`${inputCls} font-mono`}
          />
        </label>
        <label className="block space-y-1">
          <span>功能说明（可选）</span>
          <input
            type="text"
            value={draft.description}
            onChange={(e) => onChange((d) => ({ ...d, description: e.target.value }))}
            placeholder="简短描述该快捷命令的用途"
            className={inputCls}
          />
        </label>
      </form>
    </ModalDialog>
  );
}
