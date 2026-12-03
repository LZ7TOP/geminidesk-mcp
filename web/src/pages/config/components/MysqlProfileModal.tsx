import React from 'react';
import { Button, Checkbox, FormInput, ModalDialog } from '../../../components/ui';
import type { MysqlProfileDraft } from '../types';

export interface MysqlProfileModalProps {
  open: boolean;
  saving: boolean;
  draft: MysqlProfileDraft;
  onChange: React.Dispatch<React.SetStateAction<MysqlProfileDraft>>;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function MysqlProfileModal({
  open,
  saving,
  draft,
  onChange,
  onClose,
  onSubmit,
}: MysqlProfileModalProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={draft.originalName ? `编辑 MySQL 档案: ${draft.originalName}` : '新增 MySQL 连接档案'}
      widthClass="w-[min(92vw,520px)]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" loading={saving} type="submit" form="mysql-profile-form">
            保存档案
          </Button>
        </>
      }
    >
      <form id="mysql-profile-form" onSubmit={onSubmit} className="space-y-3.5">
        <FormInput
          kind="text"
          mono
          required
          label="档案名称"
          value={draft.name}
          onValueChange={(v) => onChange((d) => ({ ...d, name: v }))}
          placeholder="如 local / dev / staging"
        />
        <div className="grid gap-3 sm:grid-cols-3">
          <FormInput
            kind="text"
            mono
            label="主机地址 Host"
            value={draft.host}
            onValueChange={(v) => onChange((d) => ({ ...d, host: v }))}
            placeholder="127.0.0.1"
            className="sm:col-span-2"
          />
          <FormInput
            kind="number"
            label="端口 Port"
            value={draft.port}
            onValueChange={(v) => onChange((d) => ({ ...d, port: v }))}
            placeholder="3306"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormInput
            kind="text"
            mono
            label="用户名 User"
            value={draft.user}
            onValueChange={(v) => onChange((d) => ({ ...d, user: v }))}
            placeholder="root"
          />
          <FormInput
            kind="text"
            mono
            label="默认数据库（可选）"
            value={draft.database}
            onValueChange={(v) => onChange((d) => ({ ...d, database: v }))}
            placeholder="留空不限定"
          />
        </div>
        <FormInput
          kind="password"
          mono
          label={`密码 Password${draft.hasPassword ? '（留空保持原密码不变）' : ''}`}
          value={draft.password}
          disabled={draft.clearPassword}
          onValueChange={(v) => onChange((d) => ({ ...d, password: v }))}
          placeholder={draft.hasPassword ? '••••••••（留空不修改）' : '可选'}
        />
        {draft.hasPassword && (
          <Checkbox
            checked={draft.clearPassword}
            onChange={(checked) =>
              onChange((d) => ({ ...d, clearPassword: checked, password: '' }))
            }
            label="清空已有密码"
          />
        )}
      </form>
    </ModalDialog>
  );
}
