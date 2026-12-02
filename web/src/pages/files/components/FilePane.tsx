import React from 'react';
import { Download, Eye, File, Folder, HardDrive, Link2, RefreshCw, Trash2 } from 'lucide-react';
import { authorizedDownload, formatBytes } from '../../../lib/api';
import type { FsEntry } from '../../../types';
import { btnGhost, Card } from '../../../components/ui';
import styles from '../FilesPage.module.css';
import type { SortField } from '../types';

export interface FilePaneProps {
  currentDir: string;
  loading: boolean;
  diskBusy: boolean;
  listTruncated: boolean;
  treeDirs: FsEntry[];
  sortedEntries: FsEntry[];
  selected: Set<string>;
  onSelectChange: (next: Set<string>) => void;
  onRefresh: () => void;
  onGoParent: () => void;
  onOpenDirectory: (path: string) => void;
  onOpenEditor: (path: string) => void;
  onToggleSort: (field: SortField) => void;
  onDiskUsage: () => void;
  onDeletePaths: (paths: string[]) => void;
}

export function FilePane({
  loading,
  diskBusy,
  listTruncated,
  treeDirs,
  sortedEntries,
  selected,
  onSelectChange,
  onRefresh,
  onGoParent,
  onOpenDirectory,
  onOpenEditor,
  onToggleSort,
  onDiskUsage,
  onDeletePaths,
}: FilePaneProps) {
  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Card className={`p-3 lg:col-span-3 ${styles.paneHeight} flex flex-col`}>
        <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-slate-800">
          <span className="text-xs font-semibold">子目录速览</span>
          <button type="button" onClick={onRefresh} className={btnGhost} aria-label="刷新目录">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
        <div className="flex-1 overflow-auto space-y-1 text-xs">
          <button
            type="button"
            onClick={onGoParent}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Folder className="h-3.5 w-3.5" />
            <span>.. 返回上级</span>
          </button>
          {treeDirs.map((dir) => (
            <button
              key={dir.path}
              type="button"
              onClick={() => onOpenDirectory(dir.path)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Folder className="h-3.5 w-3.5 text-amber-500 shrink-0" />
              <span className="truncate">{dir.name}</span>
            </button>
          ))}
        </div>
      </Card>

      <Card className={`lg:col-span-9 flex flex-col ${styles.paneHeight} overflow-hidden`}>
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 px-4 py-2.5">
          <span className="text-xs font-semibold truncate">
            目录内容 ({sortedEntries.length} 项{listTruncated ? '，已达显示上限' : ''})
          </span>
          <button type="button" onClick={onDiskUsage} disabled={diskBusy} className={btnGhost}>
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
                        onSelectChange(new Set(sortedEntries.map((x) => x.path)));
                      else onSelectChange(new Set());
                    }}
                  />
                </th>
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleSort('name')}
                    className="font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    名称
                  </button>
                </th>
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleSort('size')}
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
                        onSelectChange(next);
                      }}
                    />
                  </td>
                  <td className="px-3 py-2 max-w-[260px]">
                    <button
                      type="button"
                      onClick={() =>
                        item.type === 'directory'
                          ? onOpenDirectory(item.path)
                          : onOpenEditor(item.path)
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
                            onClick={() => onOpenEditor(item.path)}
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
                        onClick={() => onDeletePaths([item.path])}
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
  );
}
