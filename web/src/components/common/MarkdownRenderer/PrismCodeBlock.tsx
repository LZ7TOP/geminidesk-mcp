import { Check, ChevronDown, ChevronRight, Code2, Copy } from 'lucide-react';
import { memo, useMemo, useState } from 'react';

export const PrismCodeBlock = memo(function PrismCodeBlock({
  code,
  lang,
}: {
  code: string;
  lang: string;
}) {
  const [copied, setCopied] = useState(false);
  const lineCount = useMemo(() => (code ? code.split('\n').length : 0), [code]);
  const [folded, setFolded] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="my-3 overflow-hidden rounded-xl border"
      style={{
        borderColor: 'var(--prism-border-strong)',
        background: 'var(--prism-code-bg)',
      }}
    >
      <div
        className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]"
        style={{
          background: 'var(--prism-code-header)',
          borderColor: 'rgba(255,255,255,0.08)',
          color: '#94a3b8',
        }}
      >
        <div className="flex items-center gap-2">
          <Code2 className="h-3.5 w-3.5 text-indigo-400" />
          <span className="font-mono font-semibold uppercase tracking-wide text-slate-200">
            {lang || 'text'}
          </span>
          <span className="text-[10px] text-slate-500">{lineCount} 行</span>
        </div>
        <div className="flex items-center gap-1.5">
          {lineCount >= 24 && (
            <button
              type="button"
              onClick={() => setFolded((f) => !f)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-slate-300 transition hover:bg-white/10"
            >
              {folded ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              {folded ? '展开' : '折叠'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-slate-300 transition hover:bg-white/10"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span className="text-emerald-400">已复制</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>复制</span>
              </>
            )}
          </button>
        </div>
      </div>
      {!folded && (
        <pre className="m-0 overflow-x-auto p-3.5 font-mono text-[12px] leading-relaxed text-slate-100">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
});
