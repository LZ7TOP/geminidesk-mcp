import React from 'react';
import { Archive, FilePlus2, FolderPlus, Loader2, Search, Trash2, Upload } from 'lucide-react';
import {
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  Card,
  Checkbox,
  FormInput,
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
              {idx > 0 && <span className="text-[var(--text-muted)]">/</span>}
              <button
                type="button"
                onClick={() => onNavigate(b.path)}
                className="rounded-lg px-1.5 py-0.5 font-mono text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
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
          <FormInput
            kind="text"
            mono
            value={pathInput}
            onValueChange={onPathInputChange}
            placeholder="输入目录路径，如 ~/projects 或 C:\workspace"
            className="min-w-0 flex-1"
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
          <FormInput
            kind="search"
            value={searchQuery}
            onValueChange={onSearchQueryChange}
            placeholder={searchMode === 'name' ? '搜索文件 glob，如 *.ts' : '全文检索关键字或正则'}
            className="min-w-0 flex-1"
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
              className="rounded-full border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[#0071e3] hover:text-[#0071e3] transition-colors cursor-pointer"
            >
              {root}
            </button>
          ))}
        </div>
        <Checkbox
          variant="pill"
          checked={showHidden}
          onChange={onToggleShowHidden}
          label="显示隐藏文件"
        />
      </div>
    </Card>
  );
}
