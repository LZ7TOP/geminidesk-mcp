import React from 'react';
import { Loader2 } from 'lucide-react';

const btnBase =
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-full font-medium select-none transition-all duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface-card)] disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100 cursor-pointer';

export const btnPrimary = `${btnBase} h-9 bg-[#0071e3] dark:bg-[#0a84ff] px-4 text-xs text-white shadow-sm shadow-[#0071e3]/20 hover:bg-[#0077ed] dark:hover:bg-[#409cff] focus-visible:ring-[#0071e3]/50`;
export const btnSecondary = `${btnBase} h-9 border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-xs text-[var(--text-main)] shadow-[0_1px_2px_rgb(0_0_0/0.04)] hover:bg-[var(--surface-subtle)] focus-visible:ring-[#0071e3]/35`;
export const btnDanger = `${btnBase} h-9 bg-[#ff3b30] dark:bg-[#ff453a] px-4 text-xs text-white shadow-sm shadow-[#ff3b30]/20 hover:bg-[#e03127] dark:hover:bg-[#ff6961] focus-visible:ring-[#ff3b30]/50`;
export const btnGhost = `${btnBase} h-8 px-2.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-main)] focus-visible:ring-[#0071e3]/35`;
export const btnSoft = `${btnBase} h-9 bg-[#0071e3]/10 dark:bg-[#0a84ff]/18 px-3.5 text-xs font-semibold text-[#0071e3] dark:text-[#64b5ff] hover:bg-[#0071e3]/18 dark:hover:bg-[#0a84ff]/26 focus-visible:ring-[#0071e3]/35`;
export const btnSuccess = `${btnBase} h-9 bg-[#34c759] dark:bg-[#30d158] px-4 text-xs text-white shadow-sm shadow-[#34c759]/20 hover:bg-[#2db84e] focus-visible:ring-[#34c759]/50`;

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
    'bg-[#0071e3] dark:bg-[#0a84ff] text-white shadow-sm shadow-[#0071e3]/20 hover:bg-[#0077ed] dark:hover:bg-[#409cff] focus-visible:ring-[#0071e3]/50',
  secondary:
    'border border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-main)] shadow-[0_1px_2px_rgb(0_0_0/0.04)] hover:bg-[var(--surface-subtle)] focus-visible:ring-[#0071e3]/35',
  danger:
    'bg-[#ff3b30] dark:bg-[#ff453a] text-white shadow-sm shadow-[#ff3b30]/20 hover:bg-[#e03127] dark:hover:bg-[#ff6961] focus-visible:ring-[#ff3b30]/50',
  ghost:
    'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-main)] focus-visible:ring-[#0071e3]/35',
  soft: 'bg-[#0071e3]/10 dark:bg-[#0a84ff]/18 font-semibold text-[#0071e3] dark:text-[#64b5ff] hover:bg-[#0071e3]/18 dark:hover:bg-[#0a84ff]/26 focus-visible:ring-[#0071e3]/35',
  success:
    'bg-[#34c759] dark:bg-[#30d158] text-white shadow-sm shadow-[#34c759]/20 hover:bg-[#2db84e] focus-visible:ring-[#34c759]/50',
};

const BUTTON_SIZE_CLS: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-[11px]',
  sm: 'h-8 px-3 text-xs',
  md: 'h-9 px-4 text-xs',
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
  'min-h-9 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 py-2 text-xs text-[var(--text-main)] placeholder:text-[var(--text-muted)] transition-all focus:border-[#0071e3] dark:focus:border-[#0a84ff] focus:outline-none focus:ring-3 focus:ring-[#0071e3]/18';
