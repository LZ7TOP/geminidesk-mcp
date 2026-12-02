import path from 'node:path';

export interface CodeSymbol {
  kind:
    | 'class'
    | 'interface'
    | 'type'
    | 'enum'
    | 'function'
    | 'method'
    | 'const'
    | 'struct'
    | 'heading'
    | 'key';
  name: string;
  signature: string;
  startLine: number;
  endLine: number;
}

function findBraceBlockEnd(lines: string[], startIndex: number): number {
  let depth = 0;
  let seenOpen = false;
  for (let i = startIndex; i < lines.length; i += 1) {
    const line = lines[i];
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let escaped = false;

    for (let j = 0; j < line.length; j += 1) {
      const ch = line[j];
      const next = line[j + 1];

      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (!inSingle && !inDouble && !inTemplate && ch === '/' && next === '/') {
        break;
      }
      if (!inDouble && !inTemplate && ch === "'") {
        inSingle = !inSingle;
        continue;
      }
      if (!inSingle && !inTemplate && ch === '"') {
        inDouble = !inDouble;
        continue;
      }
      if (!inSingle && !inDouble && ch === '`') {
        inTemplate = !inTemplate;
        continue;
      }
      if (inSingle || inDouble || inTemplate) continue;

      if (ch === '{') {
        depth += 1;
        seenOpen = true;
      } else if (ch === '}') {
        depth -= 1;
        if (seenOpen && depth <= 0) {
          return i + 1;
        }
      }
    }
  }
  return startIndex + 1;
}

function findIndentBlockEnd(lines: string[], startIndex: number): number {
  const baseIndent = lines[startIndex].search(/\S/);
  if (baseIndent < 0) return startIndex + 1;
  let lastNonEmpty = startIndex;

  for (let i = startIndex + 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = lines[i].search(/\S/);
    if (indent <= baseIndent) {
      return lastNonEmpty + 1;
    }
    lastNonEmpty = i;
  }
  return lastNonEmpty + 1;
}

export function extractCodeOutline(
  filePath: string,
  content: string,
): {
  language: string;
  totalLines: number;
  symbols: CodeSymbol[];
} {
  const ext = path.extname(filePath).toLowerCase();
  const lines = content.split(/\r?\n/);
  const symbols: CodeSymbol[] = [];

  if (ext === '.md' || ext === '.mdx') {
    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(/^(#{1,6})\s+(.+)$/);
      if (m) {
        symbols.push({
          kind: 'heading',
          name: m[2].trim(),
          signature: lines[i].trim(),
          startLine: i + 1,
          endLine: i + 1,
        });
      }
    }
    return { language: 'markdown', totalLines: lines.length, symbols };
  }

  if (ext === '.py') {
    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(/^\s*(async\s+def|def|class)\s+([A-Za-z_][A-Za-z0-9_]*)(.*)$/);
      if (m) {
        symbols.push({
          kind: m[1] === 'class' ? 'class' : 'function',
          name: m[2],
          signature: lines[i].trim(),
          startLine: i + 1,
          endLine: findIndentBlockEnd(lines, i),
        });
      }
    }
    return { language: 'python', totalLines: lines.length, symbols };
  }

  if (ext === '.json') {
    try {
      const parsed = JSON.parse(content) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const key of Object.keys(parsed)) {
          const idx = lines.findIndex((l) => l.includes(`"${key}"`));
          symbols.push({
            kind: 'key',
            name: key,
            signature: key,
            startLine: idx >= 0 ? idx + 1 : 1,
            endLine: idx >= 0 ? idx + 1 : 1,
          });
        }
      }
    } catch {
      // Ignore malformed JSON
    }
    return { language: 'json', totalLines: lines.length, symbols };
  }

  // Brace-based languages (TS/JS/Go/Rust/Java/C/C++)
  const patterns: Array<{ regex: RegExp; kind: CodeSymbol['kind'] }> = [
    {
      regex: /^(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/,
      kind: 'class',
    },
    { regex: /^(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/, kind: 'interface' },
    { regex: /^(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*=/, kind: 'type' },
    { regex: /^(?:export\s+)?enum\s+([A-Za-z_$][\w$]*)/, kind: 'enum' },
    {
      regex: /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/,
      kind: 'function',
    },
    {
      regex:
        /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/,
      kind: 'function',
    },
    { regex: /^func\s+(?:\([^)]+\)\s*)?([A-Za-z_][\w]*)\s*\(/, kind: 'function' },
    { regex: /^(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_][\w]*)/, kind: 'function' },
    { regex: /^(?:pub\s+)?(?:struct|enum|trait|impl)\s+([A-Za-z_][\w]*)/, kind: 'struct' },
    {
      regex:
        /^(?:public|private|protected)?\s*(?:static\s+)?(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^;]*\)\s*(?::\s*[^{]+)?\{/,
      kind: 'method',
    },
  ];

  const skipNames = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'constructor']);

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (
      !trimmed ||
      trimmed.startsWith('//') ||
      trimmed.startsWith('*') ||
      trimmed.startsWith('/*')
    ) {
      continue;
    }

    for (const { regex, kind } of patterns) {
      const m = trimmed.match(regex);
      if (m && m[1]) {
        if (kind === 'method' && skipNames.has(m[1])) continue;
        symbols.push({
          kind,
          name: m[1],
          signature: trimmed.length > 140 ? `${trimmed.slice(0, 140)}...` : trimmed,
          startLine: i + 1,
          endLine: findBraceBlockEnd(lines, i),
        });
        break;
      }
    }
  }

  return {
    language: ext.replace(/^\./, '') || 'text',
    totalLines: lines.length,
    symbols,
  };
}
