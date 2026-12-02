import React from 'react';
import { Loader2 } from 'lucide-react';

const btnBase =
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl font-medium select-none transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950 disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 cursor-pointer';

export const btnPrimary = `${btnBase} h-9 bg-gradient-to-b from-indigo-500 to-indigo-600 px-3.5 text-xs text-white shadow-sm shadow-indigo-600/20 hover:from-indigo-400 hover:to-indigo-500 focus-visible:ring-indigo-500/60`;
export const btnSecondary = `${btnBase} h-9 border border-slate-200/90 dark:border-slate-700/90 bg-white dark:bg-slate-800/90 px-3.5 text-xs text-slate-700 dark:text-slate-200 shadow-xs hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700/80 focus-visible:ring-indigo-500/40`;
export const btnDanger = `${btnBase} h-9 bg-gradient-to-b from-rose-500 to-rose-600 px-3.5 text-xs text-white shadow-sm shadow-rose-600/20 hover:from-rose-400 hover:to-rose-500 focus-visible:ring-rose-500/60`;
export const btnGhost = `${btnBase} h-8 px-2.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100/90 dark:hover:bg-slate-800/90 hover:text-slate-900 dark:hover:text-white focus-visible:ring-indigo-500/40`;
export const btnSoft = `${btnBase} h-9 bg-indigo-500/10 px-3 text-xs text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/18 focus-visible:ring-indigo-500/40`;
export const btnSuccess = `${btnBase} h-9 bg-gradient-to-b from-emerald-500 to-emerald-600 px-3.5 text-xs text-white shadow-sm shadow-emerald-600/20 hover:from-emerald-400 hover:to-emerald-500 focus-visible:ring-emerald-500/60`;

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'soft' | 'success';
export type ButtonSize = 'xs' | 'sm' | 'md';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
  iconRight?: React.ReactNode;
}

const BUTTON_VARIANT_CLS: Record<ButtonVariant, string> = {
  primary:
    'bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-sm shadow-indigo-600/20 hover:from-indigo-400 hover:to-indigo-500 focus-visible:ring-indigo-500/60',
  secondary:
    'border border-slate-200/90 dark:border-slate-700/90 bg-white dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 shadow-xs hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700/80 focus-visible:ring-indigo-500/40',
  danger:
    'bg-gradient-to-b from-rose-500 to-rose-600 text-white shadow-sm shadow-rose-600/20 hover:from-rose-400 hover:to-rose-500 focus-visible:ring-rose-500/60',
  ghost:
    'text-slate-600 dark:text-slate-300 hover:bg-slate-100/90 dark:hover:bg-slate-800/90 hover:text-slate-900 dark:hover:text-white focus-visible:ring-indigo-500/40',
  soft: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/18 focus-visible:ring-indigo-500/40',
  success:
    'bg-gradient-to-b from-emerald-500 to-emerald-600 text-white shadow-sm shadow-emerald-600/20 hover:from-emerald-400 hover:to-emerald-500 focus-visible:ring-emerald-500/60',
};

const BUTTON_SIZE_CLS: Record<ButtonSize, string> = {
  xs: 'h-7 px-2 text-[11px] rounded-lg',
  sm: 'h-8 px-3 text-xs rounded-xl',
  md: 'h-9 px-3.5 text-xs rounded-xl',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  iconRight,
  disabled,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`${btnBase} ${BUTTON_VARIANT_CLS[variant]} ${BUTTON_SIZE_CLS[size]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : icon}
      {children}
      {!loading && iconRight}
    </button>
  );
}

export const inputCls =
  'min-h-9 w-full rounded-xl border border-slate-200/90 dark:border-slate-700/90 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 transition-colors focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20';
