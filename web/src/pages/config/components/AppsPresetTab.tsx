import React, { useEffect, useState } from 'react';
import { Edit3, Layers, Plus, Trash2 } from 'lucide-react';
import type { AppPreset, SanitizedConfig } from '../../../types';
import { Badge, Button, Card } from '../../../components/ui';
import type { ConfigApplyFn } from '../types';
import { AppPresetModal } from './AppPresetModal';

const EMPTY_PRESET: AppPreset = {
  id: '',
  name: '',
  category: '自定义',
  description: '',
  command: '',
  cwd: '',
};

export interface AppsPresetTabProps {
  config: SanitizedConfig | null;
  saving: boolean;
  applyAndSave: ConfigApplyFn;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function AppsPresetTab({ config, saving, applyAndSave, notify }: AppsPresetTabProps) {
  const [appsEnabled, setAppsEnabled] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<AppPreset>(EMPTY_PRESET);

  useEffect(() => {
    if (config) setAppsEnabled(config.apps.enabled);
  }, [config]);

  const presets = config?.apps.presets || [];

  const openCreate = () => {
    setEditingId(null);
    setDraft(EMPTY_PRESET);
    setModalOpen(true);
  };

  const openEdit = (preset: AppPreset) => {
    setEditingId(preset.id);
    setDraft({
      id: preset.id,
      name: preset.name,
      category: preset.category,
      description: preset.description,
      command: preset.command,
      cwd: preset.cwd || '',
    });
    setModalOpen(true);
  };

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.id.trim() || !draft.name.trim() || !draft.command.trim()) {
      notify('ID、名称和执行命令为必填项', 'err');
      return;
    }
    const entry: AppPreset = {
      id: draft.id.trim(),
      name: draft.name.trim(),
      category: draft.category.trim() || '自定义',
      description: draft.description.trim(),
      command: draft.command.trim(),
      cwd: draft.cwd?.trim() || undefined,
    };
    const nextPresets = [...presets.filter((p) => p.id !== editingId && p.id !== entry.id), entry];
    await applyAndSave(
      { apps: { enabled: appsEnabled, presets: nextPresets } },
      `已保存快捷预设 "${entry.name}"`,
    );
    setModalOpen(false);
  };

  const handleDeletePreset = async (id: string) => {
    const nextPresets = presets.filter((p) => p.id !== id);
    await applyAndSave({ apps: { presets: nextPresets } }, `已删除快捷预设 "${id}"`);
  };

  return (
    <Card className="p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Layers className="h-4 w-4 text-violet-500" />
            <span>常用软件快捷命令预设 ({presets.length})</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            可自由增删针对 Redis、Docker、Nginx、Python、本地脚本等常用软件的一键命令，AI
            与控制台均可直接调用。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={appsEnabled}
              onChange={(e) => {
                const next = e.target.checked;
                setAppsEnabled(next);
                void applyAndSave(
                  { apps: { enabled: next } },
                  `快捷预设模块已${next ? '开启' : '关闭'}`,
                );
              }}
            />
            <span>启用模块</span>
          </label>
          <Button variant="primary" onClick={openCreate} icon={<Plus className="h-3.5 w-3.5" />}>
            新增软件预设
          </Button>
        </div>
      </div>

      {presets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-400">
          当前暂无软件预设，点击右上角「新增软件预设」自定义常用命令。
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {presets.map((p) => (
            <div
              key={p.id}
              className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-xs text-slate-900 dark:text-white">
                    {p.name}
                  </span>
                  <Badge tone="info">{p.category}</Badge>
                </div>
                {p.description && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{p.description}</p>
                )}
                <div className="rounded-lg bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 break-all">
                  {p.command}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="font-mono text-[10px] text-slate-400">ID: {p.id}</span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => openEdit(p)}
                    icon={<Edit3 className="h-3 w-3" />}
                  >
                    编辑
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => void handleDeletePreset(p.id)}
                    icon={<Trash2 className="h-3 w-3 text-rose-500" />}
                  >
                    删除
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <AppPresetModal
        open={modalOpen}
        saving={saving}
        editingId={editingId}
        draft={draft}
        onChange={setDraft}
        onClose={() => setModalOpen(false)}
        onSubmit={(e) => void handleSavePreset(e)}
      />
    </Card>
  );
}
