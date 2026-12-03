import React from 'react';
import type { ViewKey } from '../types';
import { IconTile } from '../components/ui';
import { NAV_ITEMS } from './nav';

export interface MobileNavDrawerProps {
  open: boolean;
  view: ViewKey;
  onSelectView: (view: ViewKey) => void;
  onClose: () => void;
}

export function MobileNavDrawer({ open, view, onSelectView, onClose }: MobileNavDrawerProps) {
  if (!open) return null;

  return (
    <nav className="flex flex-wrap gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--surface-glass)] backdrop-blur-2xl p-2.5 md:hidden">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = item.key === view;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => {
              onSelectView(item.key);
              onClose();
            }}
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              active
                ? 'bg-[#0071e3]/12 dark:bg-[#0a84ff]/20 text-[#0071e3] dark:text-[#64b5ff] font-semibold'
                : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
            }`}
          >
            <IconTile tone={item.tone} size="xs" variant={active ? 'solid' : 'soft'}>
              <Icon className="h-3 w-3" />
            </IconTile>
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
