import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eraser, Eye, FileText, Trash2 } from 'lucide-react';
import { callTool, confirmDangerous, formatBytes } from '../../../lib/api';
import type { SanitizedConfig } from '../../../types';
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  Card,
  Checkbox,
  DataTable,
  FormInput,
  IconActionButton,
  IconTile,
  ModalDialog,
  type DataTableColumn,
} from '../../../components/ui';
import type { ScannedLogFile } from '../types';

export interface LocalLogFilesTabProps {
  config: SanitizedConfig | null;
  onCountChange: (count: number) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function LocalLogFilesTab({ config, onCountChange, notify }: LocalLogFilesTabProps) {
  const [scanDir, setScanDir] = useState('');
  const scanDirRef = useRef(scanDir);
  scanDirRef.current = scanDir;
  const [logFiles, setLogFiles] = useState<ScannedLogFile[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState('');

  const scanLocalFiles = useCallback(
    async (dirOverride?: string) => {
      const target = dirOverride !== undefined ? dirOverride : scanDirRef.current;
      try {
        const res = await callTool<{ files?: ScannedLogFile[] }>('logs_list_files', {
          directory: target.trim() || undefined,
          maxFiles: 200,
        });
        const list = res.files || [];
        setLogFiles(list);
        onCountChange(list.length);
        setSelectedPaths(new Set());
      } catch (err) {
        notify((err as Error).message, 'err');
      }
    },
    [notify, onCountChange],
  );

  useEffect(() => {
    void scanLocalFiles();
  }, [scanLocalFiles]);

  const handleCleanupLogFiles = useCallback(
    async (opts: { paths?: string[]; truncateOnly?: boolean; olderThanDays?: number }) => {
      const count = opts.paths?.length;
      const desc = opts.truncateOnly
        ? count
          ? `清空 ${count} 个日志文件的内容`
          : '清空日志内容'
        : count
          ? `删除 ${count} 个日志文件`
          : `删除目录下超过 ${opts.olderThanDays} 天的日志文件`;
      if (!confirmDangerous(config?.ui.requireConfirm, `确认${desc}？此操作不可恢复。`)) return;
      try {
        const res = await callTool<{ processedCount: number; freedBytes: number }>('logs_cleanup', {
          paths: opts.paths,
          directory:
            opts.olderThanDays !== undefined
              ? scanDirRef.current.trim() || '~/.local-system-mcp/logs'
              : undefined,
          olderThanDays: opts.olderThanDays,
          truncateOnly: Boolean(opts.truncateOnly),
        });
        notify(
          `已处理 ${res.processedCount} 个日志文件，释放 ${formatBytes(res.freedBytes)}`,
          'ok',
        );
        await scanLocalFiles();
      } catch (err) {
        notify((err as Error).message, 'err');
      }
    },
    [config?.ui.requireConfirm, notify, scanLocalFiles],
  );

  const handlePreviewFile = useCallback(
    async (filePath: string) => {
      try {
        const res = await callTool<{ content?: string }>('fs_read_tail', {
          path: filePath,
          lines: 160,
        });
        setPreviewPath(filePath);
        setPreviewText(res.content || '(空文件)');
      } catch (err) {
        notify((err as Error).message, 'err');
      }
    },
    [notify],
  );

  const columns = useMemo<DataTableColumn<ScannedLogFile>[]>(
    () => [
      {
        key: 'select',
        width: 42,
        title: (
          <Checkbox
            ariaLabel="全选"
            checked={logFiles.length > 0 && selectedPaths.size === logFiles.length}
            indeterminate={selectedPaths.size > 0 && selectedPaths.size < logFiles.length}
            onChange={(checked) => {
              if (checked) setSelectedPaths(new Set(logFiles.map((f) => f.path)));
              else setSelectedPaths(new Set());
            }}
          />
        ),
        render: (f) => (
          <Checkbox
            ariaLabel={`选择 ${f.path}`}
            checked={selectedPaths.has(f.path)}
            onChange={(checked) => {
              const next = new Set(selectedPaths);
              if (checked) next.add(f.path);
              else next.delete(f.path);
              setSelectedPaths(next);
            }}
          />
        ),
      },
      {
        key: 'path',
        title: '文件路径',
        minWidth: 320,
        render: (f) => (
          <div
            className="inline-flex items-center gap-2 font-mono text-[11px] max-w-md"
            title={f.path}
          >
            <IconTile tone="amber" size="xs" variant="soft">
              <FileText className="h-3.5 w-3.5" />
            </IconTile>
            <span className="truncate text-[var(--text-main)]">{f.path}</span>
          </div>
        ),
      },
      {
        key: 'sizeBytes',
        title: '大小',
        minWidth: 96,
        cellClassName: 'font-mono tabular-nums whitespace-nowrap text-[var(--text-secondary)]',
        render: (f) => formatBytes(f.sizeBytes),
      },
      {
        key: 'ageDays',
        title: '距今',
        minWidth: 80,
        cellClassName: 'tabular-nums whitespace-nowrap text-[var(--text-muted)]',
        render: (f) => `${f.ageDays} 天`,
      },
      {
        key: 'actions',
        title: '操作',
        align: 'right',
        fixed: 'right',
        minWidth: 112,
        cellClassName: 'whitespace-nowrap',
        render: (f) => (
          <div className="inline-flex items-center justify-end gap-1">
            <IconActionButton
              label="查看末尾日志"
              tone="blue"
              onClick={() => void handlePreviewFile(f.path)}
            >
              <Eye className="h-3.5 w-3.5" />
            </IconActionButton>
            <IconActionButton
              label="清空内容"
              tone="amber"
              onClick={() => void handleCleanupLogFiles({ paths: [f.path], truncateOnly: true })}
            >
              <Eraser className="h-3.5 w-3.5" />
            </IconActionButton>
            <IconActionButton
              label="删除文件"
              tone="rose"
              onClick={() => void handleCleanupLogFiles({ paths: [f.path] })}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </IconActionButton>
          </div>
        ),
      },
    ],
    [handleCleanupLogFiles, handlePreviewFile, logFiles, selectedPaths],
  );

  const isWinHost =
    /^[A-Za-z]:/.test(config?.terminal?.defaultCwd || '') ||
    (config?.terminal?.defaultCwd || '').includes('\\');
  const quickDirs = isWinHost
    ? [
        { label: '默认目录', val: '' },
        { label: '~/.local-system-mcp/logs', val: '~/.local-system-mcp/logs' },
        { label: '~/.gemini/antigravity/log', val: '~/.gemini/antigravity/log' },
      ]
    : [
        { label: '默认目录', val: '' },
        { label: '~/.local-system-mcp/logs', val: '~/.local-system-mcp/logs' },
        { label: '~/Library/Logs', val: '~/Library/Logs' },
        { label: '/tmp', val: '/tmp' },
      ];

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          <FormInput
            kind="text"
            mono
            clearable
            value={scanDir}
            onValueChange={setScanDir}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void scanLocalFiles();
            }}
            placeholder={
              isWinHost
                ? '输入扫描目录（留空默认 ~/.local-system-mcp/logs 与系统临时目录），回车扫描'
                : '输入扫描目录（留空默认 ~/.local-system-mcp/logs 与 ~/Library/Logs），回车扫描'
            }
            className="flex-1 min-w-[240px]"
          />
          <button type="button" onClick={() => void scanLocalFiles()} className={btnPrimary}>
            扫描日志
          </button>
          {selectedPaths.size > 0 && (
            <>
              <button
                type="button"
                onClick={() =>
                  void handleCleanupLogFiles({
                    paths: Array.from(selectedPaths),
                    truncateOnly: true,
                  })
                }
                className={btnSecondary}
              >
                清空选中内容 ({selectedPaths.size})
              </button>
              <button
                type="button"
                onClick={() => void handleCleanupLogFiles({ paths: Array.from(selectedPaths) })}
                className={btnDanger}
              >
                删除选中 ({selectedPaths.size})
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void handleCleanupLogFiles({ olderThanDays: 7 })}
            className={btnSecondary}
          >
            清理 7 天前日志
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs">
          {quickDirs.map((d) => (
            <button
              key={d.label}
              type="button"
              onClick={() => {
                setScanDir(d.val);
                void scanLocalFiles(d.val);
              }}
              className="rounded-full border border-[var(--border-strong)] px-3 py-1 text-[var(--text-secondary)] hover:border-[#0071e3] hover:text-[#0071e3] transition-colors cursor-pointer"
            >
              {d.label}
            </button>
          ))}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          data={logFiles}
          rowKey={(f) => f.path}
          emptyText="未扫描到日志文件"
          maxHeightClassName="max-h-[480px]"
          compact
        />
      </Card>

      <ModalDialog
        open={Boolean(previewPath)}
        onClose={() => setPreviewPath(null)}
        title="日志文件尾部预览"
        subtitle={previewPath || ''}
        widthClass="w-[min(92vw,800px)]"
      >
        <pre className="max-h-[60vh] overflow-auto rounded-2xl bg-slate-950 p-4 font-mono text-xs text-slate-200 whitespace-pre-wrap">
          {previewText}
        </pre>
      </ModalDialog>
    </div>
  );
}
