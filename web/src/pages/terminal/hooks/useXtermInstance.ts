import { useCallback, useEffect, useRef } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal as XTerm } from '@xterm/xterm';

export function useXtermInstance(activeId: number, activeBuffer: string) {
  const hostRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const term = new XTerm({
      convertEol: false,
      cursorBlink: false,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontSize: 12.5,
      lineHeight: 1.4,
      scrollback: 3000,
      theme: {
        background: '#080c14',
        foreground: '#e2e8f0',
        cursor: '#818cf8',
        black: '#1e293b',
        red: '#f87171',
        green: '#4ade80',
        yellow: '#fbbf24',
        blue: '#60a5fa',
        magenta: '#c084fc',
        cyan: '#22d3ee',
        white: '#f1f5f9',
      },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(el);
    fitAddon.fit();

    xtermRef.current = term;
    fitRef.current = fitAddon;

    const ro = new ResizeObserver(() => {
      try {
        fitAddon.fit();
      } catch {
        // ignore resize before layout settle
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      term.dispose();
      xtermRef.current = null;
      fitRef.current = null;
    };
  }, []);

  useEffect(() => {
    const term = xtermRef.current;
    if (!term) return;
    term.reset();
    if (activeBuffer) {
      term.write(activeBuffer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const write = useCallback((chunk: string) => {
    xtermRef.current?.write(chunk);
  }, []);

  const reset = useCallback(() => {
    xtermRef.current?.reset();
  }, []);

  return { hostRef, write, reset };
}
