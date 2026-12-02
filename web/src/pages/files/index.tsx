import React, { useState } from 'react';
import { authorizedDownload, callTool, formatBytes } from '../../lib/api';
import styles from './FilesPage.module.css';
import type { FileReadResult, FilesPageProps, OutlineSymbol } from './types';
import { useFilePane } from './hooks/useFilePane';
import { FileToolbar } from './components/FileToolbar';
import { FileSearchBanner } from './components/FileSearchBanner';
import { FilePane } from './components/FilePane';
import { FileEditorModal } from './components/FileEditorModal';
import { DiskUsageModal } from './components/DiskUsageModal';
import { CreateEntryModal } from './components/CreateEntryModal';

export function FilesPage({ config, notify }: FilesPageProps) {
  const pane = useFilePane({ config, notify });

  const [editorPath, setEditorPath] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [editorMeta, setEditorMeta] = useState('');
  const [editorPartial, setEditorPartial] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const [skeletonSymbols, setSkeletonSymbols] = useState<OutlineSymbol[] | null>(null);
  const [savingFile, setSavingFile] = useState(false);

  const [createKind, setCreateKind] = useState<'file' | 'dir' | null>(null);
  const [createName, setCreateName] = useState('');

  const openEditor = async (filePath: string, startLine?: number) => {
    try {
      setSkeletonSymbols(null);
      const windowed = startLine !== undefined;
      const res = await callTool<FileReadResult>(
        'fs_read_file',
        windowed
          ? { path: filePath, startLine: Math.max(1, startLine - 40), endLine: startLine + 120 }
          : { path: filePath },
      );
      const partial = res.startLine > 1 || res.endLine < res.totalLines;
      setEditorPath(res.path);
      setEditorContent(res.content ?? '');
      setEditorPartial(partial);
      setEditorDirty(false);
      setEditorMeta(
        `行数 ${res.totalLines} · 大小 ${formatBytes(res.size)}` +
          (windowed
            ? ` · 已定位到第 ${startLine} 行附近（显示 L${res.startLine}-L${res.endLine}）`
            : '') +
          (partial ? ' · 局部预览，保存前请先加载全文' : ''),
      );
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const closeEditor = () => {
    if (editorDirty && !window.confirm('有未保存的修改，确定关闭吗？')) return;
    setEditorPath(null);
  };

  const handleSaveEditor = async () => {
    if (!editorPath || editorPartial) return;
    setSavingFile(true);
    try {
      await callTool('fs_write_file', { path: editorPath, content: editorContent });
      setEditorDirty(false);
      notify(`已保存 ${editorPath}`, 'ok');
      setEditorPath(null);
      await pane.loadDirectory(pane.currentDir);
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setSavingFile(false);
    }
  };

  const handleLoadSkeleton = async () => {
    if (!editorPath) return;
    try {
      const res = await callTool<{ symbols?: OutlineSymbol[] }>('fs_outline', { path: editorPath });
      setSkeletonSymbols(res.symbols ?? []);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = createName.trim();
    if (!name || !createKind) return;
    const sep = /^[A-Za-z]:/.test(pane.currentDir) || pane.currentDir.includes('\\') ? '\\' : '/';
    const fullPath = `${pane.currentDir.replace(/[\\/]+$/, '')}${sep}${name}`;
    try {
      if (createKind === 'dir') {
        await callTool('fs_create_directory', { path: fullPath });
      } else {
        await callTool('fs_write_file', { path: fullPath, content: '' });
      }
      notify(`已创建 ${name}`, 'ok');
      const wasFile = createKind === 'file';
      setCreateKind(null);
      setCreateName('');
      await pane.loadDirectory(pane.currentDir);
      if (wasFile) await openEditor(fullPath);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  return (
    <div className={styles.container}>
      <FileToolbar
        breadcrumbs={pane.breadcrumbs}
        rootChips={pane.rootChips}
        pathInput={pane.pathInput}
        onPathInputChange={pane.setPathInput}
        onNavigate={(p) => void pane.loadDirectory(p)}
        showHidden={pane.showHidden}
        onToggleShowHidden={pane.setShowHidden}
        uploading={pane.uploading}
        uploadInputRef={pane.uploadInputRef}
        onUploadFiles={(files) => void pane.handleUploadFiles(files)}
        selectedCount={pane.selected.size}
        onZipSelected={() => void pane.handleZipSelected()}
        onDeleteSelected={() => void pane.handleBatchDelete(Array.from(pane.selected))}
        onOpenCreate={(kind) => {
          setCreateKind(kind);
          setCreateName('');
        }}
        searchMode={pane.searchMode}
        onSearchModeChange={pane.setSearchMode}
        searchQuery={pane.searchQuery}
        onSearchQueryChange={pane.setSearchQuery}
        hasSearchHits={Boolean(pane.nameHits || pane.grepHits)}
        onSearchSubmit={(e) => void pane.handleSearch(e)}
        onClearSearch={pane.clearSearch}
      />

      <FileSearchBanner
        grepHits={pane.grepHits}
        nameHits={pane.nameHits}
        onOpenEditor={(p, line) => void openEditor(p, line)}
        onOpenDirectory={(p) => void pane.loadDirectory(p)}
      />

      <FilePane
        currentDir={pane.currentDir}
        loading={pane.loading}
        diskBusy={pane.diskBusy}
        listTruncated={pane.listTruncated}
        treeDirs={pane.treeDirs}
        sortedEntries={pane.sortedEntries}
        selected={pane.selected}
        onSelectChange={pane.setSelected}
        onRefresh={() => void pane.loadDirectory(pane.currentDir)}
        onGoParent={pane.goParentDirectory}
        onOpenDirectory={(p) => void pane.loadDirectory(p)}
        onOpenEditor={(p) => void openEditor(p)}
        onToggleSort={pane.toggleSort}
        onDiskUsage={() => void pane.handleDiskUsage()}
        onDeletePaths={(paths) => void pane.handleBatchDelete(paths)}
        onDownloadFile={(filePath, filename) => {
          void authorizedDownload(
            `/api/files/download?path=${encodeURIComponent(filePath)}`,
            filename,
          ).catch((err) => notify((err as Error).message, 'err'));
        }}
      />

      <FileEditorModal
        path={editorPath}
        content={editorContent}
        meta={editorMeta}
        partial={editorPartial}
        dirty={editorDirty}
        saving={savingFile}
        skeletonSymbols={skeletonSymbols}
        onContentChange={(val) => {
          setEditorContent(val);
          setEditorDirty(true);
        }}
        onLoadFull={() => editorPath && void openEditor(editorPath)}
        onLoadSkeleton={() => void handleLoadSkeleton()}
        onClose={closeEditor}
        onSave={() => void handleSaveEditor()}
      />

      <DiskUsageModal
        diskUsage={pane.diskUsage}
        currentDir={pane.currentDir}
        onClose={() => pane.setDiskUsage(null)}
      />

      <CreateEntryModal
        kind={createKind}
        name={createName}
        currentDir={pane.currentDir}
        onNameChange={setCreateName}
        onClose={() => setCreateKind(null)}
        onSubmit={(e) => void handleCreateSubmit(e)}
      />
    </div>
  );
}

export { FilesPage as FilesView };
