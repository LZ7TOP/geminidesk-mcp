import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, Loader2, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'ok' | 'err' | 'info';
}

export function ToastHost({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (toasts.length > 0 && 'showPopover' in el) {
      try {
        if (!el.matches(':popover-open')) {
          (el as unknown as { showPopover: () => void }).showPopover();
        }
      } catch {
        // ignore if already open or unsupported
      }
    } else if (toasts.length === 0 && 'hidePopover' in el) {
      try {
        if (el.matches(':popover-open')) {
          (el as unknown as { hidePopover: () => void }).hidePopover();
        }
      } catch {
        // ignore
      }
    }
  }, [toasts.length]);

  return (
    <div
      ref={ref}
      popover="manual"
      role="region"
      aria-label="系统通知"
      className="toast-region flex flex-col gap-2 items-end max-w-sm"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`pointer-events-auto flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm shadow-lg backdrop-blur-md transition-all ${
            t.tone === 'err'
              ? 'border-red-500/40 bg-red-950/90 text-red-100'
              : t.tone === 'ok'
                ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100'
                : 'border-slate-300 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100'
          }`}
        >
          <span className="leading-snug">{t.message}</span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="关闭通知"
            className="rounded-md p-0.5 opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function ModalDialog({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'w-[min(92vw,720px)]',
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  widthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Progressive fallback for light-dismiss where <dialog closedby="any"> is absent
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  return (
    <dialog
      ref={ref}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={() => {
        if (ref.current) ref.current.returnValue = '';
        onClose();
      }}
      className={widthClass}
    >
      {open && (
        <div className="flex max-h-[88dvh] flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
              >
                {title}
              </h2>
              {subtitle && (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭窗口"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 overflow-auto px-5 py-4">{children}</div>
          {footer && (
            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-5 py-3">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/90 shadow-xs ${className}`}
    >
      {children}
    </section>
  );
}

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

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
}: {
  items: Array<{ value: T; label: string; badge?: string | number }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="tablist"
      className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900 p-1"
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
              active
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span className="rounded-full bg-slate-200/80 dark:bg-slate-700 px-1.5 py-0.2 text-[10px] tabular-nums">
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function CopyBox({
  label,
  value,
  mono = true,
  onCopied,
}: {
  label?: string;
  value: string;
  mono?: boolean;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setCopied(true);
    onCopied?.();
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="space-y-1.5">
      {label && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{label}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? '已复制' : '复制'}</span>
          </button>
        </div>
      )}
      <div className="group relative rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 px-3.5 py-2.5 text-xs text-slate-200">
        <pre className={`overflow-x-auto whitespace-pre-wrap break-all ${mono ? 'font-mono' : ''}`}>
          {value || '-'}
        </pre>
        {!label && (
          <button
            type="button"
            onClick={handleCopy}
            aria-label="复制内容"
            className="absolute top-2 right-2 rounded-lg bg-slate-800/90 p-1.5 text-slate-300 hover:text-white"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>
    </div>
  );
}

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

export function BrandLogo({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id="brand-lsm-bg"
          x1="6"
          y1="4"
          x2="58"
          y2="60"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#6366f1" />
          <stop offset="55%" stopColor="#4f46e5" />
          <stop offset="100%" stopColor="#3730a3" />
        </linearGradient>
        <linearGradient
          id="brand-lsm-accent"
          x1="16"
          y1="16"
          x2="48"
          y2="48"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#c7d2fe" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#brand-lsm-bg)" />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="15.25"
        stroke="#ffffff"
        strokeOpacity="0.18"
        strokeWidth="1.5"
      />
      <path
        d="M17 22L28 32L17 42"
        stroke="url(#brand-lsm-accent)"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M31 42H46" stroke="url(#brand-lsm-accent)" strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="46" cy="21" r="4" fill="#34d399" />
      <circle cx="46" cy="21" r="7" stroke="#34d399" strokeOpacity="0.35" strokeWidth="2" />
    </svg>
  );
}

export { Select, type SelectOption, type SelectProps } from './Select';
export { AuditDetailModal } from './AuditDetailModal';
