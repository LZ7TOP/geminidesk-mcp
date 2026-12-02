import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { memo, useMemo } from 'react';
import './MarkdownRenderer.css';
import { MermaidDiagramBlock } from './MermaidDiagramBlock';
import { PrismCodeBlock } from './PrismCodeBlock';
import { splitMarkdownSegments } from './markdownParser';

marked.setOptions({
  gfm: true,
  breaks: true,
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
        let html = DOMPurify.sanitize(marked.parse(seg.content, { async: false }) as string, {
          ADD_ATTR: ['target', 'rel'],
        });
        const isLastSeg = idx === segments.length - 1;
        if (isStreaming && isLastSeg) {
          const caret = '<span class="prism-stream-caret" aria-hidden="true"></span>';
          const injected = html.replace(
            /(<\/(?:p|li|h[1-6]|blockquote|td|th)>\s*)$/i,
            `${caret}$1`,
          );
          html = injected !== html ? injected : `${html}${caret}`;
        }
        return <div key={`md-${idx}`} dangerouslySetInnerHTML={{ __html: html }} />;
      })}
      {isStreaming && segments.length > 0 && segments[segments.length - 1].type !== 'markdown' && (
        <span className="prism-stream-caret" aria-hidden="true" />
      )}
    </div>
  );
});
