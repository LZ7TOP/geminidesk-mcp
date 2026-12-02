import React, { useEffect, useState } from 'react';
import { Save, Shield, Unlock } from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import type { AccessMode, SanitizedConfig } from '../../../types';
import { Badge, btnPrimary, btnSecondary, Card, inputCls, Select } from '../../../components/ui';

export interface PolicySecurityTabProps {
  config: SanitizedConfig | null;
  onConfigUpdated: (next: SanitizedConfig) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function PolicySecurityTab({ config, onConfigUpdated, notify }: PolicySecurityTabProps) {
  const [accessMode, setAccessMode] = useState<AccessMode>(config?.accessMode || 'full');
  const [allowedRootsText, setAllowedRootsText] = useState((config?.allowedRoots || []).join('\n'));
  const [blockedPathsText, setBlockedPathsText] = useState((config?.blockedPaths || []).join('\n'));
  const [requireConfirm, setRequireConfirm] = useState(Boolean(config?.ui?.requireConfirm));

  useEffect(() => {
    if (!config) return;
    setAccessMode(config.accessMode);
    setAllowedRootsText((config.allowedRoots || []).join('\n'));
    setBlockedPathsText((config.blockedPaths || []).join('\n'));
    setRequireConfirm(Boolean(config.ui.requireConfirm));
  }, [config]);

  const handleSavePolicy = async (overrideMode?: AccessMode) => {
    const mode = overrideMode ?? accessMode;
    try {
      const res = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config', {
        method: 'PUT',
        body: JSON.stringify({
          accessMode: mode,
          allowedRoots: allowedRootsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          blockedPaths: blockedPathsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          ui: { requireConfirm },
        }),
      });
      await apiFetch('/api/config/save', { method: 'POST', body: '{}' });
      setAccessMode(mode);
      onConfigUpdated(res.config);
      notify('权限策略已保存并热更新生效', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-indigo-500" />
          <h3 className="text-sm font-semibold">访问权限模式</h3>
          <Badge tone={accessMode === 'full' ? 'ok' : 'warn'}>
            {accessMode === 'full' ? '完全开放 (full)' : '目录白名单 (restricted)'}
          </Badge>
        </div>
        <button
          type="button"
          onClick={() => void handleSavePolicy('full')}
          className={btnSecondary}
        >
          <Unlock className="h-3.5 w-3.5 text-emerald-500" />
          <span>一键全部放开 (full)</span>
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 text-xs">
        <div className="space-y-1">
          <span className="block">运行权限模式</span>
          <Select
            value={accessMode}
            onChange={(val) => setAccessMode(val as AccessMode)}
            ariaLabel="选择运行权限模式"
            className="w-full"
            options={[
              {
                value: 'full',
                label: 'full（完全开放）',
                description: '允许访问全部本机目录（blockedPaths 仍生效）',
              },
              {
                value: 'restricted',
                label: 'restricted（白名单受限）',
                description: '仅限下方 allowedRoots 根目录内读写',
              },
            ]}
          />
        </div>
        <div className="flex items-end pb-1">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={requireConfirm}
              onChange={(e) => setRequireConfirm(e.target.checked)}
            />
            <span>危险操作需弹窗二次确认</span>
          </label>
        </div>
        <label className="space-y-1">
          <span>允许根目录白名单（每行一个）</span>
          <textarea
            rows={4}
            value={allowedRootsText}
            onChange={(e) => setAllowedRootsText(e.target.value)}
            className={`${inputCls} font-mono`}
          />
        </label>
        <label className="space-y-1">
          <span>显式屏蔽路径（每行一个，优先生效）</span>
          <textarea
            rows={4}
            value={blockedPathsText}
            onChange={(e) => setBlockedPathsText(e.target.value)}
            className={`${inputCls} font-mono`}
          />
        </label>
      </div>

      <button type="button" onClick={() => void handleSavePolicy()} className={btnPrimary}>
        <Save className="h-3.5 w-3.5" />
        <span>保存并热更新策略</span>
      </button>
    </Card>
  );
}
