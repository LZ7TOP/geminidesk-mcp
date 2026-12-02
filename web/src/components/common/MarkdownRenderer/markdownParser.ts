export interface MarkdownSegment {
  type: 'markdown' | 'code' | 'mermaid';
  content: string;
  lang?: string;
  closed?: boolean;
}

export function splitMarkdownSegments(raw: string): MarkdownSegment[] {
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
