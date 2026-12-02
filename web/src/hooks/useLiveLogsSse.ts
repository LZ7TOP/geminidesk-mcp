import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch, consumeSseStream } from '../lib/api';
import type { RuntimeLogEntry } from '../types';
import type { ToastItem } from '../components/ui';

export function useLiveLogsSse(
  sseEpoch: number,
  notify: (message: string, tone?: ToastItem['tone']) => void,
) {
  const [liveLogs, setLiveLogs] = useState<RuntimeLogEntry[]>([]);
  const [livePaused, setLivePaused] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const liveAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (sseEpoch <= 0 || livePaused) {
      liveAbortRef.current?.abort();
      setLiveConnected(false);
      return;
    }

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = async () => {
      const ctrl = new AbortController();
      liveAbortRef.current = ctrl;
      let authRejected = false;
      try {
        await consumeSseStream(
          '/api/logs/stream?limit=250',
          { method: 'GET', signal: ctrl.signal },
          (eventName, raw) => {
            setLiveConnected(true);
            if (eventName === 'snapshot') {
              const entries = (raw as { entries?: RuntimeLogEntry[] })?.entries;
              if (Array.isArray(entries)) setLiveLogs(entries);
            } else if (eventName === 'log') {
              const entry = raw as RuntimeLogEntry;
              if (entry?.line) {
                setLiveLogs((prev) => [...prev.slice(-399), entry]);
              }
            }
          },
        );
      } catch (err) {
        // 401 opens the auth dialog; retry only resumes after a successful bootstrap bumps sseEpoch
        authRejected = err instanceof ApiError && err.status === 401;
      }
      setLiveConnected(false);
      if (!cancelled && !authRejected && !ctrl.signal.aborted) {
        retryTimer = setTimeout(() => void connect(), 3000);
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      liveAbortRef.current?.abort();
    };
  }, [livePaused, sseEpoch]);

  const toggleLivePause = useCallback(() => {
    setLivePaused((p) => !p);
  }, []);

  const clearLiveLogs = useCallback(async () => {
    try {
      await apiFetch('/api/logs/stream', { method: 'DELETE' });
      setLiveLogs([]);
      notify('已清空运行日志缓冲区', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  }, [notify]);

  return {
    liveLogs,
    livePaused,
    liveConnected,
    toggleLivePause,
    clearLiveLogs,
  };
}
