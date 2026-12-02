import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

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
