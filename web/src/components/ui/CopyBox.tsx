import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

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
