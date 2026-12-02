import React from 'react';
import type { ViewKey } from '../types';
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
    <nav className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 md:hidden">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => {
              onSelectView(item.key);
              onClose();
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
              item.key === view ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
