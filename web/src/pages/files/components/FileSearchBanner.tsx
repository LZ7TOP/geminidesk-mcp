import React from 'react';
import { File, Folder } from 'lucide-react';
import { Badge, Card } from '../../../components/ui';
import type { GrepHit, NameHit } from '../types';

export interface FileSearchBannerProps {
  grepHits: GrepHit[] | null;
  nameHits: NameHit[] | null;
  onOpenEditor: (path: string, line?: number) => void;
  onOpenDirectory: (path: string) => void;
}

export function FileSearchBanner({
  grepHits,
  nameHits,
  onOpenEditor,
  onOpenDirectory,
}: FileSearchBannerProps) {
  return (
    <>
      {grepHits && (
        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold">
              代码检索命中：{grepHits.length} 条（点击可直接打开定位编辑）
            </h3>
            <Badge tone="info">精确行号导航</Badge>
          </div>
          <div className="max-h-72 overflow-auto divide-y divide-slate-100 dark:divide-slate-800">
            {grepHits.map((hit, i) => (
              <button
                key={`${hit.path}:${hit.line}:${i}`}
                type="button"
                onClick={() => onOpenEditor(hit.path, hit.line)}
                className="flex w-full items-center justify-between gap-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800/60 px-2 rounded-lg cursor-pointer"
              >
                <span className="font-mono text-indigo-600 dark:text-indigo-400 truncate">
                  {hit.path}:{hit.line}
                </span>
                <span className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400 max-w-md">
                  {hit.text}
                </span>
              </button>
            ))}
          </div>
        </Card>
      )}

      {nameHits && (
        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold">文件名匹配：{nameHits.length} 项</h3>
          </div>
          <div className="max-h-72 overflow-auto divide-y divide-slate-100 dark:divide-slate-800">
            {nameHits.map((hit) => (
              <button
                key={hit.path}
                type="button"
                onClick={() =>
                  hit.type === 'directory' ? onOpenDirectory(hit.path) : onOpenEditor(hit.path)
                }
                className="flex w-full items-center gap-2 py-2 px-2 text-left text-xs font-mono hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-lg cursor-pointer"
              >
                {hit.type === 'directory' ? (
                  <Folder className="h-4 w-4 text-amber-500 shrink-0" />
                ) : (
                  <File className="h-4 w-4 text-slate-400 shrink-0" />
                )}
                <span className="truncate">{hit.path}</span>
              </button>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}
