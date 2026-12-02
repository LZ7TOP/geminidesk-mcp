import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  apiFetch,
  authorizedDownload,
  callTool,
  confirmDangerous,
  formatBytes,
  readFileAsBase64,
} from '../../../lib/api';
import type { DiskUsageResult, FsEntry, SanitizedConfig } from '../../../types';
import type { GrepHit, NameHit, SortField } from '../types';

// The server caps JSON bodies at 24MB and base64 inflates by 4/3, so raw uploads must stay below this
const MAX_UPLOAD_BYTES = 18 * 1024 * 1024;

function timestampSlug(): string {
  return new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
}

export function useFilePane({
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
  const [sortBy, setSortBy] = useState<SortField>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [searchMode, setSearchMode] = useState<'name' | 'content'>('name');
  const [searchQuery, setSearchQuery] = useState('');
  const [nameHits, setNameHits] = useState<NameHit[] | null>(null);
  const [grepHits, setGrepHits] = useState<GrepHit[] | null>(null);

  const [diskUsage, setDiskUsage] = useState<DiskUsageResult | null>(null);
  const [diskBusy, setDiskBusy] = useState(false);

  const uploadInputRef = useRef<HTMLInputElement>(null);

  const rootChips = useMemo(() => {
    const roots = config?.allowedRoots || [];
    const allPaths = [...roots, currentDir].filter(Boolean);
    const drives = allPaths
      .map((r) => r.match(/^([A-Za-z]:)/)?.[1])
      .filter((d): d is string => Boolean(d))
      .map((d) => `${d.toUpperCase()}\\`);
    const isWin = drives.length > 0;
    return Array.from(new Set([...roots, '~', ...(isWin ? [...drives, 'C:\\'] : ['/tmp'])]));
  }, [config?.allowedRoots, currentDir]);

  const loadDirectory = useCallback(
    async (targetPath: string) => {
      setLoading(true);
      setNameHits(null);
      setGrepHits(null);
      try {
        const res = await callTool<{ directory: string; entries: FsEntry[]; truncated?: boolean }>(
          'fs_list_directory',
          { path: targetPath, includeHidden: showHidden, maxEntries: 500 },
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

  const goParentDirectory = useCallback(() => {
    const raw = (currentDir || '').trim();
    const winDrive = raw.match(/^([A-Za-z]:)[\\/]?/);
    if (winDrive) {
      const rest = raw
        .slice(winDrive[0].length)
        .split(/[\\/]+/)
        .filter(Boolean);
      const parent =
        rest.length <= 1 ? `${winDrive[1]}\\` : `${winDrive[1]}\\${rest.slice(0, -1).join('\\')}`;
      void loadDirectory(parent);
    } else {
      const parent = raw.split('/').slice(0, -1).join('/') || '/';
      void loadDirectory(parent);
    }
  }, [currentDir, loadDirectory]);

  const toggleSort = useCallback(
    (field: SortField) => {
      if (sortBy === field) {
        setSortAsc((a) => !a);
      } else {
        setSortBy(field);
        setSortAsc(field === 'name');
      }
    },
    [sortBy],
  );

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
        const res = await callTool<{ matches: NameHit[] }>('fs_search', {
          directory: currentDir,
          pattern: q,
          maxResults: 120,
        });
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

  const clearSearch = () => {
    setNameHits(null);
    setGrepHits(null);
    setSearchQuery('');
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
      const dirName = (currentDir || '').split(/[\\/]/).filter(Boolean).pop() || 'archive';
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

  return {
    currentDir,
    pathInput,
    setPathInput,
    showHidden,
    setShowHidden,
    sortedEntries,
    listTruncated,
    treeDirs,
    selected,
    setSelected,
    loading,
    uploading,
    searchMode,
    setSearchMode,
    searchQuery,
    setSearchQuery,
    nameHits,
    grepHits,
    diskUsage,
    setDiskUsage,
    diskBusy,
    uploadInputRef,
    rootChips,
    breadcrumbs,
    loadDirectory,
    goParentDirectory,
    toggleSort,
    handleSearch,
    clearSearch,
    handleUploadFiles,
    handleBatchDelete,
    handleZipSelected,
    handleDiskUsage,
  };
}
