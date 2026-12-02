import React from 'react';
import { Archive, FilePlus2, FolderPlus, Loader2, Search, Trash2, Upload } from 'lucide-react';
import {
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  Card,
  inputCls,
  Select,
} from '../../../components/ui';

export interface FileToolbarProps {
  breadcrumbs: Array<{ label: string; path: string }>;
  rootChips: string[];
  pathInput: string;
  onPathInputChange: (v: string) => void;
  onNavigate: (path: string) => void;
  showHidden: boolean;
  onToggleShowHidden: (checked: boolean) => void;
  uploading: boolean;
  uploadInputRef: React.RefObject<HTMLInputElement | null>;
  onUploadFiles: (files: FileList | null) => void;
  selectedCount: number;
  onZipSelected: () => void;
  onDeleteSelected: () => void;
  onOpenCreate: (kind: 'file' | 'dir') => void;
  searchMode: 'name' | 'content';
  onSearchModeChange: (mode: 'name' | 'content') => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  hasSearchHits: boolean;
  onSearchSubmit: (e: React.FormEvent) => void;
  onClearSearch: () => void;
}

export function FileToolbar({
  breadcrumbs,
  rootChips,
  pathInput,
  onPathInputChange,
  onNavigate,
  showHidden,
  onToggleShowHidden,
  uploading,
  uploadInputRef,
  onUploadFiles,
  selectedCount,
  onZipSelected,
  onDeleteSelected,
  onOpenCreate,
  searchMode,
  onSearchModeChange,
  searchQuery,
  onSearchQueryChange,
  hasSearchHits,
  onSearchSubmit,
  onClearSearch,
}: FileToolbarProps) {
  return (
    <Card className="p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="flex flex-wrap items-center gap-1 text-xs" aria-label="路径导航">
          {breadcrumbs.map((b, idx) => (
            <React.Fragment key={b.path}>
              {idx > 0 && <span className="text-slate-400">/</span>}
              <button
                type="button"
                onClick={() => onNavigate(b.path)}
                className="rounded-lg px-1.5 py-0.5 font-mono text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {b.label}
              </button>
            </React.Fragment>
          ))}
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onOpenCreate('dir')} className={btnSecondary}>
            <FolderPlus className="h-3.5 w-3.5" />
            <span>新建目录</span>
          </button>
          <button type="button" onClick={() => onOpenCreate('file')} className={btnPrimary}>
            <FilePlus2 className="h-3.5 w-3.5" />
            <span>新建文件</span>
          </button>
          <button
            type="button"
            onClick={() => uploadInputRef.current?.click()}
            disabled={uploading}
            className={btnSecondary}
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            <span>{uploading ? '上传中...' : '上传'}</span>
          </button>
          <input
            ref={uploadInputRef}
            type="file"
            multiple
            hidden
            onChange={(e) => onUploadFiles(e.target.files)}
          />
          {selectedCount > 0 && (
            <>
              <button type="button" onClick={onZipSelected} className={btnSecondary}>
                <Archive className="h-3.5 w-3.5" />
                <span>打包 ({selectedCount})</span>
              </button>
              <button type="button" onClick={onDeleteSelected} className={btnDanger}>
                <Trash2 className="h-3.5 w-3.5" />
                <span>删除 ({selectedCount})</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-2.5 lg:grid-cols-12">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onNavigate(pathInput);
          }}
          className="flex items-center gap-2 lg:col-span-6"
        >
          <input
            type="text"
            value={pathInput}
            onChange={(e) => onPathInputChange(e.target.value)}
            placeholder="输入目录路径，如 ~/projects 或 C:\workspace"
            className={`${inputCls} min-w-0 flex-1 font-mono`}
          />
          <button type="submit" className={btnSecondary}>
            跳转
          </button>
        </form>

        <form onSubmit={onSearchSubmit} className="flex items-center gap-2 lg:col-span-6">
          <Select
            value={searchMode}
            onChange={(val) => onSearchModeChange(val as 'name' | 'content')}
            ariaLabel="选择搜索模式"
            className="w-28 shrink-0"
            options={[
              { value: 'name', label: '文件名' },
              { value: 'content', label: '代码行号' },
            ]}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder={searchMode === 'name' ? '搜索文件 glob，如 *.ts' : '全文检索关键字或正则'}
            className={`${inputCls} min-w-0 flex-1`}
          />
          <button type="submit" className={btnPrimary}>
            <Search className="h-3.5 w-3.5" />
            <span>搜索</span>
          </button>
          {hasSearchHits && (
            <button type="button" onClick={onClearSearch} className={btnGhost}>
              清除
            </button>
          )}
        </form>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {rootChips.map((root) => (
            <button
              key={root}
              type="button"
              onClick={() => onNavigate(root)}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 font-mono text-[11px] hover:border-indigo-400 cursor-pointer"
            >
              {root}
            </button>
          ))}
        </div>
        <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={showHidden}
            onChange={(e) => onToggleShowHidden(e.target.checked)}
            className="rounded"
          />
          <span>显示隐藏文件</span>
        </label>
      </div>
    </Card>
  );
}
