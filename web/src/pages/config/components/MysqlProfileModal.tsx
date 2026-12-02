import React from 'react';
import { Button, inputCls, ModalDialog } from '../../../components/ui';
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
      <form id="mysql-profile-form" onSubmit={onSubmit} className="space-y-3 text-xs">
        <label className="block space-y-1">
          <span>档案名称 *</span>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => onChange((d) => ({ ...d, name: e.target.value }))}
            placeholder="如 local / dev / staging"
            className={`${inputCls} font-mono`}
            required
          />
        </label>
        <div className="grid gap-2.5 sm:grid-cols-3">
          <label className="sm:col-span-2 space-y-1">
            <span>主机地址 Host</span>
            <input
              type="text"
              value={draft.host}
              onChange={(e) => onChange((d) => ({ ...d, host: e.target.value }))}
              placeholder="127.0.0.1"
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="space-y-1">
            <span>端口 Port</span>
            <input
              type="number"
              value={draft.port}
              onChange={(e) => onChange((d) => ({ ...d, port: e.target.value }))}
              placeholder="3306"
              className={`${inputCls} font-mono`}
            />
          </label>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2">
          <label className="space-y-1">
            <span>用户名 User</span>
            <input
              type="text"
              value={draft.user}
              onChange={(e) => onChange((d) => ({ ...d, user: e.target.value }))}
              placeholder="root"
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="space-y-1">
            <span>默认数据库（可选）</span>
            <input
              type="text"
              value={draft.database}
              onChange={(e) => onChange((d) => ({ ...d, database: e.target.value }))}
              placeholder="留空不限定"
              className={`${inputCls} font-mono`}
            />
          </label>
        </div>
        <label className="block space-y-1">
          <span>密码 Password{draft.hasPassword ? '（留空保持原密码不变）' : ''}</span>
          <input
            type="password"
            value={draft.password}
            disabled={draft.clearPassword}
            onChange={(e) => onChange((d) => ({ ...d, password: e.target.value }))}
            placeholder={draft.hasPassword ? '••••••••（留空不修改）' : '可选'}
            className={`${inputCls} font-mono`}
          />
        </label>
        {draft.hasPassword && (
          <label className="inline-flex items-center gap-2 text-xs text-slate-500 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.clearPassword}
              onChange={(e) =>
                onChange((d) => ({ ...d, clearPassword: e.target.checked, password: '' }))
              }
            />
            <span>清空已有密码</span>
          </label>
        )}
      </form>
    </ModalDialog>
  );
}
