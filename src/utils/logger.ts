import { randomUUID } from 'node:crypto';

export type RuntimeLogLevel = 'info' | 'warn' | 'error';

export interface RuntimeLogEntry {
  id: string;
  seq: number;
  timestamp: string;
  level: RuntimeLogLevel;
  tag: string;
  message: string;
  line: string;
}

type LogSubscriber = (entry: RuntimeLogEntry) => void;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad3(n: number): string {
  return String(n).padStart(3, '0');
}

function formatLocalTimestamp(date: Date): string {
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}.${pad3(date.getMilliseconds())}`
  );
}

export class RuntimeLogger {
  private readonly entries: RuntimeLogEntry[] = [];
  private readonly subscribers = new Set<LogSubscriber>();
  private seq = 0;

  constructor(private readonly maxEntries = 400) {}

  log(level: RuntimeLogLevel, tag: string, message: string, writeToStderr = true): RuntimeLogEntry {
    const now = new Date();
    const ts = formatLocalTimestamp(now);
    const levelLabel = level.toUpperCase().padEnd(5, ' ');
    const cleanMessage = message.replace(/\r?\n$/, '');
    const line = `[${ts}] [${levelLabel}] [${tag}] ${cleanMessage}`;

    const entry: RuntimeLogEntry = {
      id: randomUUID(),
      seq: ++this.seq,
      timestamp: now.toISOString(),
      level,
      tag,
      message: cleanMessage,
      line,
    };

    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }

    if (writeToStderr) {
      process.stderr.write(`${line}\n`);
    }

    for (const sub of this.subscribers) {
      try {
        sub(entry);
      } catch {
        // Ignore individual listener errors so logging never crashes callers
      }
    }

    return entry;
  }

  info(tag: string, message: string): RuntimeLogEntry {
    return this.log('info', tag, message);
  }

  warn(tag: string, message: string): RuntimeLogEntry {
    return this.log('warn', tag, message);
  }

  error(tag: string, message: string): RuntimeLogEntry {
    return this.log('error', tag, message);
  }

  list(limit = 200): RuntimeLogEntry[] {
    if (limit <= 0) return [];
    return this.entries.slice(-Math.min(limit, this.entries.length));
  }

  clear(): number {
    const count = this.entries.length;
    this.entries.length = 0;
    return count;
  }

  subscribe(listener: LogSubscriber): () => void {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }
}

export const runtimeLogger = new RuntimeLogger(400);
