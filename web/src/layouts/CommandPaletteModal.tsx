import React, { useMemo, useState } from 'react';
import type { ViewKey } from '../types';
import { Badge, inputCls, ModalDialog } from '../components/ui';
import { NAV_ITEMS } from './nav';

export interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  onSelectView: (view: ViewKey) => void;
  onQuickStart: () => void;
  onQuickStop: () => void;
}

export function CommandPaletteModal({
  open,
  onClose,
  onSelectView,
  onQuickStart,
  onQuickStop,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: Array<{ label: string; hint: string; action: () => void }> = [
      {
        label: '一键启动全部（隧道 + Token + 自检）',
        hint: 'Quick Start',
        action: onQuickStart,
      },
      {
        label: '一键关闭公网隧道与活跃任务',
        hint: 'Quick Stop',
        action: onQuickStop,
      },
      ...NAV_ITEMS.map((item) => ({
        label: `切换到：${item.label}`,
        hint: item.key,
        action: () => onSelectView(item.key),
      })),
    ];
    if (!q) return list;
    return list.filter(
      (i) => i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q),
    );
  }, [query, onQuickStart, onQuickStop, onSelectView]);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="快捷命令面板"
      widthClass="w-[min(92vw,520px)]"
    >
      <div className="space-y-3">
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索视图或一键操作..."
          className={inputCls}
        />
        <div className="max-h-72 overflow-auto divide-y divide-slate-100 dark:divide-slate-800">
          {results.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                item.action();
                onClose();
                setQuery('');
              }}
              className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <span className="font-medium text-slate-800 dark:text-slate-200">{item.label}</span>
              <Badge>{item.hint}</Badge>
            </button>
          ))}
        </div>
      </div>
    </ModalDialog>
  );
}
