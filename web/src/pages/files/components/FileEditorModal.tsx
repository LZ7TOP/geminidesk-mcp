import React from 'react';
import { Code2, Save } from 'lucide-react';
import { btnPrimary, btnSecondary, ModalDialog } from '../../../components/ui';
import type { OutlineSymbol } from '../types';

export interface FileEditorModalProps {
  path: string | null;
  content: string;
  meta: string;
  partial: boolean;
  dirty: boolean;
  saving: boolean;
  skeletonSymbols: OutlineSymbol[] | null;
  onContentChange: (value: string) => void;
  onLoadFull: () => void;
  onLoadSkeleton: () => void;
  onClose: () => void;
  onSave: () => void;
}

export function FileEditorModal({
  path,
  content,
  meta,
  partial,
  dirty,
  saving,
  skeletonSymbols,
  onContentChange,
  onLoadFull,
  onLoadSkeleton,
  onClose,
  onSave,
}: FileEditorModalProps) {
  return (
    <ModalDialog
      open={Boolean(path)}
      onClose={onClose}
      title="源码编辑器"
      subtitle={path || ''}
      widthClass="w-[min(94vw,860px)]"
      footer={
        <>
          <span
            className="mr-auto min-w-0 truncate text-[11px] text-slate-500 dark:text-slate-400 text-left"
            title={meta}
          >
            {meta}
          </span>
          {partial && (
            <button
              type="button"
              onClick={onLoadFull}
              className={`${btnSecondary} shrink-0 whitespace-nowrap`}
              title="读取完整文件后才能保存"
            >
              <span>加载全文</span>
            </button>
          )}
          <button
            type="button"
            onClick={onLoadSkeleton}
            className={`${btnSecondary} shrink-0 whitespace-nowrap`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>提取代码骨架</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className={`${btnSecondary} shrink-0 whitespace-nowrap`}
          >
            取消
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={saving || partial || !dirty}
            title={partial ? '当前为局部预览，请先加载全文' : undefined}
            className={`${btnPrimary} shrink-0 whitespace-nowrap`}
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? '保存中...' : '保存文件'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {skeletonSymbols && (
          <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
              <span>语法骨架大纲（带精确行号）</span>
              <span className="font-mono text-[10px] font-normal text-slate-500 dark:text-slate-400">
                {skeletonSymbols.length} 个符号
              </span>
            </div>
            {skeletonSymbols.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">未检测到符号定义</p>
            ) : (
              <ul className="max-h-40 space-y-1 overflow-auto">
                {skeletonSymbols.map((s, idx) => (
                  <li
                    key={`${s.startLine}-${s.name}-${idx}`}
                    className="flex items-start gap-2 font-mono text-[11px] leading-5"
                  >
                    <span className="shrink-0 rounded bg-indigo-500/10 px-1.5 text-indigo-600 dark:text-indigo-300">
                      L{s.startLine}
                      {s.endLine && s.endLine !== s.startLine ? `-${s.endLine}` : ''}
                    </span>
                    <span className="w-[4.5rem] shrink-0 text-slate-400 dark:text-slate-500">
                      {s.kind}
                    </span>
                    <span
                      className="min-w-0 truncate text-slate-700 dark:text-slate-200"
                      title={s.signature || s.name}
                    >
                      {s.signature || s.name}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <textarea
          value={content}
          onChange={(e) => onContentChange(e.target.value)}
          rows={18}
          spellCheck={false}
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
        />
      </div>
    </ModalDialog>
  );
}
