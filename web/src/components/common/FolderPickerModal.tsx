import { ArrowUp, Check, Folder, FolderOpen, History, Loader2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { callTool } from '../../lib/api';

interface DirEntry {
  name: string;
  path: string;
  type: 'directory' | 'file' | 'symlink' | 'other';
}

export function FolderPickerModal({
  open,
  initialPath,
  recentWorkspaces,
  onSelect,
  onClose,
}: {
  open: boolean;
  initialPath: string;
  recentWorkspaces: string[];
  onSelect: (path: string) => void;
  onClose: () => void;
}) {
  const [currentPath, setCurrentPath] = useState(initialPath || '~');
  const [manualInput, setManualInput] = useState(initialPath || '~');
  const [entries, setEntries] = useState<DirEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDir = useCallback(async (targetPath: string) => {
    const clean = targetPath.trim() || '~';
    setLoading(true);
    setError(null);
    try {
      const res = await callTool<{
        directory?: string;
        path?: string;
        entries: DirEntry[];
      }>('fs_list_directory', {
        path: clean,
        includeHidden: false,
      });
      const resolved = res.directory || res.path || clean;
      setCurrentPath(resolved);
      setManualInput(resolved);
      const dirs = (res.entries || [])
        .filter((e) => e.type === 'directory')
        .sort((a, b) => a.name.localeCompare(b.name));
      setEntries(dirs);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadDir(initialPath || recentWorkspaces[0] || '~');
    }
  }, [open, initialPath, recentWorkspaces, loadDir]);

  if (!open) return null;

  const isRootPath = !currentPath || currentPath === '/' || /^[A-Za-z]:\\?$/.test(currentPath);

  const goParent = () => {
    if (isRootPath) return;
    const winDrive = currentPath.match(/^([A-Za-z]:)[\\/]?/);
    if (winDrive) {
      const rest = currentPath
        .slice(winDrive[0].length)
        .split(/[\\/]+/)
        .filter(Boolean);
      const parent =
        rest.length <= 1 ? `${winDrive[1]}\\` : `${winDrive[1]}\\${rest.slice(0, -1).join('\\')}`;
      void loadDir(parent);
      return;
    }
    const normalized = currentPath.replace(/\/+$/, '');
    const idx = normalized.lastIndexOf('/');
    const parent = idx <= 0 ? '/' : normalized.slice(0, idx);
    void loadDir(parent);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="prism-popover-enter flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          background: 'var(--prism-surface)',
          borderColor: 'var(--prism-border-strong)',
          color: 'var(--prism-text)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--prism-border)' }}
        >
          <div className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4" style={{ color: 'var(--prism-accent)' }} />
            <span className="text-sm font-semibold">选择新对话工作区文件夹</span>
          </div>
          <button type="button" onClick={onClose} style={{ color: 'var(--prism-text-dim)' }}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Recent Workspaces Quick Chips */}
        {recentWorkspaces.length > 0 && (
          <div
            className="border-b px-4 py-2.5"
            style={{ borderColor: 'var(--prism-border)', background: 'var(--prism-canvas)' }}
          >
            <div
              className="mb-1.5 flex items-center gap-1 text-[10.5px] font-medium"
              style={{ color: 'var(--prism-text-dim)' }}
            >
              <History className="h-3 w-3" />
              <span>最近使用的项目目录</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {recentWorkspaces.slice(0, 6).map((ws) => {
                const name = ws.split(/[\\/]/).filter(Boolean).pop() || ws;
                const active = ws === currentPath;
                return (
                  <button
                    key={ws}
                    type="button"
                    onClick={() => void loadDir(ws)}
                    title={ws}
                    className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] transition hover:opacity-90"
                    style={{
                      borderColor: active ? 'var(--prism-accent)' : 'var(--prism-border-strong)',
                      background: active ? 'var(--prism-accent-soft)' : 'var(--prism-surface)',
                      color: active ? 'var(--prism-accent)' : 'var(--prism-text)',
                    }}
                  >
                    <Folder className="h-3 w-3 shrink-0" />
                    <span className="max-w-[140px] truncate">{name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Path Navigation Bar */}
        <div
          className="flex items-center gap-2 border-b px-4 py-2"
          style={{ borderColor: 'var(--prism-border)' }}
        >
          <button
            type="button"
            onClick={goParent}
            disabled={isRootPath || loading}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition hover:opacity-85 disabled:opacity-40"
            style={{
              borderColor: 'var(--prism-border-strong)',
              background: 'var(--prism-surface-2)',
            }}
            title="返回上级目录"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <input
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void loadDir(manualInput);
              }
            }}
            placeholder="/path/to/project"
            className="flex-1 rounded-lg border px-2.5 py-1 font-mono text-xs outline-none"
            style={{
              borderColor: 'var(--prism-border-strong)',
              background: 'var(--prism-canvas)',
              color: 'var(--prism-text)',
            }}
          />
          <button
            type="button"
            onClick={() => void loadDir(manualInput)}
            className="rounded-lg border px-2.5 py-1 text-xs font-medium transition hover:opacity-85"
            style={{
              borderColor: 'var(--prism-border-strong)',
              background: 'var(--prism-surface-2)',
            }}
          >
            前往
          </button>
        </div>

        {/* Subdirectory List */}
        <div className="min-h-[220px] flex-1 overflow-y-auto p-2.5">
          {loading ? (
            <div
              className="flex h-40 items-center justify-center gap-2 text-xs"
              style={{ color: 'var(--prism-text-dim)' }}
            >
              <Loader2 className="h-4 w-4 animate-spin" />
              正在读取目录…
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
              {error}
            </div>
          ) : entries.length === 0 ? (
            <div
              className="flex h-40 items-center justify-center text-xs"
              style={{ color: 'var(--prism-text-dim)' }}
            >
              当前目录下无子文件夹，可直接选择当前目录
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {entries.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  onClick={() => void loadDir(entry.path)}
                  className="flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition hover:opacity-90"
                  style={{
                    borderColor: 'var(--prism-border)',
                    background: 'var(--prism-canvas)',
                  }}
                >
                  <Folder
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--prism-accent)' }}
                  />
                  <span className="truncate font-mono">{entry.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-between gap-2 border-t px-4 py-3"
          style={{ borderColor: 'var(--prism-border)', background: 'var(--prism-canvas)' }}
        >
          <span
            className="truncate font-mono text-[11px]"
            style={{ color: 'var(--prism-text-dim)' }}
            title={currentPath}
          >
            已选：{currentPath}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border px-3 py-1.5 text-xs"
              style={{ borderColor: 'var(--prism-border-strong)' }}
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                onSelect(currentPath);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-semibold text-white"
              style={{ background: 'var(--prism-accent)' }}
            >
              <Check className="h-3.5 w-3.5" />
              选择此文件夹
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
