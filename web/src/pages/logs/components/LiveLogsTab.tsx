import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eraser, Pause, Play } from 'lucide-react';
import type { RuntimeLogEntry } from '../../../types';
import { btnSecondary, Card, inputCls, Select } from '../../../components/ui';
import styles from '../LogsPage.module.css';

export interface LiveLogsTabProps {
  liveLogs: RuntimeLogEntry[];
  livePaused: boolean;
  onToggleLivePause: () => void;
  onClearLiveLogs: () => Promise<void>;
}

export function LiveLogsTab({
  liveLogs,
  livePaused,
  onToggleLivePause,
  onClearLiveLogs,
}: LiveLogsTabProps) {
  const [levelFilter, setLevelFilter] = useState('');
  const [textFilter, setTextFilter] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const liveBoxRef = useRef<HTMLDivElement>(null);

  const filteredLive = useMemo(() => {
    const q = textFilter.trim().toLowerCase();
    return liveLogs.filter((entry) => {
      if (levelFilter && entry.level !== levelFilter) return false;
      if (q && !entry.line.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [levelFilter, liveLogs, textFilter]);

  useEffect(() => {
    if (autoScroll && liveBoxRef.current) {
      liveBoxRef.current.scrollTop = liveBoxRef.current.scrollHeight;
    }
  }, [autoScroll, filteredLive.length]);

  return (
    <div className="space-y-3">
      <Card className="p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={levelFilter}
            onChange={setLevelFilter}
            ariaLabel="按日志级别筛选"
            className="w-32"
            options={[
              { value: '', label: '全部级别' },
              { value: 'info', label: 'INFO' },
              { value: 'warn', label: 'WARN' },
              { value: 'error', label: 'ERROR' },
            ]}
          />
          <input
            type="search"
            value={textFilter}
            onChange={(e) => setTextFilter(e.target.value)}
            placeholder="搜索模块标签或关键字..."
            className={`${inputCls} w-64`}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
            />
            <span>自动滚动</span>
          </label>
          <button type="button" onClick={onToggleLivePause} className={btnSecondary}>
            {livePaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            <span>{livePaused ? '恢复接收' : '暂停接收'}</span>
          </button>
          <button type="button" onClick={() => void onClearLiveLogs()} className={btnSecondary}>
            <Eraser className="h-3.5 w-3.5" />
            <span>清空缓冲</span>
          </button>
        </div>
      </Card>

      <Card className="overflow-hidden border-slate-800 bg-slate-950">
        <div
          ref={liveBoxRef}
          className={`${styles.liveStreamBox} overflow-auto p-4 font-mono text-xs leading-relaxed`}
        >
          {filteredLive.length === 0 ? (
            <div className="text-slate-500">暂无匹配的实时日志输出。</div>
          ) : (
            filteredLive.map((entry) => (
              <div
                key={entry.id}
                className={`py-0.5 whitespace-pre-wrap break-all ${
                  entry.level === 'error'
                    ? 'text-rose-400'
                    : entry.level === 'warn'
                      ? 'text-amber-300'
                      : 'text-slate-300'
                }`}
              >
                {entry.line}
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
