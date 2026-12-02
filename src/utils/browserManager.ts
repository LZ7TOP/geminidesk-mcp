import { execFileSync, execSync, spawn, type ChildProcess } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export interface DetectedBrowser {
  name: string;
  path: string;
}

export interface BrowserConsoleEntry {
  timestamp: string;
  level: 'log' | 'info' | 'warn' | 'error' | 'debug';
  text: string;
  source: string;
  url?: string;
  lineNumber?: number;
}

export interface BrowserPageError {
  timestamp: string;
  message: string;
  stack?: string;
  url?: string;
  lineNumber?: number;
}

export interface BrowserNetworkEntry {
  requestId: string;
  timestamp: string;
  method: string;
  url: string;
  resourceType?: string;
  status?: number;
  statusText?: string;
  mimeType?: string;
  failed: boolean;
  errorText?: string;
  startedMs: number;
  durationMs?: number;
}

export interface BrowserPageTarget {
  id: string;
  title: string;
  url: string;
  active: boolean;
}

export interface BrowserStatusSnapshot {
  detected: DetectedBrowser[];
  defaultExecutable: string | null;
  activeCdpEndpoints: Array<{ source: string; cdpUrl: string; browser?: string }>;
  running: boolean;
  connected: boolean;
  mode: 'managed' | 'attached' | 'idle';
  headless: boolean;
  pid: number | null;
  cdpUrl: string | null;
  executablePath: string | null;
  activeTargetId: string | null;
  viewport: { width: number; height: number; deviceScaleFactor: number };
  pages: BrowserPageTarget[];
  counts: {
    consoleLogs: number;
    consoleErrors: number;
    pageErrors: number;
    networkRequests: number;
    failedRequests: number;
  };
}

interface CdpTargetDescriptor {
  id: string;
  type: string;
  title: string;
  url: string;
  webSocketDebuggerUrl?: string;
}

const MAX_CONSOLE_LOGS = 300;
const MAX_PAGE_ERRORS = 100;
const MAX_NETWORK_ENTRIES = 300;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() =>
        port > 0 ? resolve(port) : reject(new Error('Failed to acquire free port')),
      );
    });
  });
}

function whichBinary(bin: string): string {
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(cmd, [bin], {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    })
      .toString()
      .trim();
    return out.split(/\r?\n/)[0]?.trim() || '';
  } catch {
    return '';
  }
}

export function detectBrowserBinaries(explicitPath?: string): {
  defaultExecutable: string | null;
  detected: DetectedBrowser[];
} {
  const candidates: DetectedBrowser[] = [];
  const push = (name: string, p: string | undefined) => {
    if (!p || !p.trim()) return;
    const normalized = path.normalize(p.trim());
    if (candidates.some((c) => c.path.toLowerCase() === normalized.toLowerCase())) return;
    if (fsSync.existsSync(normalized)) {
      candidates.push({ name, path: normalized });
    }
  };

  if (explicitPath?.trim()) {
    push('Custom Browser', explicitPath);
  }
  if (process.env.CHROME_PATH?.trim()) {
    push('Chrome (CHROME_PATH)', process.env.CHROME_PATH);
  }

  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    push('Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
    push('Google Chrome (x86)', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe');
    push(
      'Google Chrome (User)',
      path.join(localApp, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    );
    push('Microsoft Edge', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
    push('Microsoft Edge (x64)', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe');
    push(
      'Brave Browser',
      'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    );
  } else if (process.platform === 'darwin') {
    const macApps = ['Google Chrome', 'Microsoft Edge', 'Chromium', 'Brave Browser', 'Arc'];
    for (const app of macApps) {
      push(app, `/Applications/${app}.app/Contents/MacOS/${app}`);
      push(app, path.join(os.homedir(), 'Applications', `${app}.app`, 'Contents', 'MacOS', app));
    }
  } else {
    for (const [label, bin] of [
      ['Google Chrome', 'google-chrome'],
      ['Google Chrome Stable', 'google-chrome-stable'],
      ['Chromium', 'chromium'],
      ['Chromium Browser', 'chromium-browser'],
      ['Microsoft Edge', 'microsoft-edge'],
    ]) {
      const resolved = whichBinary(bin);
      if (resolved) push(label, resolved);
    }
  }

  return {
    defaultExecutable: candidates[0]?.path ?? null,
    detected: candidates,
  };
}

export async function detectActiveCdpEndpoints(): Promise<
  Array<{ source: string; cdpUrl: string; browser?: string }>
> {
  const endpoints: Array<{ source: string; cdpUrl: string; browser?: string }> = [];
  const seen = new Set<string>();

  const probeHttp = async (source: string, baseUrl: string) => {
    const clean = baseUrl.replace(/\/+$/, '');
    if (seen.has(clean)) return;
    try {
      const res = await fetch(`${clean}/json/version`, { signal: AbortSignal.timeout(500) });
      if (!res.ok) return;
      const info = (await res.json()) as { Browser?: string };
      seen.add(clean);
      endpoints.push({ source, cdpUrl: clean, browser: info.Browser });
    } catch {
      // not reachable
    }
  };

  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const portFiles: Array<[string, string]> = [
      [
        'Chrome DevToolsActivePort',
        path.join(localApp, 'Google', 'Chrome', 'User Data', 'DevToolsActivePort'),
      ],
      [
        'Edge DevToolsActivePort',
        path.join(localApp, 'Microsoft', 'Edge', 'User Data', 'DevToolsActivePort'),
      ],
    ];
    for (const [label, file] of portFiles) {
      try {
        if (fsSync.existsSync(file)) {
          const firstLine = fsSync.readFileSync(file, 'utf8').split(/\r?\n/)[0]?.trim();
          const portNum = Number(firstLine);
          if (Number.isInteger(portNum) && portNum > 0 && portNum < 65536) {
            await probeHttp(label, `http://127.0.0.1:${portNum}`);
          }
        }
      } catch {
        // ignore
      }
    }
  }

  await probeHttp('Default CDP Port 9222', 'http://127.0.0.1:9222');
  return endpoints;
}

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<
    number,
    {
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private listeners = new Map<string, Set<(params: Record<string, unknown>) => void>>();
  private closed = false;
  private onCloseCallbacks = new Set<() => void>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev) => {
      try {
        const raw =
          typeof ev.data === 'string'
            ? ev.data
            : Buffer.from(ev.data as ArrayBuffer).toString('utf8');
        const msg = JSON.parse(raw) as {
          id?: number;
          method?: string;
          params?: Record<string, unknown>;
          result?: unknown;
          error?: { message?: string; code?: number };
        };
        if (typeof msg.id === 'number') {
          const entry = this.pending.get(msg.id);
          if (!entry) return;
          this.pending.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.error) {
            entry.reject(
              new Error(`${msg.error.message || 'CDP error'} (code ${msg.error.code ?? -1})`),
            );
          } else {
            entry.resolve(msg.result);
          }
          return;
        }
        if (msg.method) {
          const handlers = this.listeners.get(msg.method);
          if (handlers) {
            const params = msg.params ?? {};
            for (const fn of handlers) {
              try {
                fn(params);
              } catch {
                // ignore handler exceptions
              }
            }
          }
        }
      } catch {
        // ignore malformed frames
      }
    });

    const handleDisconnect = (reason: string) => {
      if (this.closed) return;
      this.closed = true;
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(`CDP connection closed: ${reason}`));
      }
      this.pending.clear();
      for (const cb of this.onCloseCallbacks) cb();
      this.onCloseCallbacks.clear();
    };

    ws.addEventListener('close', (ev) => handleDisconnect(`code ${ev.code}`));
    ws.addEventListener('error', () => handleDisconnect('websocket error'));
  }

  static connect(wsUrl: string, timeoutMs = 10_000): Promise<CdpClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {}
        reject(new Error(`CDP WebSocket connection timed out: ${wsUrl}`));
      }, timeoutMs);

      ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve(new CdpClient(ws));
        },
        { once: true },
      );
      ws.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error(`Failed to connect CDP WebSocket: ${wsUrl}`));
        },
        { once: true },
      );
    });
  }

  isOpen(): boolean {
    return !this.closed && this.ws.readyState === WebSocket.OPEN;
  }

  send<T = Record<string, unknown>>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 20_000,
  ): Promise<T> {
    if (!this.isOpen()) {
      return Promise.reject(new Error('CDP WebSocket is not connected.'));
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP command timed out (${timeoutMs}ms): ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: resolve as (val: unknown) => void,
        reject,
        timer,
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method: string, handler: (params: Record<string, unknown>) => void): () => void {
    let set = this.listeners.get(method);
    if (!set) {
      set = new Set();
      this.listeners.set(method, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  onDisconnect(cb: () => void): () => void {
    this.onCloseCallbacks.add(cb);
    return () => this.onCloseCallbacks.delete(cb);
  }

  waitForEvent(method: string, timeoutMs = 15_000): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const off = this.on(method, (params) => {
        clearTimeout(timer);
        off();
        resolve(params);
      });
      const timer = setTimeout(() => {
        off();
        reject(new Error(`Timed out waiting for CDP event: ${method}`));
      }, timeoutMs);
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.ws.close();
    } catch {}
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('CDP client closed'));
    }
    this.pending.clear();
  }
}

function formatRemoteObjectArg(arg: Record<string, unknown>): string {
  if (typeof arg.value === 'string') return arg.value;
  if (arg.value !== undefined) {
    try {
      return JSON.stringify(arg.value);
    } catch {
      return String(arg.value);
    }
  }
  if (typeof arg.description === 'string') return arg.description;
  if (typeof arg.unserializableValue === 'string') return arg.unserializableValue;
  return `[${String(arg.type || 'object')}]`;
}

class BrowserManager {
  private child: ChildProcess | null = null;
  private mode: 'managed' | 'attached' | 'idle' = 'idle';
  private baseHttpUrl: string | null = null;
  private executablePath: string | null = null;
  private userDataDir: string | null = null;
  private isTempProfile = true;
  private headless = true;
  private activeTargetId: string | null = null;
  private client: CdpClient | null = null;
  private viewport = { width: 1440, height: 900, deviceScaleFactor: 1 };

  private consoleLogs: BrowserConsoleEntry[] = [];
  private pageErrors: BrowserPageError[] = [];
  private networkMap = new Map<string, BrowserNetworkEntry>();
  private networkOrder: string[] = [];

  constructor() {
    const cleanup = () => {
      void this.close().catch(() => {});
    };
    process.once('exit', cleanup);
    process.once('SIGINT', cleanup);
    process.once('SIGTERM', cleanup);
  }

  private pushConsoleLog(entry: BrowserConsoleEntry): void {
    this.consoleLogs.push(entry);
    if (this.consoleLogs.length > MAX_CONSOLE_LOGS) {
      this.consoleLogs.splice(0, this.consoleLogs.length - MAX_CONSOLE_LOGS);
    }
  }

  private pushPageError(entry: BrowserPageError): void {
    this.pageErrors.push(entry);
    if (this.pageErrors.length > MAX_PAGE_ERRORS) {
      this.pageErrors.splice(0, this.pageErrors.length - MAX_PAGE_ERRORS);
    }
  }

  private upsertNetwork(entry: BrowserNetworkEntry): void {
    if (!this.networkMap.has(entry.requestId)) {
      this.networkOrder.push(entry.requestId);
      while (this.networkOrder.length > MAX_NETWORK_ENTRIES) {
        const oldest = this.networkOrder.shift();
        if (oldest) this.networkMap.delete(oldest);
      }
    }
    this.networkMap.set(entry.requestId, entry);
  }

  clearDiagnostics(): void {
    this.consoleLogs = [];
    this.pageErrors = [];
    this.networkMap.clear();
    this.networkOrder = [];
  }

  private async fetchTargets(): Promise<CdpTargetDescriptor[]> {
    if (!this.baseHttpUrl) return [];
    const res = await fetch(`${this.baseHttpUrl}/json/list`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) throw new Error(`CDP /json/list returned HTTP ${res.status}`);
    const list = (await res.json()) as CdpTargetDescriptor[];
    return Array.isArray(list) ? list : [];
  }

  private async isAlive(): Promise<boolean> {
    if (!this.baseHttpUrl) return false;
    try {
      const res = await fetch(`${this.baseHttpUrl}/json/version`, {
        signal: AbortSignal.timeout(1500),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  private bindClientEvents(client: CdpClient): void {
    client.on('Runtime.consoleAPICalled', (params) => {
      const rawType = String(params.type || 'log');
      const level: BrowserConsoleEntry['level'] =
        rawType === 'warning' || rawType === 'warn'
          ? 'warn'
          : rawType === 'error' || rawType === 'assert'
            ? 'error'
            : rawType === 'info'
              ? 'info'
              : rawType === 'debug'
                ? 'debug'
                : 'log';
      const args = Array.isArray(params.args)
        ? (params.args as Array<Record<string, unknown>>).map(formatRemoteObjectArg)
        : [];
      const stackFrames = (
        params.stackTrace as { callFrames?: Array<Record<string, unknown>> } | undefined
      )?.callFrames;
      const topFrame = stackFrames?.[0];
      this.pushConsoleLog({
        timestamp: new Date().toISOString(),
        level,
        text: args.join(' ').slice(0, 2000),
        source: 'console',
        url: typeof topFrame?.url === 'string' ? topFrame.url : undefined,
        lineNumber: typeof topFrame?.lineNumber === 'number' ? topFrame.lineNumber + 1 : undefined,
      });
    });

    client.on('Log.entryAdded', (params) => {
      const entry = (params.entry ?? {}) as Record<string, unknown>;
      const rawLevel = String(entry.level || 'info');
      const level: BrowserConsoleEntry['level'] =
        rawLevel === 'warning'
          ? 'warn'
          : rawLevel === 'error'
            ? 'error'
            : rawLevel === 'verbose'
              ? 'debug'
              : 'info';
      const text = String(entry.text || '');
      if (!text) return;
      this.pushConsoleLog({
        timestamp: new Date().toISOString(),
        level,
        text: text.slice(0, 2000),
        source: String(entry.source || 'browser'),
        url: typeof entry.url === 'string' ? entry.url : undefined,
        lineNumber: typeof entry.lineNumber === 'number' ? entry.lineNumber + 1 : undefined,
      });
    });

    client.on('Runtime.exceptionThrown', (params) => {
      const details = (params.exceptionDetails ?? {}) as Record<string, unknown>;
      const exception = (details.exception ?? {}) as Record<string, unknown>;
      const message =
        (typeof exception.description === 'string' && exception.description) ||
        (typeof details.text === 'string' && details.text) ||
        'Uncaught page exception';
      this.pushPageError({
        timestamp: new Date().toISOString(),
        message: message.slice(0, 2000),
        stack:
          typeof exception.description === 'string'
            ? exception.description.slice(0, 4000)
            : undefined,
        url: typeof details.url === 'string' ? details.url : undefined,
        lineNumber: typeof details.lineNumber === 'number' ? details.lineNumber + 1 : undefined,
      });
    });

    client.on('Network.requestWillBeSent', (params) => {
      const requestId = String(params.requestId || '');
      const req = (params.request ?? {}) as Record<string, unknown>;
      if (!requestId) return;
      this.upsertNetwork({
        requestId,
        timestamp: new Date().toISOString(),
        method: String(req.method || 'GET'),
        url: String(req.url || ''),
        resourceType: typeof params.type === 'string' ? params.type : undefined,
        failed: false,
        startedMs: Date.now(),
      });
    });

    client.on('Network.responseReceived', (params) => {
      const requestId = String(params.requestId || '');
      const existing = this.networkMap.get(requestId);
      const resp = (params.response ?? {}) as Record<string, unknown>;
      const status = typeof resp.status === 'number' ? resp.status : undefined;
      const entry: BrowserNetworkEntry = existing ?? {
        requestId,
        timestamp: new Date().toISOString(),
        method: 'GET',
        url: String(resp.url || ''),
        failed: false,
        startedMs: Date.now(),
      };
      entry.status = status;
      entry.statusText = typeof resp.statusText === 'string' ? resp.statusText : undefined;
      entry.mimeType = typeof resp.mimeType === 'string' ? resp.mimeType : undefined;
      if (status !== undefined && status >= 400) {
        entry.failed = true;
        entry.errorText = `HTTP ${status}${entry.statusText ? ` ${entry.statusText}` : ''}`;
      }
      entry.durationMs = Math.max(0, Date.now() - entry.startedMs);
      this.upsertNetwork(entry);
    });

    client.on('Network.loadingFinished', (params) => {
      const requestId = String(params.requestId || '');
      const existing = this.networkMap.get(requestId);
      if (!existing) return;
      existing.durationMs = Math.max(0, Date.now() - existing.startedMs);
    });

    client.on('Network.loadingFailed', (params) => {
      const requestId = String(params.requestId || '');
      const existing = this.networkMap.get(requestId);
      if (!existing) return;
      existing.failed = Boolean(!params.canceled);
      existing.errorText =
        typeof params.errorText === 'string' ? params.errorText : 'Network error';
      existing.durationMs = Math.max(0, Date.now() - existing.startedMs);
    });

    client.onDisconnect(() => {
      if (this.client === client) {
        this.client = null;
      }
    });
  }

  private async attachToPage(targetId?: string, newTab = false): Promise<CdpClient> {
    if (!this.baseHttpUrl) {
      throw new Error('Browser CDP endpoint is not initialized.');
    }

    let targets = await this.fetchTargets();
    let target: CdpTargetDescriptor | undefined;

    if (newTab) {
      const res = await fetch(`${this.baseHttpUrl}/json/new?about:blank`, {
        method: 'PUT',
        signal: AbortSignal.timeout(3000),
      }).catch(() =>
        fetch(`${this.baseHttpUrl}/json/new?about:blank`, { signal: AbortSignal.timeout(3000) }),
      );
      if (res.ok) {
        target = (await res.json()) as CdpTargetDescriptor;
      }
    }

    if (!target && targetId) {
      target = targets.find((t) => t.id === targetId && t.type === 'page');
    }
    if (!target && this.activeTargetId) {
      target = targets.find((t) => t.id === this.activeTargetId && t.type === 'page');
    }
    if (!target) {
      target = targets.find((t) => t.type === 'page');
    }
    if (!target) {
      const res = await fetch(`${this.baseHttpUrl}/json/new?about:blank`, {
        method: 'PUT',
        signal: AbortSignal.timeout(3000),
      }).catch(() =>
        fetch(`${this.baseHttpUrl}/json/new?about:blank`, { signal: AbortSignal.timeout(3000) }),
      );
      if (res.ok) {
        target = (await res.json()) as CdpTargetDescriptor;
      } else {
        targets = await this.fetchTargets();
        target = targets.find((t) => t.type === 'page');
      }
    }

    if (!target?.webSocketDebuggerUrl) {
      throw new Error('No debuggable browser page target available.');
    }

    if (this.client && this.client.isOpen() && this.activeTargetId === target.id && !newTab) {
      return this.client;
    }

    this.client?.close();
    const client = await CdpClient.connect(target.webSocketDebuggerUrl);
    this.client = client;
    this.activeTargetId = target.id;
    this.bindClientEvents(client);

    await Promise.all([
      client.send('Page.enable'),
      client.send('Runtime.enable'),
      client.send('Log.enable'),
      client.send('Network.enable'),
      client.send('DOM.enable'),
    ]);

    await client.send('Emulation.setDeviceMetricsOverride', {
      width: this.viewport.width,
      height: this.viewport.height,
      deviceScaleFactor: this.viewport.deviceScaleFactor,
      mobile: this.viewport.width <= 500,
    });

    return client;
  }

  async ensureSession(opts?: {
    executablePath?: string;
    headless?: boolean;
    cdpUrl?: string;
    persistentProfile?: boolean;
    width?: number;
    height?: number;
    newTab?: boolean;
    targetId?: string;
  }): Promise<CdpClient> {
    const requestedWidth =
      opts?.width && opts.width >= 320 ? Math.round(opts.width) : this.viewport.width;
    const requestedHeight =
      opts?.height && opts.height >= 240 ? Math.round(opts.height) : this.viewport.height;
    const viewportChanged =
      requestedWidth !== this.viewport.width || requestedHeight !== this.viewport.height;
    this.viewport = {
      width: requestedWidth,
      height: requestedHeight,
      deviceScaleFactor: 1,
    };

    const wantsAttach = Boolean(opts?.cdpUrl?.trim());
    const wantsHeadlessChange =
      opts?.headless !== undefined && this.mode === 'managed' && opts.headless !== this.headless;
    const wantsProfileChange =
      opts?.persistentProfile !== undefined &&
      this.mode === 'managed' &&
      opts.persistentProfile === this.isTempProfile;

    if (
      (wantsAttach && opts?.cdpUrl?.trim().replace(/\/+$/, '') !== this.baseHttpUrl) ||
      wantsHeadlessChange ||
      wantsProfileChange
    ) {
      await this.close();
    }

    if (await this.isAlive()) {
      const client = await this.attachToPage(opts?.targetId, Boolean(opts?.newTab));
      if (viewportChanged) {
        await client.send('Emulation.setDeviceMetricsOverride', {
          width: this.viewport.width,
          height: this.viewport.height,
          deviceScaleFactor: this.viewport.deviceScaleFactor,
          mobile: this.viewport.width <= 500,
        });
      }
      return client;
    }

    // Attach to external Chrome CDP endpoint if supplied
    if (opts?.cdpUrl?.trim()) {
      this.baseHttpUrl = opts.cdpUrl.trim().replace(/\/+$/, '');
      this.mode = 'attached';
      this.headless = false;
      this.executablePath = null;
      return this.attachToPage(opts.targetId, Boolean(opts.newTab));
    }

    // Launch managed Chromium process
    const { defaultExecutable } = detectBrowserBinaries(opts?.executablePath);
    if (!defaultExecutable) {
      throw new Error(
        'No Chromium-based browser (Chrome / Edge / Chromium) found. Configure browser.executablePath or pass executablePath.',
      );
    }

    const debugPort = await getFreePort();
    const usePersistent = Boolean(opts?.persistentProfile);
    const userDataDir = usePersistent
      ? path.join(os.homedir(), '.local-system-mcp', 'browser-profile')
      : await fs.mkdtemp(path.join(os.tmpdir(), 'geminidesk-browser-'));
    if (usePersistent) {
      await fs.mkdir(userDataDir, { recursive: true });
    }
    const headless = opts?.headless ?? true;

    const launchArgs = [
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-sync',
      '--disable-features=Translate',
      `--window-size=${this.viewport.width},${this.viewport.height}`,
    ];
    if (headless) {
      launchArgs.push('--headless=new', '--disable-gpu');
    }
    launchArgs.push('about:blank');

    const child = spawn(defaultExecutable, launchArgs, {
      stdio: 'ignore',
      windowsHide: true,
      detached: false,
    });

    this.child = child;
    this.mode = 'managed';
    this.headless = headless;
    this.executablePath = defaultExecutable;
    this.userDataDir = userDataDir;
    this.isTempProfile = !usePersistent;
    this.baseHttpUrl = `http://127.0.0.1:${debugPort}`;

    child.once('exit', () => {
      if (this.child === child) {
        this.child = null;
        this.mode = 'idle';
        this.baseHttpUrl = null;
        this.activeTargetId = null;
        this.client?.close();
        this.client = null;
      }
    });

    // Wait for CDP endpoint
    const startedAt = Date.now();
    let ready = false;
    while (Date.now() - startedAt < 15_000) {
      if (await this.isAlive()) {
        ready = true;
        break;
      }
      if (child.exitCode !== null) {
        throw new Error(`Browser exited immediately with code ${child.exitCode}`);
      }
      await sleep(150);
    }
    if (!ready) {
      await this.close();
      throw new Error('Timed out waiting for Chrome DevTools Protocol port to open.');
    }

    return this.attachToPage(opts?.targetId, false);
  }

  async getStatus(explicitExecutable?: string): Promise<BrowserStatusSnapshot> {
    const [detectedInfo, activeCdpEndpoints, alive] = await Promise.all([
      Promise.resolve(detectBrowserBinaries(explicitExecutable)),
      detectActiveCdpEndpoints(),
      this.isAlive(),
    ]);
    let pages: BrowserPageTarget[] = [];
    if (alive) {
      try {
        const list = await this.fetchTargets();
        pages = list
          .filter((t) => t.type === 'page')
          .map((t) => ({
            id: t.id,
            title: t.title || '(untitled)',
            url: t.url || 'about:blank',
            active: t.id === this.activeTargetId,
          }));
      } catch {
        pages = [];
      }
    }

    const consoleErrors = this.consoleLogs.filter((l) => l.level === 'error').length;
    const failedRequests = Array.from(this.networkMap.values()).filter((n) => n.failed).length;

    return {
      detected: detectedInfo.detected,
      defaultExecutable: detectedInfo.defaultExecutable,
      activeCdpEndpoints,
      running: alive,
      connected: Boolean(this.client?.isOpen()),
      mode: alive ? this.mode : 'idle',
      headless: this.headless,
      pid: this.child?.pid ?? null,
      cdpUrl: alive ? this.baseHttpUrl : null,
      executablePath: this.executablePath,
      activeTargetId: this.activeTargetId,
      viewport: this.viewport,
      pages,
      counts: {
        consoleLogs: this.consoleLogs.length,
        consoleErrors,
        pageErrors: this.pageErrors.length,
        networkRequests: this.networkMap.size,
        failedRequests,
      },
    };
  }

  async openUrl(opts: {
    url: string;
    executablePath?: string;
    headless?: boolean;
    cdpUrl?: string;
    persistentProfile?: boolean;
    targetId?: string;
    width?: number;
    height?: number;
    waitAfterMs?: number;
    newTab?: boolean;
    clearLogs?: boolean;
    timeoutMs?: number;
  }): Promise<{
    url: string;
    title: string;
    targetId: string | null;
    loadDurationMs: number;
    consoleErrors: number;
    pageErrors: number;
    failedRequests: number;
  }> {
    const targetUrl = opts.url.trim();
    if (!/^(https?:\/\/|about:blank)/i.test(targetUrl)) {
      throw new Error('Only http://, https://, or about:blank URLs are allowed.');
    }

    const client = await this.ensureSession({
      executablePath: opts.executablePath,
      headless: opts.headless,
      cdpUrl: opts.cdpUrl,
      persistentProfile: opts.persistentProfile,
      targetId: opts.targetId,
      width: opts.width,
      height: opts.height,
      newTab: opts.newTab,
    });

    if (opts.clearLogs !== false) {
      this.clearDiagnostics();
    }

    const startedAt = Date.now();
    const loadWait = client
      .waitForEvent('Page.loadEventFired', opts.timeoutMs ?? 20_000)
      .catch(() => null);
    const navRes = await client.send<{ errorText?: string }>('Page.navigate', { url: targetUrl });
    if (navRes.errorText) {
      throw new Error(`Navigation failed: ${navRes.errorText}`);
    }
    await loadWait;
    await sleep(Math.max(100, Math.min(10_000, opts.waitAfterMs ?? 800)));

    const meta = await this.evaluateInternal<{ url: string; title: string }>(
      client,
      `({ url: location.href, title: document.title || '' })`,
    );

    return {
      url: meta?.url || targetUrl,
      title: meta?.title || '',
      targetId: this.activeTargetId,
      loadDurationMs: Date.now() - startedAt,
      consoleErrors: this.consoleLogs.filter((l) => l.level === 'error').length,
      pageErrors: this.pageErrors.length,
      failedRequests: Array.from(this.networkMap.values()).filter((n) => n.failed).length,
    };
  }

  private async evaluateInternal<T = unknown>(
    client: CdpClient,
    expression: string,
    awaitPromise = true,
  ): Promise<T> {
    const res = await client.send<{
      result?: { value?: T; type?: string; description?: string };
      exceptionDetails?: { text?: string; exception?: { description?: string } };
    }>('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const msg =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'Page evaluation error';
      throw new Error(msg);
    }
    return res.result?.value as T;
  }

  async inspectPage(opts?: {
    url?: string;
    executablePath?: string;
    headless?: boolean;
    cdpUrl?: string;
    persistentProfile?: boolean;
    targetId?: string;
    maxTextLength?: number;
    maxLogs?: number;
    maxRequests?: number;
    includeHtml?: boolean;
  }): Promise<Record<string, unknown>> {
    if (opts?.url?.trim()) {
      await this.openUrl({
        url: opts.url,
        executablePath: opts.executablePath,
        headless: opts.headless,
        cdpUrl: opts.cdpUrl,
        persistentProfile: opts.persistentProfile,
        targetId: opts.targetId,
      });
    }
    const client = await this.ensureSession({
      executablePath: opts?.executablePath,
      headless: opts?.headless,
      cdpUrl: opts?.cdpUrl,
      persistentProfile: opts?.persistentProfile,
      targetId: opts?.targetId,
    });

    const maxText = Math.max(500, Math.min(20_000, opts?.maxTextLength ?? 4000));
    const includeHtml = Boolean(opts?.includeHtml);

    const domSnapshot = await this.evaluateInternal<Record<string, unknown>>(
      client,
      `(() => {
        const text = (document.body?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim();
        const headings = Array.from(document.querySelectorAll('h1,h2,h3'))
          .slice(0, 20)
          .map((el) => ({ tag: el.tagName.toLowerCase(), text: (el.textContent || '').trim().slice(0, 120) }))
          .filter((h) => h.text);
        const brokenImages = Array.from(document.querySelectorAll('img')).filter((img) => !img.complete || img.naturalWidth === 0).length;
        const overlays = [];
        const viteEl = document.querySelector('vite-error-overlay');
        if (viteEl) {
          const shadowText = viteEl.shadowRoot?.textContent || viteEl.textContent || 'Vite error overlay detected';
          overlays.push({ type: 'vite-error-overlay', message: shadowText.trim().slice(0, 1500) });
        }
        const wpEl = document.querySelector('#webpack-dev-server-client-overlay');
        if (wpEl) {
          overlays.push({ type: 'webpack-overlay', message: (wpEl.textContent || 'Webpack error overlay').trim().slice(0, 1500) });
        }
        const nextEl = document.querySelector('nextjs-portal');
        if (nextEl && nextEl.shadowRoot?.textContent?.trim()) {
          overlays.push({ type: 'nextjs-overlay', message: nextEl.shadowRoot.textContent.trim().slice(0, 1500) });
        }
        return {
          url: location.href,
          title: document.title || '',
          readyState: document.readyState,
          lang: document.documentElement.lang || '',
          viewport: {
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            scrollWidth: document.documentElement.scrollWidth,
            scrollHeight: document.documentElement.scrollHeight,
          },
          counts: {
            headings: document.querySelectorAll('h1,h2,h3,h4').length,
            links: document.querySelectorAll('a').length,
            buttons: document.querySelectorAll('button,[role="button"]').length,
            inputs: document.querySelectorAll('input,textarea,select').length,
            images: document.querySelectorAll('img').length,
            brokenImages,
          },
          headings,
          overlays,
          textExcerpt: text.slice(0, ${maxText}),
          textTruncated: text.length > ${maxText},
          ${includeHtml ? 'htmlExcerpt: (document.documentElement.outerHTML || "").slice(0, 12000),' : ''}
        };
      })()`,
    );

    const maxLogs = Math.max(10, Math.min(200, opts?.maxLogs ?? 50));
    const maxRequests = Math.max(10, Math.min(200, opts?.maxRequests ?? 50));

    const consoleErrors = this.consoleLogs.filter((l) => l.level === 'error');
    const consoleWarnings = this.consoleLogs.filter((l) => l.level === 'warn');
    const allRequests = this.networkOrder
      .map((id) => this.networkMap.get(id))
      .filter((r): r is BrowserNetworkEntry => Boolean(r));
    const failedRequests = allRequests.filter((r) => r.failed);

    const overlays = Array.isArray(domSnapshot?.overlays) ? domSnapshot.overlays : [];
    const brokenImages = Number(
      ((domSnapshot?.counts as Record<string, unknown> | undefined)?.brokenImages as number) || 0,
    );

    const issues: string[] = [];
    if (overlays.length > 0) issues.push(`Detected ${overlays.length} dev error overlay(s)`);
    if (this.pageErrors.length > 0)
      issues.push(`${this.pageErrors.length} uncaught JS exception(s)`);
    if (consoleErrors.length > 0) issues.push(`${consoleErrors.length} console.error log(s)`);
    if (failedRequests.length > 0)
      issues.push(`${failedRequests.length} failed/4xx/5xx network request(s)`);
    if (brokenImages > 0) issues.push(`${brokenImages} broken image(s)`);
    if (!domSnapshot?.textExcerpt) issues.push('Visible body text is empty');

    return {
      health: {
        healthy: issues.length === 0,
        issueCount: issues.length,
        issues,
      },
      page: domSnapshot,
      console: {
        total: this.consoleLogs.length,
        errorCount: consoleErrors.length,
        warningCount: consoleWarnings.length,
        entries: this.consoleLogs.slice(-maxLogs),
      },
      pageErrors: this.pageErrors.slice(-maxLogs),
      network: {
        total: allRequests.length,
        failedCount: failedRequests.length,
        failed: failedRequests.slice(-maxRequests),
        recent: allRequests.slice(-maxRequests),
      },
    };
  }

  async screenshot(opts?: {
    url?: string;
    executablePath?: string;
    headless?: boolean;
    cdpUrl?: string;
    persistentProfile?: boolean;
    targetId?: string;
    fullPage?: boolean;
    selector?: string;
    format?: 'png' | 'jpeg' | 'webp';
    quality?: number;
    savePath?: string;
  }): Promise<{
    base64: string;
    mimeType: string;
    bytes: number;
    width: number;
    height: number;
    fullPage: boolean;
    selector?: string;
    url: string;
    title: string;
    savedPath?: string;
  }> {
    if (!opts?.url?.trim() && !opts?.cdpUrl?.trim() && !(await this.isAlive())) {
      throw new Error(
        'No active CDP browser session is open. Pass `url` to browser_screenshot / call browser_open first, or call `desktop_screenshot` to capture an already-open desktop Chrome/Edge window.',
      );
    }
    if (opts?.url?.trim()) {
      await this.openUrl({
        url: opts.url,
        executablePath: opts.executablePath,
        headless: opts.headless,
        cdpUrl: opts.cdpUrl,
        persistentProfile: opts.persistentProfile,
        targetId: opts.targetId,
      });
    }
    const client = await this.ensureSession({
      executablePath: opts?.executablePath,
      headless: opts?.headless,
      cdpUrl: opts?.cdpUrl,
      persistentProfile: opts?.persistentProfile,
      targetId: opts?.targetId,
    });

    const format = opts?.format ?? 'png';
    const captureParams: Record<string, unknown> = { format };
    if (format !== 'png') {
      captureParams.quality = Math.max(10, Math.min(100, opts?.quality ?? 85));
    }

    let captureWidth = this.viewport.width;
    let captureHeight = this.viewport.height;

    if (opts?.selector?.trim()) {
      const selJson = JSON.stringify(opts.selector.trim());
      const rect = await this.evaluateInternal<{
        x: number;
        y: number;
        width: number;
        height: number;
      } | null>(
        client,
        `(() => {
          const el = document.querySelector(${selJson});
          if (!el) return null;
          el.scrollIntoView({ block: 'center', inline: 'center' });
          const r = el.getBoundingClientRect();
          return { x: Math.max(0, r.left), y: Math.max(0, r.top), width: r.width, height: r.height };
        })()`,
      );
      if (!rect || rect.width <= 0 || rect.height <= 0) {
        throw new Error(`Selector not found or has zero bounding box: ${opts.selector}`);
      }
      captureWidth = Math.ceil(rect.width);
      captureHeight = Math.ceil(rect.height);
      captureParams.clip = {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        scale: 1,
      };
    } else if (opts?.fullPage) {
      const metrics = await client.send<{
        contentSize?: { width?: number; height?: number };
        cssContentSize?: { width?: number; height?: number };
      }>('Page.getLayoutMetrics');
      const contentSize = metrics.cssContentSize || metrics.contentSize;
      const fullW = Math.max(
        this.viewport.width,
        Math.ceil(contentSize?.width || this.viewport.width),
      );
      const fullH = Math.min(
        12000,
        Math.max(this.viewport.height, Math.ceil(contentSize?.height || this.viewport.height)),
      );
      captureWidth = fullW;
      captureHeight = fullH;
      captureParams.captureBeyondViewport = true;
      captureParams.clip = { x: 0, y: 0, width: fullW, height: fullH, scale: 1 };
    }

    const shot = await client.send<{ data: string }>(
      'Page.captureScreenshot',
      captureParams,
      25_000,
    );
    const buf = Buffer.from(shot.data, 'base64');
    const mimeType =
      format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';

    let savedPath: string | undefined;
    if (opts?.savePath) {
      await fs.mkdir(path.dirname(opts.savePath), { recursive: true });
      await fs.writeFile(opts.savePath, buf);
      savedPath = opts.savePath;
    }

    const meta = await this.evaluateInternal<{ url: string; title: string }>(
      client,
      `({ url: location.href, title: document.title || '' })`,
    );

    return {
      base64: shot.data,
      mimeType,
      bytes: buf.length,
      width: captureWidth,
      height: captureHeight,
      fullPage: Boolean(opts?.fullPage),
      ...(opts?.selector ? { selector: opts.selector } : {}),
      url: meta?.url || '',
      title: meta?.title || '',
      ...(savedPath ? { savedPath } : {}),
    };
  }

  async interact(opts: {
    action:
      'click' | 'fill' | 'type' | 'press' | 'hover' | 'scroll' | 'select' | 'wait_for_selector';
    selector?: string;
    text?: string;
    value?: string;
    key?: string;
    x?: number;
    y?: number;
    deltaY?: number;
    timeoutMs?: number;
  }): Promise<Record<string, unknown>> {
    const client = await this.ensureSession();
    const timeoutMs = Math.max(500, Math.min(30_000, opts.timeoutMs ?? 8000));

    if (opts.action === 'wait_for_selector') {
      if (!opts.selector?.trim()) throw new Error('selector is required for wait_for_selector');
      const selJson = JSON.stringify(opts.selector.trim());
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const found = await this.evaluateInternal<boolean>(
          client,
          `(() => {
            const el = document.querySelector(${selJson});
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          })()`,
        );
        if (found) {
          return { ok: true, action: opts.action, selector: opts.selector, visible: true };
        }
        await sleep(150);
      }
      throw new Error(`Timed out waiting for selector: ${opts.selector}`);
    }

    if (opts.action === 'scroll') {
      const dy = opts.deltaY ?? 600;
      const selJson = opts.selector ? JSON.stringify(opts.selector.trim()) : 'null';
      const pos = await this.evaluateInternal<{ scrollX: number; scrollY: number }>(
        client,
        `(() => {
          const el = ${selJson} ? document.querySelector(${selJson}) : null;
          if (el) el.scrollBy({ top: ${dy}, behavior: 'instant' });
          else window.scrollBy({ top: ${dy}, behavior: 'instant' });
          return { scrollX: window.scrollX, scrollY: window.scrollY };
        })()`,
      );
      return { ok: true, action: 'scroll', deltaY: dy, ...pos };
    }

    if (opts.action === 'press') {
      const key = opts.key || 'Enter';
      const keyCode = key === 'Enter' ? 13 : key === 'Escape' ? 27 : key === 'Tab' ? 9 : 0;
      await client.send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode,
      });
      await client.send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode,
      });
      return { ok: true, action: 'press', key };
    }

    if (opts.action === 'click' || opts.action === 'hover') {
      let cx = opts.x;
      let cy = opts.y;
      let matchedLabel = '';
      if (cx === undefined || cy === undefined) {
        if (!opts.selector?.trim() && !opts.text?.trim()) {
          throw new Error(`selector, text, or x/y coordinates required for ${opts.action}`);
        }
        const selJson = JSON.stringify(opts.selector?.trim() || '');
        const textJson = JSON.stringify(opts.text?.trim() || '');
        const point = await this.evaluateInternal<{
          x: number;
          y: number;
          tag: string;
          label: string;
        } | null>(
          client,
          `(() => {
            let el = ${selJson} ? document.querySelector(${selJson}) : null;
            if (!el && ${textJson}) {
              const needle = ${textJson}.toLowerCase();
              const isVisible = (c) => {
                const r = c.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
              };
              const interactive = Array.from(
                document.querySelectorAll('button,a,[role="button"],input[type="submit"],label'),
              ).filter((c) => isVisible(c) && (c.textContent || '').trim().toLowerCase().includes(needle));
              const fallback = interactive.length > 0
                ? interactive
                : Array.from(document.querySelectorAll('span,div')).filter(
                    (c) => isVisible(c) && (c.textContent || '').trim().toLowerCase().includes(needle),
                  );
              fallback.sort((a, b) => (a.textContent || '').trim().length - (b.textContent || '').trim().length);
              el = fallback[0] || null;
            }
            if (!el) return null;
            el.scrollIntoView({ block: 'center', inline: 'center' });
            const r = el.getBoundingClientRect();
            return {
              x: r.left + r.width / 2,
              y: r.top + r.height / 2,
              tag: el.tagName.toLowerCase(),
              label: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 80),
            };
          })()`,
        );
        if (!point) {
          throw new Error(
            `Target element not found (${opts.selector ? `selector=${opts.selector}` : `text=${opts.text}`})`,
          );
        }
        cx = point.x;
        cy = point.y;
        matchedLabel = `${point.tag}${point.label ? ` "${point.label}"` : ''}`;
      }

      await client.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: cx,
        y: cy,
      });
      if (opts.action === 'click') {
        await client.send('Input.dispatchMouseEvent', {
          type: 'mousePressed',
          x: cx,
          y: cy,
          button: 'left',
          clickCount: 1,
        });
        await client.send('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          x: cx,
          y: cy,
          button: 'left',
          clickCount: 1,
        });
      }
      await sleep(150);
      return {
        ok: true,
        action: opts.action,
        x: Math.round(cx),
        y: Math.round(cy),
        matched: matchedLabel,
      };
    }

    if (opts.action === 'fill' || opts.action === 'type') {
      if (!opts.selector?.trim()) throw new Error(`selector is required for ${opts.action}`);
      const val = opts.value ?? opts.text ?? '';
      const selJson = JSON.stringify(opts.selector.trim());
      const valJson = JSON.stringify(val);

      if (opts.action === 'fill') {
        const res = await this.evaluateInternal<{ ok: boolean; error?: string; value?: string }>(
          client,
          `(() => {
            const el = document.querySelector(${selJson});
            if (!el) return { ok: false, error: 'Element not found' };
            el.scrollIntoView({ block: 'center', inline: 'center' });
            el.focus();
            const proto = el instanceof HTMLTextAreaElement
              ? HTMLTextAreaElement.prototype
              : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (setter) setter.call(el, ${valJson});
            else el.value = ${valJson};
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return { ok: true, value: el.value };
          })()`,
        );
        if (!res?.ok) throw new Error(res?.error || `Failed to fill ${opts.selector}`);
        return { ok: true, action: 'fill', selector: opts.selector, length: val.length };
      }

      // type via Input.insertText
      const focused = await this.evaluateInternal<boolean>(
        client,
        `(() => {
          const el = document.querySelector(${selJson});
          if (!el) return false;
          el.scrollIntoView({ block: 'center', inline: 'center' });
          el.focus();
          return true;
        })()`,
      );
      if (!focused) throw new Error(`Element not found: ${opts.selector}`);
      await client.send('Input.insertText', { text: val });
      return { ok: true, action: 'type', selector: opts.selector, length: val.length };
    }

    if (opts.action === 'select') {
      if (!opts.selector?.trim()) throw new Error('selector is required for select');
      const val = opts.value ?? opts.text ?? '';
      const selJson = JSON.stringify(opts.selector.trim());
      const valJson = JSON.stringify(val);
      const selected = await this.evaluateInternal<{ ok: boolean; value?: string; error?: string }>(
        client,
        `(() => {
          const el = document.querySelector(${selJson});
          if (!el || !(el instanceof HTMLSelectElement)) return { ok: false, error: 'Select element not found' };
          const opt = Array.from(el.options).find((o) => o.value === ${valJson} || o.text.trim() === ${valJson});
          if (!opt) return { ok: false, error: 'Option not found' };
          el.value = opt.value;
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return { ok: true, value: el.value };
        })()`,
      );
      if (!selected?.ok) throw new Error(selected?.error || 'Failed to select option');
      return { ok: true, action: 'select', selector: opts.selector, value: selected.value };
    }

    throw new Error(`Unsupported interact action: ${opts.action}`);
  }

  async evaluate(opts: { expression: string; awaitPromise?: boolean }): Promise<{
    value: unknown;
    type: string;
  }> {
    const client = await this.ensureSession();
    const res = await client.send<{
      result?: { value?: unknown; type?: string; description?: string };
      exceptionDetails?: { text?: string; exception?: { description?: string } };
    }>('Runtime.evaluate', {
      expression: opts.expression,
      awaitPromise: opts.awaitPromise ?? true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const msg =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'JavaScript evaluation failed';
      throw new Error(msg);
    }
    return {
      type: res.result?.type || typeof res.result?.value,
      value: res.result?.value !== undefined ? res.result.value : (res.result?.description ?? null),
    };
  }

  getConsoleLogs(opts?: {
    onlyErrors?: boolean;
    level?: string;
    limit?: number;
    clear?: boolean;
  }): {
    total: number;
    entries: BrowserConsoleEntry[];
    pageErrors: BrowserPageError[];
  } {
    let entries = [...this.consoleLogs];
    if (opts?.onlyErrors) {
      entries = entries.filter((e) => e.level === 'error');
    } else if (opts?.level && opts.level !== 'all') {
      entries = entries.filter((e) => e.level === opts.level);
    }
    const limit = Math.max(1, Math.min(300, opts?.limit ?? 100));
    const pageErrors = [...this.pageErrors].slice(-limit);
    const result = {
      total: entries.length,
      entries: entries.slice(-limit),
      pageErrors,
    };
    if (opts?.clear) {
      this.consoleLogs = [];
      this.pageErrors = [];
    }
    return result;
  }

  getNetworkRequests(opts?: {
    onlyErrors?: boolean;
    urlContains?: string;
    limit?: number;
    clear?: boolean;
  }): {
    total: number;
    failedCount: number;
    entries: BrowserNetworkEntry[];
  } {
    let entries = this.networkOrder
      .map((id) => this.networkMap.get(id))
      .filter((r): r is BrowserNetworkEntry => Boolean(r));
    if (opts?.onlyErrors) {
      entries = entries.filter((e) => e.failed);
    }
    if (opts?.urlContains?.trim()) {
      const needle = opts.urlContains.trim().toLowerCase();
      entries = entries.filter((e) => e.url.toLowerCase().includes(needle));
    }
    const limit = Math.max(1, Math.min(300, opts?.limit ?? 100));
    const result = {
      total: entries.length,
      failedCount: entries.filter((e) => e.failed).length,
      entries: entries.slice(-limit),
    };
    if (opts?.clear) {
      this.networkMap.clear();
      this.networkOrder = [];
    }
    return result;
  }

  async close(targetId?: string): Promise<{ closed: boolean; closedTargetId?: string }> {
    if (targetId && this.baseHttpUrl && (await this.isAlive())) {
      await fetch(`${this.baseHttpUrl}/json/close/${encodeURIComponent(targetId)}`, {
        signal: AbortSignal.timeout(2500),
      }).catch(() => {});
      if (this.activeTargetId === targetId) {
        this.client?.close();
        this.client = null;
        this.activeTargetId = null;
      }
      return { closed: true, closedTargetId: targetId };
    }

    this.client?.close();
    this.client = null;
    this.activeTargetId = null;
    this.baseHttpUrl = null;
    this.mode = 'idle';

    const child = this.child;
    this.child = null;
    if (child?.pid) {
      try {
        if (process.platform === 'win32') {
          execSync(`taskkill /T /F /PID ${child.pid}`, { stdio: 'ignore', timeout: 5000 });
        } else {
          child.kill('SIGTERM');
        }
      } catch {
        try {
          child.kill('SIGKILL');
        } catch {}
      }
    }

    const dir = this.userDataDir;
    const shouldRemoveTempDir = this.isTempProfile;
    this.userDataDir = null;
    this.isTempProfile = true;
    if (dir && shouldRemoveTempDir) {
      await sleep(150);
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }

    return { closed: true };
  }
}

export const browserManager = new BrowserManager();
