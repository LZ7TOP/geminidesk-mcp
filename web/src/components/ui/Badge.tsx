import React from 'react';

export function Badge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'ok' | 'warn' | 'err' | 'info';
  className?: string;
}) {
  const palette = {
    neutral:
      'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    ok: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    warn: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30',
    err: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30',
    info: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  }[tone];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${palette} ${className}`}
    >
      {children}
    </span>
  );
}
