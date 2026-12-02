import type { SanitizedConfig } from '../../types';

/** fs_outline 返回的符号结构（与 src/utils/codeOutline.ts 的 CodeSymbol 一致） */
export interface OutlineSymbol {
  kind: string;
  name: string;
  signature: string;
  startLine: number;
  endLine: number;
}

export interface GrepHit {
  path: string;
  line: number;
  column: number;
  text: string;
}

export interface NameHit {
  path: string;
  type: string;
}

export interface FileReadResult {
  path: string;
  content: string;
  size: number;
  totalLines: number;
  startLine: number;
  endLine: number;
}

export type SortField = 'name' | 'size' | 'modifiedAt';

export interface FilesPageProps {
  config: SanitizedConfig | null;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}
