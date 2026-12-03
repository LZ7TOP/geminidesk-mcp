import React, { useEffect, useState } from 'react';
import { Bot, Save } from 'lucide-react';
import type { SanitizedConfig } from '../../../types';
import { Button, Card, Checkbox, FormInput, IconTile, Switch } from '../../../components/ui';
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
    <Card className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <IconTile tone="purple" size="md" variant="solid">
            <Bot className="h-4 w-4" />
          </IconTile>
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-main)]">
              Antigravity CLI 联动配置
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              配置本机 agy CLI 路径、默认工作区与自动权限策略，供网页端 Gemini 指挥 Antigravity
              模型执行和修改代码。
            </p>
          </div>
        </div>
        <Switch checked={agyEnabled} onChange={setAgyEnabled} label="启用 Antigravity 联动" />
      </div>

      <div className="grid gap-3.5 md:grid-cols-3">
        <FormInput
          kind="text"
          mono
          label="agy 可执行路径"
          value={agyBin}
          onValueChange={setAgyBin}
          placeholder="agy（自动探测 ~/.local/bin/agy）"
        />
        <FormInput
          kind="text"
          mono
          label="默认代码工作区"
          value={agyWorkspace}
          onValueChange={setAgyWorkspace}
          placeholder="留空使用终端默认目录"
        />
        <FormInput
          kind="number"
          label="默认超时时间 (秒)"
          min={15}
          max={1800}
          value={agyTimeoutSec}
          onValueChange={setAgyTimeoutSec}
        />
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        <Checkbox
          variant="card"
          checked={agyAutoApprove}
          onChange={setAgyAutoApprove}
          label="自动批准工具权限"
          description="--dangerously-skip-permissions，无头模式推荐开启"
        />
        <Checkbox
          variant="card"
          checked={agySandbox}
          onChange={setAgySandbox}
          label="启用终端受限沙箱"
          description="启用 --sandbox 限制子进程操作范围"
        />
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
