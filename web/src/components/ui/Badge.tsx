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
      'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
    ok: 'bg-[#34c759]/12 text-[#1d7a36] dark:bg-[#30d158]/18 dark:text-[#63e686] border-[#34c759]/25',
    warn: 'bg-[#ff9f0a]/14 text-[#b25e00] dark:bg-[#ff9f0a]/20 dark:text-[#ffd06b] border-[#ff9f0a]/25',
    err: 'bg-[#ff3b30]/12 text-[#c81e15] dark:bg-[#ff453a]/18 dark:text-[#ff837c] border-[#ff3b30]/25',
    info: 'bg-[#0071e3]/10 text-[#0071e3] dark:bg-[#0a84ff]/20 dark:text-[#64b5ff] border-[#0071e3]/20',
  }[tone];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${palette} ${className}`}
    >
      {children}
    </span>
  );
}
