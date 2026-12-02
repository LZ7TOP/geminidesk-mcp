import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Code2,
  Download,
  Eye,
  File,
  FilePlus2,
  Folder,
  FolderPlus,
  HardDrive,
  Link2,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  apiFetch,
  authorizedDownload,
  callTool,
  confirmDangerous,
  formatBytes,
  readFileAsBase64,
} from '../lib/api';
import type { DiskUsageResult, FsEntry, SanitizedConfig } from '../types';
import {
  Badge,
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  Card,
  inputCls,
  ModalDialog,
  Select,
} from '../components/ui';

/** fs_outline 返回的符号结构（与 src/utils/codeOutline.ts 的 CodeSymbol 一致） */
interface OutlineSymbol {
  kind: string;
  name: string;
  signature: string;
  startLine: number;
  endLine: number;
}

interface GrepHit {
  path: string;
  line: number;
  column: number;
  text: string;
}

interface FileReadResult {
  path: string;
  content: string;
  size: number;
  totalLines: number;
  startLine: number;
  endLine: number;
}

// The server caps JSON bodies at 24MB and base64 inflates by 4/3, so raw uploads must stay below this
const MAX_UPLOAD_BYTES = 18 * 1024 * 1024;

function timestampSlug(): string {
  return new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
}

export function FilesView({
  config,
  notify,
}: {
  config: SanitizedConfig | null;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}) {
  const defaultRoot = config?.allowedRoots?.[0] || '~';
  const [currentDir, setCurrentDir] = useState(defaultRoot);
  const [pathInput, setPathInput] = useState(defaultRoot);
  const [showHidden, setShowHidden] = useState(false);
  const [entries, setEntries] = useState<FsEntry[]>([]);
  const [listTruncated, setListTruncated] = useState(false);
  const [treeDirs, setTreeDirs] = useState<FsEntry[]>([]);
  const [sortBy, setSortBy] = useState<'name' | 'size' | 'modifiedAt'>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Search state
  const [searchMode, setSearchMode] = useState<'name' | 'content'>('name');
  const [searchQuery, setSearchQuery] = useState('');
  const [nameHits, setNameHits] = useState<Array<{ path: string; type: string }> | null>(null);
  const [grepHits, setGrepHits] = useState<GrepHit[] | null>(null);

  // Editor modal state
  const [editorPath, setEditorPath] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [editorMeta, setEditorMeta] = useState('');
  const [editorPartial, setEditorPartial] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const [skeletonSymbols, setSkeletonSymbols] = useState<OutlineSymbol[] | null>(null);
  const [savingFile, setSavingFile] = useState(false);

  // Create modal state
  const [createKind, setCreateKind] = useState<'file' | 'dir' | null>(null);
  const [createName, setCreateName] = useState('');

  // Disk usage modal state
  const [diskUsage, setDiskUsage] = useState<DiskUsageResult | null>(null);
  const [diskBusy, setDiskBusy] = useState(false);

  const uploadInputRef = useRef<HTMLInputElement>(null);

  const rootChips = useMemo(() => {
    const roots = config?.allowedRoots || [];
    const isWin = roots.some((r) => /^[A-Za-z]:/.test(r)) || /^[A-Za-z]:/.test(currentDir);
    return Array.from(new Set([...roots, '~', ...(isWin ? ['C:\\'] : ['/tmp'])]));
  }, [config?.allowedRoots, currentDir]);

  const loadDirectory = useCallback(
    async (targetPath: string) => {
      setLoading(true);
      setNameHits(null);
      setGrepHits(null);
      try {
        const res = await callTool<{ directory: string; entries: FsEntry[]; truncated?: boolean }>(
          'fs_list_directory',
          {
            path: targetPath,
            includeHidden: showHidden,
            maxEntries: 500,
          },
        );
        const resolvedDir = res.directory || targetPath;
        setCurrentDir(resolvedDir);
        setPathInput(resolvedDir);
        setEntries(res.entries || []);
        setListTruncated(Boolean(res.truncated));
        setTreeDirs((res.entries || []).filter((e) => e.type === 'directory'));
        setSelected(new Set());
      } catch (err) {
        notify((err as Error).message, 'err');
      } finally {
        setLoading(false);
      }
    },
    [notify, showHidden],
  );

  useEffect(() => {
    void loadDirectory(currentDir || defaultRoot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHidden]);

  const sortedEntries = useMemo(() => {
    const copy = [...entries];
    copy.sort((a, b) => {
      if (a.type === 'directory' && b.type !== 'directory') return -1;
      if (a.type !== 'directory' && b.type === 'directory') return 1;
      let cmp = 0;
      if (sortBy === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortBy === 'size') cmp = a.size - b.size;
      else cmp = a.modifiedAt.localeCompare(b.modifiedAt);
      return sortAsc ? cmp : -cmp;
    });
    return copy;
  }, [entries, sortAsc, sortBy]);

  const breadcrumbs = useMemo(() => {
    const raw = (currentDir || '').trim();
    const winDrive = raw.match(/^([A-Za-z]:)[\\/]?/);
    if (winDrive) {
      const root = `${winDrive[1]}\\`;
      const rest = raw
        .slice(winDrive[0].length)
        .split(/[\\/]+/)
        .filter(Boolean);
      const items = [{ label: root, path: root }];
      let acc = winDrive[1];
      for (const part of rest) {
        acc += `\\${part}`;
        items.push({ label: part, path: acc });
      }
      return items;
    }
    const parts = raw.split('/').filter(Boolean);
    const items = [{ label: '/', path: '/' }];
    let acc = '';
    for (const part of parts) {
      acc += `/${part}`;
      items.push({ label: part, path: acc });
    }
    return items;
  }, [currentDir]);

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
      await loadDirectory(currentDir);
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setSavingFile(false);
    }
  };

  const handleLoadSkeleton = async () => {
    if (!editorPath) return;
    try {
      // 与 fs_outline 返回的 CodeSymbol 结构保持一致：kind / name / signature / startLine / endLine
      const res = await callTool<{ symbols?: OutlineSymbol[] }>('fs_outline', { path: editorPath });
      setSkeletonSymbols(res.symbols ?? []);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setNameHits(null);
      setGrepHits(null);
      return;
    }
    setLoading(true);
    try {
      if (searchMode === 'name') {
        const res = await callTool<{ matches: Array<{ path: string; type: string }> }>(
          'fs_search',
          {
            directory: currentDir,
            pattern: q,
            maxResults: 120,
          },
        );
        setGrepHits(null);
        setNameHits(res.matches || []);
      } else {
        const res = await callTool<{ matches: GrepHit[] }>('fs_search_content', {
          directory: currentDir,
          query: q,
          maxResults: 120,
        });
        setNameHits(null);
        setGrepHits(res.matches || []);
      }
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setLoading(false);
    }
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    const files = fileList ? Array.from(fileList) : [];
    if (uploadInputRef.current) uploadInputRef.current.value = '';
    if (files.length === 0) return;

    const configuredMax = config?.filesystem?.maxWriteBytes;
    const limitBytes = configuredMax ? Math.min(configuredMax, MAX_UPLOAD_BYTES) : MAX_UPLOAD_BYTES;
    const tooLarge = files.filter((f) => f.size > limitBytes);
    const accepted = files.filter((f) => f.size <= limitBytes);
    if (tooLarge.length > 0) {
      notify(
        `已跳过超过 ${formatBytes(limitBytes)} 的文件：${tooLarge.map((f) => f.name).join(', ')}`,
        'err',
      );
    }
    if (accepted.length === 0) return;

    setUploading(true);
    const failed: string[] = [];
    let uploadedCount = 0;
    try {
      for (const file of accepted) {
        try {
          const contentBase64 = await readFileAsBase64(file);
          await apiFetch('/api/files/upload', {
            method: 'POST',
            body: JSON.stringify({
              directory: currentDir,
              filename: file.name,
              contentBase64,
              overwrite: false,
            }),
          });
          uploadedCount += 1;
        } catch (err) {
          failed.push(`${file.name}: ${(err as Error).message}`);
        }
      }
    } finally {
      setUploading(false);
    }

    if (uploadedCount > 0) {
      notify(`已上传 ${uploadedCount} 个文件到 ${currentDir}`, 'ok');
      await loadDirectory(currentDir);
    }
    if (failed.length > 0) {
      notify(`上传失败 ${failed.length} 个：${failed.join('；')}`, 'err');
    }
  };

  const handleBatchDelete = async (paths: string[]) => {
    if (!paths.length) return;
    const preview =
      paths
        .slice(0, 5)
        .map((p) => `\n• ${p}`)
        .join('') + (paths.length > 5 ? `\n…等 ${paths.length} 项` : '');
    if (
      !confirmDangerous(
        config?.ui.requireConfirm,
        `确认删除以下 ${paths.length} 项？此操作不可恢复。${preview}`,
      )
    ) {
      return;
    }
    try {
      await Promise.all(paths.map((p) => callTool('fs_delete', { path: p, recursive: true })));
      notify(`已删除 ${paths.length} 项`, 'ok');
      await loadDirectory(currentDir);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleZipSelected = async () => {
    const paths = Array.from(selected);
    if (!paths.length) {
      notify('请先勾选至少一个文件或文件夹', 'info');
      return;
    }
    try {
      const qs = new URLSearchParams();
      for (const p of paths) qs.append('paths', p);
      const dirName = (currentDir || '').split('/').filter(Boolean).pop() || 'archive';
      await authorizedDownload(
        `/api/files/zip?${qs.toString()}`,
        `${dirName}-${timestampSlug()}.zip`,
      );
      notify('已开始下载压缩包', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleDiskUsage = async () => {
    setDiskBusy(true);
    try {
      const res = await callTool<DiskUsageResult>('fs_disk_usage', { path: currentDir });
      setDiskUsage(res);
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setDiskBusy(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = createName.trim();
    if (!name || !createKind) return;
    const sep = /^[A-Za-z]:/.test(currentDir) || currentDir.includes('\\') ? '\\' : '/';
    const fullPath = `${currentDir.replace(/[\\/]+$/, '')}${sep}${name}`;
    try {
      if (createKind === 'dir') {
        await callTool('fs_create_directory', { path: fullPath });
      } else {
        await callTool('fs_write_file', { path: fullPath, content: '' });
      }
      notify(`已创建 ${name}`, 'ok');
      setCreateKind(null);
      setCreateName('');
      await loadDirectory(currentDir);
      if (createKind === 'file') {
        await openEditor(fullPath);
      }
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <nav className="flex flex-wrap items-center gap-1 text-xs" aria-label="路径导航">
            {breadcrumbs.map((b, idx) => (
              <React.Fragment key={b.path}>
                {idx > 0 && <span className="text-slate-400">/</span>}
                <button
                  type="button"
                  onClick={() => void loadDirectory(b.path)}
                  className="rounded-lg px-1.5 py-0.5 font-mono text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {b.label}
                </button>
              </React.Fragment>
            ))}
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCreateKind('dir');
                setCreateName('');
              }}
              className={btnSecondary}
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>新建目录</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateKind('file');
                setCreateName('');
              }}
              className={btnPrimary}
            >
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
              onChange={(e) => void handleUploadFiles(e.target.files)}
            />
            {selected.size > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void handleZipSelected()}
                  className={btnSecondary}
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>打包 ({selected.size})</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleBatchDelete(Array.from(selected))}
                  className={btnDanger}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>删除 ({selected.size})</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="grid gap-2.5 lg:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadDirectory(pathInput);
            }}
            className="flex items-center gap-2 lg:col-span-6"
          >
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="输入目录路径，如 ~/projects 或 C:\workspace"
              className={`${inputCls} min-w-0 flex-1 font-mono`}
            />
            <button type="submit" className={btnSecondary}>
              跳转
            </button>
          </form>

          <form onSubmit={handleSearch} className="flex items-center gap-2 lg:col-span-6">
            <Select
              value={searchMode}
              onChange={(val) => setSearchMode(val as 'name' | 'content')}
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
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                searchMode === 'name' ? '搜索文件 glob，如 *.ts' : '全文检索关键字或正则'
              }
              className={`${inputCls} min-w-0 flex-1`}
            />
            <button type="submit" className={btnPrimary}>
              <Search className="h-3.5 w-3.5" />
              <span>搜索</span>
            </button>
            {(nameHits || grepHits) && (
              <button
                type="button"
                onClick={() => {
                  setNameHits(null);
                  setGrepHits(null);
                  setSearchQuery('');
                }}
                className={btnGhost}
              >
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
                onClick={() => void loadDirectory(root)}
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
              onChange={(e) => setShowHidden(e.target.checked)}
              className="rounded"
            />
            <span>显示隐藏文件</span>
          </label>
        </div>
      </Card>

      {/* Search Hits Banner if active */}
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
                onClick={() => void openEditor(hit.path, hit.line)}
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
                  hit.type === 'directory'
                    ? void loadDirectory(hit.path)
                    : void openEditor(hit.path)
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

      {/* Dual Pane Workspace */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="p-3 lg:col-span-3 h-[540px] flex flex-col">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs font-semibold">子目录速览</span>
            <button
              type="button"
              onClick={() => void loadDirectory(currentDir)}
              className={btnGhost}
              aria-label="刷新目录"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <div className="flex-1 overflow-auto space-y-1 text-xs">
            <button
              type="button"
              onClick={() => {
                const raw = (currentDir || '').trim();
                const winDrive = raw.match(/^([A-Za-z]:)[\\/]?/);
                if (winDrive) {
                  const rest = raw
                    .slice(winDrive[0].length)
                    .split(/[\\/]+/)
                    .filter(Boolean);
                  const parent =
                    rest.length <= 1
                      ? `${winDrive[1]}\\`
                      : `${winDrive[1]}\\${rest.slice(0, -1).join('\\')}`;
                  void loadDirectory(parent);
                } else {
                  const parent = raw.split('/').slice(0, -1).join('/') || '/';
                  void loadDirectory(parent);
                }
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Folder className="h-3.5 w-3.5" />
              <span>.. 返回上级</span>
            </button>
            {treeDirs.map((dir) => (
              <button
                key={dir.path}
                type="button"
                onClick={() => void loadDirectory(dir.path)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Folder className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                <span className="truncate">{dir.name}</span>
              </button>
            ))}
          </div>
        </Card>

        <Card className="lg:col-span-9 flex flex-col h-[540px] overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 px-4 py-2.5">
            <span className="text-xs font-semibold truncate">
              目录内容 ({sortedEntries.length} 项{listTruncated ? '，已达显示上限' : ''})
            </span>
            <button
              type="button"
              onClick={() => void handleDiskUsage()}
              disabled={diskBusy}
              className={btnGhost}
            >
              <HardDrive className={`h-3.5 w-3.5 ${diskBusy ? 'animate-spin' : ''}`} />
              <span>占用分析</span>
            </button>
          </div>

          <div className="table-scroll flex-1">
            <table className="sticky-table w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="w-9 px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="全选"
                      checked={sortedEntries.length > 0 && selected.size === sortedEntries.length}
                      onChange={(e) => {
                        if (e.target.checked)
                          setSelected(new Set(sortedEntries.map((x) => x.path)));
                        else setSelected(new Set());
                      }}
                    />
                  </th>
                  <th className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (sortBy === 'name') setSortAsc(!sortAsc);
                        else {
                          setSortBy('name');
                          setSortAsc(true);
                        }
                      }}
                      className="font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      名称
                    </button>
                  </th>
                  <th className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (sortBy === 'size') setSortAsc(!sortAsc);
                        else {
                          setSortBy('size');
                          setSortAsc(false);
                        }
                      }}
                      className="font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      大小
                    </button>
                  </th>
                  <th className="px-3 py-2.5 hidden md:table-cell">权限</th>
                  <th className="px-3 py-2.5 hidden sm:table-cell">修改时间</th>
                  <th className="px-3 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {sortedEntries.map((item) => (
                  <tr key={item.path} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={selected.has(item.path)}
                        onChange={(e) => {
                          const next = new Set(selected);
                          if (e.target.checked) next.add(item.path);
                          else next.delete(item.path);
                          setSelected(next);
                        }}
                      />
                    </td>
                    <td className="px-3 py-2 max-w-[260px]">
                      <button
                        type="button"
                        onClick={() =>
                          item.type === 'directory'
                            ? void loadDirectory(item.path)
                            : void openEditor(item.path)
                        }
                        className="flex items-center gap-2 text-left font-medium text-slate-800 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 w-full cursor-pointer"
                      >
                        {item.type === 'directory' ? (
                          <Folder className="h-4 w-4 text-amber-500 shrink-0" />
                        ) : item.type === 'symlink' ? (
                          <Link2 className="h-4 w-4 text-sky-500 shrink-0" />
                        ) : (
                          <File className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate">{item.name}</span>
                      </button>
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {item.type === 'directory' ? '-' : formatBytes(item.size)}
                    </td>
                    <td
                      className="px-3 py-2 font-mono text-slate-500 dark:text-slate-400 hidden md:table-cell whitespace-nowrap"
                      title={item.modeOctal}
                    >
                      {item.modeSymbolic || item.modeOctal || '-'}
                    </td>
                    <td className="px-3 py-2 text-slate-500 dark:text-slate-400 hidden sm:table-cell whitespace-nowrap">
                      {new Date(item.modifiedAt).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {item.type !== 'directory' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void openEditor(item.path)}
                              title="查看/编辑"
                              className={btnGhost}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void authorizedDownload(
                                  `/api/files/download?path=${encodeURIComponent(item.path)}`,
                                  item.name,
                                )
                              }
                              title="下载"
                              className={btnGhost}
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleBatchDelete([item.path])}
                          title="删除"
                          className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* File Editor Dialog */}
      <ModalDialog
        open={Boolean(editorPath)}
        onClose={closeEditor}
        title="源码编辑器"
        subtitle={editorPath || ''}
        widthClass="w-[min(94vw,860px)]"
        footer={
          <>
            <span
              className="mr-auto min-w-0 truncate text-[11px] text-slate-500 dark:text-slate-400 text-left"
              title={editorMeta}
            >
              {editorMeta}
            </span>
            {editorPartial && (
              <button
                type="button"
                onClick={() => editorPath && void openEditor(editorPath)}
                className={`${btnSecondary} shrink-0 whitespace-nowrap`}
                title="读取完整文件后才能保存"
              >
                <span>加载全文</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleLoadSkeleton()}
              className={`${btnSecondary} shrink-0 whitespace-nowrap`}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>提取代码骨架</span>
            </button>
            <button
              type="button"
              onClick={closeEditor}
              className={`${btnSecondary} shrink-0 whitespace-nowrap`}
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void handleSaveEditor()}
              disabled={savingFile || editorPartial || !editorDirty}
              title={editorPartial ? '当前为局部预览，请先加载全文' : undefined}
              className={`${btnPrimary} shrink-0 whitespace-nowrap`}
            >
              <Save className="h-3.5 w-3.5" />
              <span>{savingFile ? '保存中...' : '保存文件'}</span>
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
            value={editorContent}
            onChange={(e) => {
              setEditorContent(e.target.value);
              setEditorDirty(true);
            }}
            rows={18}
            spellCheck={false}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </ModalDialog>

      {/* Disk Usage Dialog */}
      <ModalDialog
        open={Boolean(diskUsage)}
        onClose={() => setDiskUsage(null)}
        title="磁盘占用分析"
        subtitle={diskUsage?.path || currentDir}
        widthClass="w-[min(92vw,560px)]"
      >
        {diskUsage && (
          <div className="space-y-4 text-xs">
            <div>
              <div className="flex items-baseline justify-between">
                <span className="text-slate-500 dark:text-slate-400">分区使用率</span>
                <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                  {diskUsage.partition.usedPercent}%
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-sky-500 transition-all"
                  style={{ width: `${Math.min(100, diskUsage.partition.usedPercent)}%` }}
                />
              </div>
              <div className="mt-2 flex justify-between font-mono text-slate-500 dark:text-slate-400">
                <span>可用 {formatBytes(diskUsage.partition.availableBytes)}</span>
                <span>总容量 {formatBytes(diskUsage.partition.totalBytes)}</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: '文件数', value: diskUsage.directorySummary.fileCount.toLocaleString() },
                { label: '目录数', value: diskUsage.directorySummary.dirCount.toLocaleString() },
                {
                  label: '合计大小',
                  value: formatBytes(diskUsage.directorySummary.totalSizeBytes),
                },
              ].map((m) => (
                <div
                  key={m.label}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-3"
                >
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.label}</div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                    {m.value}
                  </div>
                </div>
              ))}
            </div>
            {diskUsage.directorySummary.truncated && (
              <p className="text-amber-600 dark:text-amber-400">
                文件数超过扫描上限，目录统计结果不完整。
              </p>
            )}
          </div>
        )}
      </ModalDialog>

      {/* Create File / Dir Dialog */}
      <ModalDialog
        open={Boolean(createKind)}
        onClose={() => setCreateKind(null)}
        title={createKind === 'dir' ? '新建文件夹' : '新建文件'}
        subtitle={`当前目录：${currentDir}`}
        widthClass="w-[min(90vw,440px)]"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <input
            type="text"
            autoFocus
            value={createName}
            onChange={(e) => setCreateName(e.target.value)}
            placeholder={createKind === 'dir' ? '输入文件夹名称' : '输入文件名，例如 notes.md'}
            className={inputCls}
            required
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateKind(null)} className={btnSecondary}>
              取消
            </button>
            <button type="submit" className={btnPrimary}>
              创建
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
