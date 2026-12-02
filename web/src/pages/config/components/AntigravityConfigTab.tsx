import React, { useEffect, useState } from 'react';
import { Bot, Save } from 'lucide-react';
import type { SanitizedConfig } from '../../../types';
import { Button, Card, inputCls } from '../../../components/ui';
import type { ConfigApplyFn } from '../types';

export interface AntigravityConfigTabProps {
  config: SanitizedConfig | null;
  saving: boolean;
  applyAndSave: ConfigApplyFn;
}

export function AntigravityConfigTab({ config, saving, applyAndSave }: AntigravityConfigTabProps) {
  const [agyEnabled, setAgyEnabled] = useState(true);
  const [agyBin, setAgyBin] = useState('agy');
  const [agyWorkspace, setAgyWorkspace] = useState('');
  const [agyTimeoutSec, setAgyTimeoutSec] = useState('300');
  const [agyAutoApprove, setAgyAutoApprove] = useState(true);
  const [agySandbox, setAgySandbox] = useState(false);

  useEffect(() => {
    if (!config?.antigravity) return;
    setAgyEnabled(config.antigravity.enabled);
    setAgyBin(config.antigravity.binaryPath || 'agy');
    setAgyWorkspace(config.antigravity.defaultWorkspace || '');
    setAgyTimeoutSec(String(config.antigravity.defaultTimeoutSec));
    setAgyAutoApprove(config.antigravity.autoApprovePermissions);
    setAgySandbox(config.antigravity.sandbox);
  }, [config]);

  return (
    <Card className="p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Bot className="h-4 w-4 text-indigo-500" />
            <span>Antigravity CLI 联动配置</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            配置本机 agy CLI 路径、默认工作区与自动权限策略，供网页端 Gemini 指挥 Antigravity
            模型执行和修改代码。
          </p>
        </div>
        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={agyEnabled}
            onChange={(e) => setAgyEnabled(e.target.checked)}
          />
          <span>启用 Antigravity 联动</span>
        </label>
      </div>

      <div className="grid gap-3 md:grid-cols-3 text-xs">
        <label className="space-y-1">
          <span className="text-slate-500 dark:text-slate-400">agy 可执行路径</span>
          <input
            type="text"
            value={agyBin}
            onChange={(e) => setAgyBin(e.target.value)}
            placeholder="agy（自动探测 ~/.local/bin/agy）"
            className={`${inputCls} font-mono`}
          />
        </label>
        <label className="space-y-1">
          <span className="text-slate-500 dark:text-slate-400">默认代码工作区</span>
          <input
            type="text"
            value={agyWorkspace}
            onChange={(e) => setAgyWorkspace(e.target.value)}
            placeholder="留空使用终端默认目录"
            className={`${inputCls} font-mono`}
          />
        </label>
        <label className="space-y-1">
          <span className="text-slate-500 dark:text-slate-400">默认超时时间 (秒)</span>
          <input
            type="number"
            min={15}
            max={1800}
            value={agyTimeoutSec}
            onChange={(e) => setAgyTimeoutSec(e.target.value)}
            className={`${inputCls} font-mono`}
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-5 text-xs text-slate-600 dark:text-slate-300">
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={agyAutoApprove}
            onChange={(e) => setAgyAutoApprove(e.target.checked)}
          />
          <span>自动批准工具权限（--dangerously-skip-permissions，无头模式推荐开启）</span>
        </label>
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={agySandbox}
            onChange={(e) => setAgySandbox(e.target.checked)}
          />
          <span>启用终端受限沙箱（--sandbox）</span>
        </label>
      </div>

      <div className="flex justify-end">
        <Button
          variant="primary"
          loading={saving}
          onClick={() =>
            void applyAndSave(
              {
                antigravity: {
                  enabled: agyEnabled,
                  binaryPath: agyBin.trim() || 'agy',
                  defaultWorkspace: agyWorkspace.trim() || undefined,
                  defaultTimeoutSec: Math.min(1800, Math.max(15, Number(agyTimeoutSec) || 300)),
                  autoApprovePermissions: agyAutoApprove,
                  sandbox: agySandbox,
                },
              },
              'Antigravity 联动配置已保存并热更新',
            )
          }
          icon={<Save className="h-3.5 w-3.5" />}
        >
          保存 Antigravity 配置
        </Button>
      </div>
    </Card>
  );
}
