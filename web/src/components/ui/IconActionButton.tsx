import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type IconActionTone = 'neutral' | 'blue' | 'emerald' | 'amber' | 'rose';
export type IconActionVariant = 'ghost' | 'surface';
export type IconActionSize = 'sm' | 'md';

const TONE_CLS: Record<IconActionTone, string> = {
  neutral:
    'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-main)]',
  blue: 'text-[#0071e3] dark:text-[#64b5ff] hover:bg-[#0071e3]/10 dark:hover:bg-[#0a84ff]/20',
  emerald: 'text-[#248a3d] dark:text-[#63e686] hover:bg-[#34c759]/12 dark:hover:bg-[#30d158]/20',
  amber: 'text-[#c96a00] dark:text-[#ffd06b] hover:bg-[#ff9f0a]/14 dark:hover:bg-[#ff9f0a]/20',
  rose: 'text-[#ff3b30] dark:text-[#ff6961] hover:bg-[#ff3b30]/10 dark:hover:bg-[#ff453a]/20',
};

const SURFACE_CLS =
  'border border-[var(--border-strong)] bg-[var(--surface-card)] shadow-[0_1px_2px_rgb(0_0_0/0.04)]';

const SIZE_CLS: Record<IconActionSize, string> = {
  sm: 'h-7 w-7',
  md: 'h-8 w-8',
};

export interface IconActionButtonProps extends Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'title'
> {
  label: string;
  tone?: IconActionTone;
  variant?: IconActionVariant;
  size?: IconActionSize;
  tooltipPlacement?: 'top' | 'bottom';
  children: React.ReactNode;
}

export function IconActionButton({
  label,
  tone = 'neutral',
  variant = 'ghost',
  size = 'sm',
  tooltipPlacement = 'top',
  disabled,
  className = '',
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
  children,
  ...rest
}: IconActionButtonProps) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{
    left: number;
    top: number;
    placement: 'top' | 'bottom';
  } | null>(null);

  const updatePos = useCallback(() => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const preferTop = tooltipPlacement === 'top';
    const useBottom = !preferTop || rect.top < 44;
    const centerX = rect.left + rect.width / 2;
    const clampedX = Math.max(48, Math.min(window.innerWidth - 48, centerX));
    setTooltipPos({
      left: clampedX,
      top: useBottom ? rect.bottom + 8 : rect.top - 8,
      placement: useBottom ? 'bottom' : 'top',
    });
  }, [tooltipPlacement]);

  const hide = useCallback(() => setTooltipPos(null), []);

  useEffect(() => {
    if (!tooltipPos) return;
    const onScrollOrResize = () => setTooltipPos(null);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [tooltipPos]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        aria-label={label}
        onMouseEnter={(e) => {
          updatePos();
          onMouseEnter?.(e);
        }}
        onMouseLeave={(e) => {
          hide();
          onMouseLeave?.(e);
        }}
        onFocus={(e) => {
          updatePos();
          onFocus?.(e);
        }}
        onBlur={(e) => {
          hide();
          onBlur?.(e);
        }}
        className={`inline-flex shrink-0 items-center justify-center rounded-full p-0 select-none transition-all duration-150 active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 disabled:opacity-35 disabled:cursor-not-allowed disabled:active:scale-100 cursor-pointer ${SIZE_CLS[size]} ${variant === 'surface' ? SURFACE_CLS : ''} ${TONE_CLS[tone]} ${className}`}
        {...rest}
      >
        {children}
      </button>
      {tooltipPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              left: tooltipPos.left,
              top: tooltipPos.top,
              transform:
                tooltipPos.placement === 'top' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
              zIndex: 9999,
            }}
            className="pointer-events-none whitespace-nowrap rounded-lg bg-[#1d1d1f]/92 dark:bg-[#f5f5f7]/95 px-2.5 py-1 text-[11px] font-medium text-white dark:text-[#1d1d1f] shadow-lg backdrop-blur-md"
          >
            {label}
          </div>,
          document.body,
        )}
    </>
  );
}
