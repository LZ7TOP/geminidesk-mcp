import DOMPurify from 'dompurify';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  GitBranch,
  Maximize2,
  X,
} from 'lucide-react';
import { marked } from 'marked';
import mermaid from 'mermaid';
import { memo, useEffect, useId, useMemo, useState } from 'react';

marked.setOptions({
  gfm: true,
  breaks: true,
});

interface MarkdownSegment {
  type: 'markdown' | 'code' | 'mermaid';
  content: string;
  lang?: string;
  closed?: boolean;
}

function splitMarkdownSegments(raw: string): MarkdownSegment[] {
  if (!raw) return [];
  const lines = raw.split(/\r?\n/);
  const segments: MarkdownSegment[] = [];
  let mdBuf: string[] = [];
  let inFence = false;
  let fenceLang = '';
  let fenceBuf: string[] = [];

  const flushMd = () => {
    if (mdBuf.length > 0) {
      segments.push({ type: 'markdown', content: mdBuf.join('\n') });
      mdBuf = [];
    }
  };

  for (const line of lines) {
    const fenceMatch = line.match(/^```([a-zA-Z0-9_+-]*)\s*$/);
    if (!inFence && fenceMatch) {
      flushMd();
      inFence = true;
      fenceLang = (fenceMatch[1] || '').toLowerCase();
      fenceBuf = [];
      continue;
    }
    if (inFence && /^```\s*$/.test(line)) {
      const code = fenceBuf.join('\n');
      segments.push({
        type: fenceLang === 'mermaid' ? 'mermaid' : 'code',
        lang: fenceLang || 'text',
        content: code,
        closed: true,
      });
      inFence = false;
      fenceLang = '';
      fenceBuf = [];
      continue;
    }
    if (inFence) {
      fenceBuf.push(line);
    } else {
      mdBuf.push(line);
    }
  }

  if (inFence) {
    segments.push({
      type: fenceLang === 'mermaid' ? 'mermaid' : 'code',
      lang: fenceLang || 'text',
      content: fenceBuf.join('\n'),
      closed: false,
    });
  } else {
    flushMd();
  }

  return segments;
}

const PrismCodeBlock = memo(function PrismCodeBlock({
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

const MermaidDiagramBlock = memo(function MermaidDiagramBlock({
  code,
  isDark,
  closed,
}: {
  code: string;
  isDark: boolean;
  closed: boolean;
}) {
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);

  useEffect(() => {
    if (!closed || !code.trim()) {
      return;
    }
    let cancelled = false;

    const renderDiagram = async () => {
      try {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'loose',
          theme: isDark ? 'dark' : 'neutral',
          fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", Inter, sans-serif',
          themeVariables: isDark
            ? {
                primaryColor: '#312e81',
                primaryTextColor: '#f4f4f6',
                primaryBorderColor: '#6366f1',
                lineColor: '#818cf8',
                secondaryColor: '#1e1b4b',
                tertiaryColor: '#18181b',
                background: 'transparent',
              }
            : {
                primaryColor: '#eef2ff',
                primaryTextColor: '#0f172a',
                primaryBorderColor: '#4f46e5',
                lineColor: '#4f46e5',
                secondaryColor: '#f8fafc',
                tertiaryColor: '#f1f5f9',
                background: 'transparent',
              },
        });
        const uniqueId = `mmd_${reactId}_${Date.now()}`;
        const { svg: rendered } = await mermaid.render(uniqueId, code.trim());
        if (!cancelled) {
          setSvg(rendered);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Mermaid 语法解析失败');
        }
      }
    };

    void renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [code, isDark, closed, reactId]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  const handleDownloadSvg = () => {
    if (!svg) return;
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `diagram-${Date.now()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div
        className="my-3 overflow-hidden rounded-xl border"
        style={{
          borderColor: 'var(--prism-border-strong)',
          background: 'var(--prism-surface)',
        }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]"
          style={{
            background: 'var(--prism-surface-2)',
            borderColor: 'var(--prism-border)',
            color: 'var(--prism-text-muted)',
          }}
        >
          <div
            className="flex items-center gap-1.5 font-medium"
            style={{ color: 'var(--prism-text)' }}
          >
            <GitBranch className="h-3.5 w-3.5" style={{ color: 'var(--prism-accent)' }} />
            <span>Mermaid 流程图</span>
            {!closed && (
              <span
                className="rounded-full px-1.5 py-0.5 text-[10px]"
                style={{ background: 'var(--prism-accent-soft)', color: 'var(--prism-accent)' }}
              >
                绘制中...
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowSource((s) => !s)}
              className="rounded-md px-2 py-0.5 text-[11px] transition hover:opacity-80"
              style={{
                background: showSource ? 'var(--prism-accent-soft)' : 'transparent',
                color: showSource ? 'var(--prism-accent)' : 'var(--prism-text-muted)',
              }}
            >
              {showSource ? '查看图形' : '源码'}
            </button>
            {svg && !showSource && (
              <>
                <button
                  type="button"
                  onClick={() => setZoomOpen(true)}
                  title="全屏放大查看"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:opacity-80"
                  style={{ color: 'var(--prism-text-muted)' }}
                >
                  <Maximize2 className="h-3 w-3" />
                  放大
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSvg}
                  title="导出 SVG"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:opacity-80"
                  style={{ color: 'var(--prism-text-muted)' }}
                >
                  <Download className="h-3 w-3" />
                  SVG
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:opacity-80"
              style={{ color: 'var(--prism-text-muted)' }}
            >
              {copied ? (
                <Check className="h-3 w-3 text-emerald-500" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copied ? '已复制' : '复制'}
            </button>
          </div>
        </div>

        {!closed ? (
          <div className="p-4 text-xs" style={{ color: 'var(--prism-text-muted)' }}>
            <div className="mb-2 flex items-center gap-2">
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-indigo-500" />
              <span>正在流式接收 Mermaid 图表定义，代码块闭合后将自动渲染为矢量流程图…</span>
            </div>
            <pre
              className="m-0 overflow-x-auto rounded-lg p-3 font-mono text-[11.5px]"
              style={{ background: 'var(--prism-code-bg)', color: '#cbd5e1' }}
            >
              {code}
            </pre>
          </div>
        ) : showSource || error ? (
          <div className="p-3">
            {error && (
              <div className="mb-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-500">
                流程图渲染提示：{error}（已回退显示源码）
              </div>
            )}
            <pre
              className="m-0 overflow-x-auto rounded-lg p-3 font-mono text-[12px] text-slate-200"
              style={{ background: 'var(--prism-code-bg)' }}
            >
              {code}
            </pre>
          </div>
        ) : svg ? (
          <div
            className="prism-mermaid-svg overflow-x-auto p-4"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : (
          <div className="p-4 text-xs" style={{ color: 'var(--prism-text-muted)' }}>
            正在渲染流程图…
          </div>
        )}
      </div>

      {zoomOpen && svg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
          onClick={() => setZoomOpen(false)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-5xl overflow-auto rounded-2xl border p-6"
            style={{
              background: 'var(--prism-surface)',
              borderColor: 'var(--prism-border-strong)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="text-sm font-semibold" style={{ color: 'var(--prism-text)' }}>
                Mermaid 流程图预览
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadSvg}
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs"
                  style={{ borderColor: 'var(--prism-border-strong)', color: 'var(--prism-text)' }}
                >
                  <Download className="h-3.5 w-3.5" />
                  导出 SVG
                </button>
                <button
                  type="button"
                  onClick={() => setZoomOpen(false)}
                  className="rounded-lg p-1.5 hover:bg-white/10"
                  style={{ color: 'var(--prism-text-muted)' }}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div
              className="prism-mermaid-svg overflow-auto rounded-xl p-4"
              style={{ background: 'var(--prism-canvas)' }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          </div>
        </div>
      )}
    </>
  );
});

export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  isDark = true,
  isStreaming = false,
}: {
  content: string;
  isDark?: boolean;
  isStreaming?: boolean;
}) {
  const segments = useMemo(() => splitMarkdownSegments(content), [content]);

  return (
    <div className="prism-prose">
      {segments.map((seg, idx) => {
        if (seg.type === 'mermaid') {
          return (
            <MermaidDiagramBlock
              key={`mmd-${idx}`}
              code={seg.content}
              isDark={isDark}
              closed={Boolean(seg.closed)}
            />
          );
        }
        if (seg.type === 'code') {
          return (
            <PrismCodeBlock key={`code-${idx}`} code={seg.content} lang={seg.lang || 'text'} />
          );
        }
        const html = DOMPurify.sanitize(marked.parse(seg.content, { async: false }) as string, {
          ADD_ATTR: ['target', 'rel'],
        });
        return <div key={`md-${idx}`} dangerouslySetInnerHTML={{ __html: html }} />;
      })}
      {isStreaming && <span className="prism-stream-caret" aria-hidden="true" />}
    </div>
  );
});
