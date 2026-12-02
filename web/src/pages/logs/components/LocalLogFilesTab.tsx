import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Eye, FileText, Trash2 } from 'lucide-react';
import { callTool, confirmDangerous, formatBytes } from '../../../lib/api';
import type { SanitizedConfig } from '../../../types';
import {
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  Card,
  inputCls,
  ModalDialog,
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

  const handleCleanupLogFiles = async (opts: {
    paths?: string[];
    truncateOnly?: boolean;
    olderThanDays?: number;
  }) => {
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
            ? scanDir.trim() || '~/.local-system-mcp/logs'
            : undefined,
        olderThanDays: opts.olderThanDays,
        truncateOnly: Boolean(opts.truncateOnly),
      });
      notify(`已处理 ${res.processedCount} 个日志文件，释放 ${formatBytes(res.freedBytes)}`, 'ok');
      await scanLocalFiles();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handlePreviewFile = async (filePath: string) => {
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
  };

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
          <input
            type="text"
            value={scanDir}
            onChange={(e) => setScanDir(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void scanLocalFiles();
            }}
            placeholder={
              isWinHost
                ? '输入扫描目录（留空默认 ~/.local-system-mcp/logs 与系统临时目录），回车扫描'
                : '输入扫描目录（留空默认 ~/.local-system-mcp/logs 与 ~/Library/Logs），回车扫描'
            }
            className={`${inputCls} flex-1 font-mono`}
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
              className="rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1 hover:border-indigo-400 cursor-pointer"
            >
              {d.label}
            </button>
          ))}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="table-scroll max-h-[460px]">
          <table className="sticky-table w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="w-9 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={logFiles.length > 0 && selectedPaths.size === logFiles.length}
                    onChange={(e) => {
                      if (e.target.checked) setSelectedPaths(new Set(logFiles.map((f) => f.path)));
                      else setSelectedPaths(new Set());
                    }}
                  />
                </th>
                <th className="px-3 py-2.5">文件路径</th>
                <th className="px-3 py-2.5">大小</th>
                <th className="px-3 py-2.5">距今</th>
                <th className="px-3 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {logFiles.map((f) => (
                <tr key={f.path} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={selectedPaths.has(f.path)}
                      onChange={(e) => {
                        const next = new Set(selectedPaths);
                        if (e.target.checked) next.add(f.path);
                        else next.delete(f.path);
                        setSelectedPaths(next);
                      }}
                    />
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px] truncate max-w-md" title={f.path}>
                    <span className="inline-flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      {f.path}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono tabular-nums">{formatBytes(f.sizeBytes)}</td>
                  <td className="px-3 py-2 tabular-nums text-slate-500">{f.ageDays} 天</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                    <button
                      type="button"
                      onClick={() => void handlePreviewFile(f.path)}
                      className={btnGhost}
                      title="查看末尾"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCleanupLogFiles({ paths: [f.path], truncateOnly: true })
                      }
                      className={btnGhost}
                      title="清空内容"
                    >
                      <Eraser className="h-3.5 w-3.5 text-amber-500" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCleanupLogFiles({ paths: [f.path] })}
                      className={btnGhost}
                      title="删除文件"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <ModalDialog
        open={Boolean(previewPath)}
        onClose={() => setPreviewPath(null)}
        title="日志文件尾部预览"
        subtitle={previewPath || ''}
        widthClass="w-[min(92vw,800px)]"
      >
        <pre className="max-h-[60vh] overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200 whitespace-pre-wrap">
          {previewText}
        </pre>
      </ModalDialog>
    </div>
  );
}
