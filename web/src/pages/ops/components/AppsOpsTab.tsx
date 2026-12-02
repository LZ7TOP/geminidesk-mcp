import React, { useState } from 'react';
import { Layers, Play, Plus, Trash2 } from 'lucide-react';
import { apiFetch, callTool, confirmDangerous } from '../../../lib/api';
import type { AppPreset, SanitizedConfig } from '../../../types';
import { Badge, btnGhost, btnPrimary, btnSecondary, Card } from '../../../components/ui';
import { AddAppPresetModal } from './AddAppPresetModal';

export interface AppsOpsTabProps {
  config: SanitizedConfig | null;
  onConfigUpdated: (next: SanitizedConfig) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function AppsOpsTab({ config, onConfigUpdated, notify }: AppsOpsTabProps) {
  const [appOutput, setAppOutput] = useState('');
  const [newPresetOpen, setNewPresetOpen] = useState(false);
  const [presetForm, setPresetForm] = useState<AppPreset>({
    id: '',
    name: '',
    category: 'Custom',
    description: '',
    command: '',
  });

  const handleRunPreset = async (presetId: string) => {
    try {
      const res = await callTool<{ stdout?: string; stderr?: string; exitCode?: number }>(
        'apps_run_preset',
        { id: presetId },
      );
      setAppOutput(
        `[Exit ${res.exitCode ?? '-'}]\n${res.stdout || ''}${res.stderr ? `\n[stderr]\n${res.stderr}` : ''}`.trim() ||
          '(无输出)',
      );
      notify(`预设 ${presetId} 执行完成`, res.exitCode === 0 ? 'ok' : 'err');
    } catch (err) {
      const msg = (err as Error).message;
      setAppOutput(`[错误] ${msg}`);
      notify(msg, 'err');
    }
  };

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await callTool('apps_save_preset', {
        action: 'upsert',
        ...presetForm,
        id: presetForm.id.trim() || `custom-${Date.now()}`,
      });
      const cfgRes = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config');
      onConfigUpdated(cfgRes.config);
      setNewPresetOpen(false);
      notify('快捷预设已保存', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleDeletePreset = async (id: string) => {
    if (!confirmDangerous(config?.ui.requireConfirm, `确认删除预设「${id}」？`)) return;
    try {
      await callTool('apps_save_preset', { action: 'delete', id });
      const cfgRes = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config');
      onConfigUpdated(cfgRes.config);
      notify(`已删除预设 ${id}`, 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Layers className="h-4 w-4 text-indigo-500" />
          <span>一键触发本地软件与工具链常用检测/管理指令</span>
        </div>
        <button type="button" onClick={() => setNewPresetOpen(true)} className={btnPrimary}>
          <Plus className="h-3.5 w-3.5" />
          <span>新增快捷预设</span>
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {(config?.apps?.presets || []).map((p) => (
          <Card key={p.id} className="p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Badge tone="info">{p.category}</Badge>
                <button
                  type="button"
                  onClick={() => void handleDeletePreset(p.id)}
                  className="text-slate-400 hover:text-rose-500 cursor-pointer"
                  title="删除预设"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{p.name}</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">{p.description}</p>
              <pre className="rounded-lg bg-slate-100 dark:bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto">
                {p.command}
              </pre>
            </div>
            <button
              type="button"
              onClick={() => void handleRunPreset(p.id)}
              className={btnSecondary}
            >
              <Play className="h-3.5 w-3.5 text-emerald-500" />
              <span>一键运行</span>
            </button>
          </Card>
        ))}
      </div>

      {appOutput && (
        <Card className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold">最近预设执行输出</h3>
            <button type="button" onClick={() => setAppOutput('')} className={btnGhost}>
              清空
            </button>
          </div>
          <pre className="max-h-72 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-200 whitespace-pre-wrap">
            {appOutput}
          </pre>
        </Card>
      )}

      <AddAppPresetModal
        open={newPresetOpen}
        form={presetForm}
        onChange={setPresetForm}
        onClose={() => setNewPresetOpen(false)}
        onSubmit={(e) => void handleSavePreset(e)}
      />
    </div>
  );
}
