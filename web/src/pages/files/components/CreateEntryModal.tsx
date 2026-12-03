import React from 'react';
import { btnPrimary, btnSecondary, FormInput, ModalDialog } from '../../../components/ui';

export interface CreateEntryModalProps {
  kind: 'file' | 'dir' | null;
  name: string;
  currentDir: string;
  onNameChange: (value: string) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function CreateEntryModal({
  kind,
  name,
  currentDir,
  onNameChange,
  onClose,
  onSubmit,
}: CreateEntryModalProps) {
  return (
    <ModalDialog
      open={Boolean(kind)}
      onClose={onClose}
      title={kind === 'dir' ? '新建文件夹' : '新建文件'}
      subtitle={`当前目录：${currentDir}`}
      widthClass="w-[min(90vw,440px)]"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <FormInput
          kind="text"
          autoFocus
          required
          label={kind === 'dir' ? '文件夹名称' : '文件名称'}
          value={name}
          onValueChange={onNameChange}
          placeholder={kind === 'dir' ? '输入文件夹名称' : '输入文件名，例如 notes.md'}
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnSecondary}>
            取消
          </button>
          <button type="submit" className={btnPrimary}>
            创建
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
