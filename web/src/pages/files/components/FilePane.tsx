import React, { useMemo } from 'react';
import { Download, Eye, File, Folder, HardDrive, Link2, RefreshCw, Trash2 } from 'lucide-react';
import { formatBytes } from '../../../lib/api';
import type { FsEntry } from '../../../types';
import {
  btnGhost,
  Card,
  Checkbox,
  DataTable,
  IconActionButton,
  IconTile,
  SectionHeader,
  type DataTableColumn,
} from '../../../components/ui';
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
  onDownloadFile: (path: string, filename: string) => void;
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
  onDownloadFile,
}: FilePaneProps) {
  const columns = useMemo<DataTableColumn<FsEntry>[]>(
    () => [
      {
        key: 'select',
        width: 42,
        title: (
          <Checkbox
            ariaLabel="全选"
            checked={sortedEntries.length > 0 && selected.size === sortedEntries.length}
            indeterminate={selected.size > 0 && selected.size < sortedEntries.length}
            onChange={(checked) => {
              if (checked) onSelectChange(new Set(sortedEntries.map((x) => x.path)));
              else onSelectChange(new Set());
            }}
          />
        ),
        render: (item) => (
          <Checkbox
            ariaLabel={`选择 ${item.name}`}
            checked={selected.has(item.path)}
            onChange={(checked) => {
              const next = new Set(selected);
              if (checked) next.add(item.path);
              else next.delete(item.path);
              onSelectChange(next);
            }}
          />
        ),
      },
      {
        key: 'name',
        minWidth: 220,
        title: (
          <button
            type="button"
            onClick={() => onToggleSort('name')}
            className="font-semibold hover:text-[var(--text-main)] cursor-pointer"
          >
            名称
          </button>
        ),
        render: (item) => (
          <button
            type="button"
            onClick={() =>
              item.type === 'directory' ? onOpenDirectory(item.path) : onOpenEditor(item.path)
            }
            className="flex items-center gap-2.5 text-left font-medium text-[var(--text-main)] hover:text-[#0071e3] dark:hover:text-[#64b5ff] w-full max-w-[280px] cursor-pointer"
          >
            {item.type === 'directory' ? (
              <IconTile tone="amber" size="xs" variant="soft">
                <Folder className="h-3.5 w-3.5" />
              </IconTile>
            ) : item.type === 'symlink' ? (
              <IconTile tone="sky" size="xs" variant="soft">
                <Link2 className="h-3.5 w-3.5" />
              </IconTile>
            ) : (
              <IconTile tone="slate" size="xs" variant="soft">
                <File className="h-3.5 w-3.5" />
              </IconTile>
            )}
            <span className="truncate">{item.name}</span>
          </button>
        ),
      },
      {
        key: 'size',
        minWidth: 90,
        title: (
          <button
            type="button"
            onClick={() => onToggleSort('size')}
            className="font-semibold hover:text-[var(--text-main)] cursor-pointer"
          >
            大小
          </button>
        ),
        cellClassName: 'font-mono tabular-nums text-[var(--text-muted)] whitespace-nowrap',
        render: (item) => (item.type === 'directory' ? '-' : formatBytes(item.size)),
      },
      {
        key: 'mode',
        title: '权限',
        minWidth: 110,
        className: 'hidden md:table-cell',
        cellClassName: 'font-mono text-[var(--text-muted)] whitespace-nowrap',
        render: (item) => (
          <span title={item.modeOctal}>{item.modeSymbolic || item.modeOctal || '-'}</span>
        ),
      },
      {
        key: 'modifiedAt',
        title: '修改时间',
        minWidth: 165,
        className: 'hidden sm:table-cell',
        cellClassName: 'text-[var(--text-muted)] tabular-nums whitespace-nowrap',
        render: (item) => new Date(item.modifiedAt).toLocaleString(),
      },
      {
        key: 'actions',
        title: '操作',
        align: 'right',
        fixed: 'right',
        minWidth: 112,
        cellClassName: 'whitespace-nowrap',
        render: (item) => (
          <div className="inline-flex items-center justify-end gap-1">
            {item.type !== 'directory' && (
              <>
                <IconActionButton
                  label="查看 / 编辑"
                  tone="blue"
                  onClick={() => onOpenEditor(item.path)}
                >
                  <Eye className="h-3.5 w-3.5" />
                </IconActionButton>
                <IconActionButton
                  label="下载文件"
                  tone="neutral"
                  onClick={() => onDownloadFile(item.path, item.name)}
                >
                  <Download className="h-3.5 w-3.5" />
                </IconActionButton>
              </>
            )}
            <IconActionButton
              label={item.type === 'directory' ? '删除目录' : '删除文件'}
              tone="rose"
              onClick={() => onDeletePaths([item.path])}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </IconActionButton>
          </div>
        ),
      },
    ],
    [
      onDeletePaths,
      onDownloadFile,
      onOpenDirectory,
      onOpenEditor,
      onSelectChange,
      onToggleSort,
      selected,
      sortedEntries,
    ],
  );

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Card className={`p-4 lg:col-span-3 ${styles.paneHeight} flex flex-col`}>
        <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-[var(--border-subtle)]">
          <span className="text-xs font-semibold text-[var(--text-main)]">子目录速览</span>
          <button type="button" onClick={onRefresh} className={btnGhost} aria-label="刷新目录">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
        <div className="flex-1 overflow-auto space-y-1 text-xs">
          <button
            type="button"
            onClick={onGoParent}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] cursor-pointer"
          >
            <Folder className="h-3.5 w-3.5" />
            <span>.. 返回上级</span>
          </button>
          {treeDirs.map((dir) => (
            <button
              key={dir.path}
              type="button"
              onClick={() => onOpenDirectory(dir.path)}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-main)] cursor-pointer"
            >
              <Folder className="h-3.5 w-3.5 text-amber-500 shrink-0" />
              <span className="truncate">{dir.name}</span>
            </button>
          ))}
        </div>
      </Card>

      <Card className={`lg:col-span-9 flex flex-col ${styles.paneHeight} overflow-hidden`}>
        <SectionHeader
          title={`目录内容 (${sortedEntries.length} 项${listTruncated ? '，已达显示上限' : ''})`}
          icon={<Folder className="h-3.5 w-3.5" />}
          tone="sky"
          actions={
            <button type="button" onClick={onDiskUsage} disabled={diskBusy} className={btnGhost}>
              <HardDrive
                className={`h-3.5 w-3.5 text-[#0071e3] dark:text-[#64b5ff] ${diskBusy ? 'animate-spin' : ''}`}
              />
              <span>占用分析</span>
            </button>
          }
        />

        <DataTable
          columns={columns}
          data={sortedEntries}
          rowKey={(item) => item.path}
          emptyText="当前目录为空"
          maxHeightClassName="flex-1"
          compact
        />
      </Card>
    </div>
  );
}
