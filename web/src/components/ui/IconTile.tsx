import React from 'react';

export type IconTone =
  'blue' | 'sky' | 'indigo' | 'purple' | 'emerald' | 'amber' | 'rose' | 'teal' | 'slate';

export type IconTileSize = 'xs' | 'sm' | 'md' | 'lg';

const TONE_SOLID: Record<IconTone, string> = {
  blue: 'bg-gradient-to-br from-[#2997ff] to-[#0071e3] text-white shadow-sm shadow-[#0071e3]/25',
  sky: 'bg-gradient-to-br from-[#5ac8fa] to-[#007aff] text-white shadow-sm shadow-[#007aff]/25',
  indigo: 'bg-gradient-to-br from-[#6e7bf2] to-[#4f46e5] text-white shadow-sm shadow-indigo-500/25',
  purple: 'bg-gradient-to-br from-[#bf5af2] to-[#8944ab] text-white shadow-sm shadow-purple-500/25',
  emerald:
    'bg-gradient-to-br from-[#34c759] to-[#248a3d] text-white shadow-sm shadow-emerald-500/25',
  amber: 'bg-gradient-to-br from-[#ff9f0a] to-[#e07a00] text-white shadow-sm shadow-amber-500/25',
  rose: 'bg-gradient-to-br from-[#ff375f] to-[#d70015] text-white shadow-sm shadow-rose-500/25',
  teal: 'bg-gradient-to-br from-[#40c8e0] to-[#008299] text-white shadow-sm shadow-teal-500/25',
  slate: 'bg-gradient-to-br from-[#636366] to-[#3a3a3c] text-white shadow-sm shadow-black/20',
};

const TONE_SOFT: Record<IconTone, string> = {
  blue: 'bg-[#0071e3]/12 text-[#0071e3] dark:bg-[#0a84ff]/20 dark:text-[#64b5ff]',
  sky: 'bg-sky-500/12 text-sky-600 dark:bg-sky-400/20 dark:text-sky-300',
  indigo: 'bg-indigo-500/12 text-indigo-600 dark:bg-indigo-400/20 dark:text-indigo-300',
  purple: 'bg-purple-500/12 text-purple-600 dark:bg-purple-400/20 dark:text-purple-300',
  emerald: 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/20 dark:text-emerald-300',
  amber: 'bg-amber-500/12 text-amber-600 dark:bg-amber-400/20 dark:text-amber-300',
  rose: 'bg-rose-500/12 text-rose-600 dark:bg-rose-400/20 dark:text-rose-300',
  teal: 'bg-teal-500/12 text-teal-600 dark:bg-teal-400/20 dark:text-teal-300',
  slate: 'bg-black/[0.06] text-[#515154] dark:bg-white/[0.1] dark:text-[#d1d1d6]',
};

const SIZE_CLS: Record<IconTileSize, string> = {
  xs: 'h-6 w-6 rounded-[7px]',
  sm: 'h-7 w-7 rounded-[9px]',
  md: 'h-9 w-9 rounded-[11px]',
  lg: 'h-11 w-11 rounded-[14px]',
};

export interface IconTileProps {
  tone?: IconTone;
  size?: IconTileSize;
  variant?: 'solid' | 'soft';
  className?: string;
  children: React.ReactNode;
}

export function IconTile({
  tone = 'blue',
  size = 'sm',
  variant = 'solid',
  className = '',
  children,
}: IconTileProps) {
  const palette = variant === 'solid' ? TONE_SOLID[tone] : TONE_SOFT[tone];
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ring-1 ring-inset ring-white/15 transition-transform duration-150 ${SIZE_CLS[size]} ${palette} ${className}`}
    >
      {children}
    </span>
  );
}
