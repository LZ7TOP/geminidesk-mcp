import React from 'react';
import { Eraser, Play, Square } from 'lucide-react';
import { btnDanger, btnPrimary, btnSecondary, inputCls } from '../../../components/ui';

export interface TerminalToolbarProps {
  command: string;
  onCommandChange: (v: string) => void;
  cwdInput: string;
  onCwdChange: (v: string) => void;
  timeoutMs: number;
  onTimeoutChange: (v: number) => void;
  shellInput: string;
  onShellChange: (v: string) => void;
  isWinHost?: boolean;
  isRunning: boolean;
  onExecute: (e: React.FormEvent) => void;
  onStop: () => void;
  onClear: () => void;
}

export function TerminalToolbar({
  command,
  onCommandChange,
  cwdInput,
  onCwdChange,
  timeoutMs,
  onTimeoutChange,
  shellInput,
  onShellChange,
  isWinHost,
  isRunning,
  onExecute,
  onStop,
  onClear,
}: TerminalToolbarProps) {
  return (
    <>
      <form onSubmit={onExecute} className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[260px]">
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center font-mono text-xs text-indigo-500">
            $
          </span>
          <input
            type="text"
            value={command}
            onChange={(e) => onCommandChange(e.target.value)}
            placeholder={
              isWinHost
                ? '输入命令，例如 dir 或 npm run build'
                : '输入命令，例如 ls -la 或 npm run build'
            }
            className={`${inputCls} pl-7 font-mono`}
            required
          />
        </div>
        <button type="submit" disabled={isRunning} className={btnPrimary}>
          <Play className="h-3.5 w-3.5" />
          <span>执行</span>
        </button>
        {isRunning && (
          <button type="button" onClick={onStop} className={btnDanger}>
            <Square className="h-3.5 w-3.5" />
            <span>中止</span>
          </button>
        )}
        <button type="button" onClick={onClear} className={btnSecondary}>
          <Eraser className="h-3.5 w-3.5" />
          <span>清屏</span>
        </button>
      </form>

      <div className="grid gap-2.5 sm:grid-cols-3">
        <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
          <span>工作目录 (cwd)</span>
          <input
            type="text"
            value={cwdInput}
            onChange={(e) => onCwdChange(e.target.value)}
            placeholder="默认工作目录"
            className={`${inputCls} font-mono`}
          />
        </label>
        <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
          <span>超时 (ms)</span>
          <input
            type="number"
            min={500}
            max={300000}
            value={timeoutMs}
            onChange={(e) => onTimeoutChange(Number(e.target.value) || 60000)}
            className={inputCls}
          />
        </label>
        <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
          <span>指定 Shell (可选)</span>
          <input
            type="text"
            value={shellInput}
            onChange={(e) => onShellChange(e.target.value)}
            placeholder={isWinHost ? 'powershell.exe' : '/bin/zsh'}
            className={`${inputCls} font-mono`}
          />
        </label>
      </div>
    </>
  );
}
