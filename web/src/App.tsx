import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  ChevronRight,
  Command,
  FileText,
  FolderOpen,
  Home,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Menu,
  Moon,
  Power,
  PowerOff,
  RefreshCw,
  Server,
  Settings,
  SlidersHorizontal,
  Sun,
  SunMoon,
  Terminal,
} from 'lucide-react';
import {
  ApiError,
  apiFetch,
  callTool,
  consumeSseStream,
  getStoredToken,
  registerUnauthorizedHandler,
  setStoredToken,
} from './lib/api';
import type {
  EnvInfo,
  QuickStartResult,
  QuickStartStep,
  RuntimeLogEntry,
  SanitizedConfig,
  ToolDescriptor,
  ViewKey,
} from './types';
import {
  Badge,
  BrandLogo,
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  inputCls,
  ModalDialog,
  ToastHost,
  type ToastItem,
} from './components/ui';
import { OverviewView } from './views/OverviewView';
import { FilesView } from './views/FilesView';
import { TerminalView } from './views/TerminalView';
import { AntigravityView } from './views/AntigravityView';
import { OpsView } from './views/OpsView';
import { LogsView } from './views/LogsView';
import { ConfigView } from './views/ConfigView';
import { SettingsView } from './views/SettingsView';

const NAV_ITEMS: Array<{
  key: ViewKey;
  label: string;
  group: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'overview', label: '系统总览', group: '工作台', icon: LayoutDashboard },
  { key: 'files', label: '文件管理', group: '工作台', icon: FolderOpen },
  { key: 'terminal', label: '流式终端', group: '工作台', icon: Terminal },
  { key: 'antigravity', label: '模型协同', group: '工作台', icon: Bot },
  { key: 'ops', label: '运维服务', group: '运维工具', icon: Server },
  { key: 'logs', label: '日志审计', group: '运维工具', icon: FileText },
  { key: 'config', label: '软件配置', group: '系统配置', icon: SlidersHorizontal },
  { key: 'settings', label: '接入设置', group: '系统配置', icon: Settings },
];

type ThemeMode = 'auto' | 'light' | 'dark';

export function App() {
  const [view, setView] = useState<ViewKey>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('color-scheme');
      return saved === 'light' || saved === 'dark' ? saved : 'auto';
    } catch {
      return 'auto';
    }
  });

  const [config, setConfig] = useState<SanitizedConfig | null>(null);
  const [tools, setTools] = useState<ToolDescriptor[]>([]);
  const [envInfo, setEnvInfo] = useState<EnvInfo | null>(null);
  const [online, setOnline] = useState(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Global Quick Start / Stop state
  const [quickBusy, setQuickBusy] = useState<'start' | 'stop' | null>(null);
  const [lastQuickSteps, setLastQuickSteps] = useState<QuickStartStep[]>([]);

  // Auth & Cmd+K Dialogs
  const [authOpen, setAuthOpen] = useState(false);
  const [authInput, setAuthInput] = useState(getStoredToken());
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [cmdkQuery, setCmdkQuery] = useState('');

  // Live Runtime Logs SSE state
  const [liveLogs, setLiveLogs] = useState<RuntimeLogEntry[]>([]);
  const [livePaused, setLivePaused] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const liveAbortRef = useRef<AbortController | null>(null);
  const [sseEpoch, setSseEpoch] = useState(0);

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  // Apply color-scheme preference cleanly
  useEffect(() => {
    const meta = document.querySelector('meta[name="color-scheme"]');
    try {
      if (theme === 'auto') {
        document.documentElement.removeAttribute('data-theme');
        meta?.setAttribute('content', 'light dark');
        localStorage.removeItem('color-scheme');
      } else {
        document.documentElement.dataset.theme = theme;
        meta?.setAttribute('content', theme);
        localStorage.setItem('color-scheme', theme);
      }
    } catch {
      // storage restricted: theme still applies for this session
    }
  }, [theme]);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setOnline(false);
      setAuthOpen(true);
    });
  }, []);

  // Keyboard Cmd+K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdkOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const bootstrap = useCallback(async () => {
    try {
      const [cfgRes, toolsRes] = await Promise.all([
        apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config'),
        apiFetch<{ ok: true; tools: ToolDescriptor[] }>('/api/tools'),
      ]);
      setConfig(cfgRes.config);
      setTools(toolsRes.tools);
      setOnline(true);
      setSseEpoch((n) => n + 1);

      const env = await callTool<EnvInfo>('terminal_env_info', {}).catch(() => null);
      if (env) setEnvInfo(env);
    } catch (err) {
      setOnline(false);
      notify((err as Error).message, 'err');
    }
  }, [notify]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Persistent SSE Runtime Logs Connection
  useEffect(() => {
    if (livePaused) {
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

  const handleQuickStart = useCallback(async () => {
    setQuickBusy('start');
    try {
      const res = await apiFetch<QuickStartResult>('/api/quick/start', {
        method: 'POST',
        body: '{}',
      });
      if (res.generatedToken) {
        setStoredToken(res.generatedToken);
        setAuthInput(res.generatedToken);
      }
      if (res.config) setConfig(res.config);
      setLastQuickSteps(res.steps || []);
      notify(
        res.cloudGemini?.hasPublicHttps
          ? `全部就绪：${res.cloudGemini.streamableUrl}`
          : '本地 HTTP 与 MCP 自检已就绪',
        'ok',
      );
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setQuickBusy(null);
    }
  }, [notify]);

  const handleQuickStop = useCallback(async () => {
    setQuickBusy('stop');
    try {
      const res = await apiFetch<{
        ok: true;
        killedTerminals: number;
        closedSessions: number;
      }>('/api/quick/stop', {
        method: 'POST',
        body: '{}',
      });
      setLastQuickSteps([]);
      notify(
        `已关闭公网隧道，中止终端 ${res.killedTerminals} 个，断开会话 ${res.closedSessions} 个`,
        'ok',
      );
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setQuickBusy(null);
    }
  }, [notify]);

  const handleClearLiveLogs = async () => {
    try {
      await apiFetch('/api/logs/stream', { method: 'DELETE' });
      setLiveLogs([]);
      notify('已清空运行日志缓冲区', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const cmdkResults = useMemo(() => {
    const q = cmdkQuery.trim().toLowerCase();
    const list: Array<{ label: string; hint: string; action: () => void }> = [
      {
        label: '一键启动全部（隧道 + Token + 自检）',
        hint: 'Quick Start',
        action: () => void handleQuickStart(),
      },
      {
        label: '一键关闭公网隧道与活跃任务',
        hint: 'Quick Stop',
        action: () => void handleQuickStop(),
      },
      ...NAV_ITEMS.map((item) => ({
        label: `切换到：${item.label}`,
        hint: item.key,
        action: () => setView(item.key),
      })),
    ];
    if (!q) return list;
    return list.filter(
      (i) => i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q),
    );
  }, [cmdkQuery, handleQuickStart, handleQuickStop]);

  const currentNav = NAV_ITEMS.find((n) => n.key === view) || NAV_ITEMS[0];

  const cycleTheme = () => {
    setTheme((prev) => (prev === 'auto' ? 'dark' : prev === 'dark' ? 'light' : 'auto'));
  };

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[var(--surface-bg)] text-[var(--text-main)]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex flex-col border-r border-slate-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-900/95 backdrop-blur-md transition-all duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-60'
        }`}
      >
        <div className="flex items-center gap-3 px-4 py-4 border-b border-slate-100 dark:border-slate-800">
          <BrandLogo className="h-9 w-9 shrink-0 drop-shadow-xs" />
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {!config?.ui?.title || config.ui.title === 'Local System MCP 控制台'
                  ? 'GeminiDesk MCP'
                  : config.ui.title}
              </div>
              <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {envInfo ? `${envInfo.hostname} · ${envInfo.user.username}` : '本地连接中'}
              </div>
            </div>
          )}
        </div>

        <nav className="flex-1 space-y-1 p-2.5 overflow-y-auto" aria-label="主导航">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.key === view;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setView(item.key)}
                title={item.label}
                aria-current={active ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-100 dark:border-slate-800 p-3 space-y-2">
          {!sidebarCollapsed && (
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1">
              <span>模式</span>
              <Badge tone={config?.accessMode === 'full' ? 'ok' : 'warn'}>
                {config?.accessMode === 'full' ? 'full' : 'restricted'}
              </Badge>
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className={`${btnSecondary} flex-1 px-2 py-1.5`}
              title="设置 Token"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {!sidebarCollapsed && <span>Token</span>}
            </button>
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setCmdkOpen(true)}
                className={`${btnSecondary} px-2.5 py-1.5`}
                title="命令面板 (Cmd+K)"
              >
                <Command className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Compact Single-Row Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 px-4 backdrop-blur-md">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 768) setMobileNavOpen((o) => !o);
                else setSidebarCollapsed((c) => !c);
              }}
              aria-label="切换导航栏"
              className={btnGhost}
            >
              <Menu className="h-4 w-4" />
            </button>
            <nav aria-label="页面面包屑" className="flex items-center gap-1.5 min-w-0 text-xs">
              <button
                type="button"
                onClick={() => setView('overview')}
                className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer shrink-0"
              >
                <Home className="h-3.5 w-3.5 text-indigo-500" />
                <span className="hidden sm:inline font-medium">控制台</span>
              </button>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600" />
              <span className="hidden md:inline text-slate-400 dark:text-slate-500 shrink-0">
                {currentNav.group}
              </span>
              <ChevronRight className="hidden md:inline h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600" />
              <h1 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {currentNav.label}
              </h1>
            </nav>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium shrink-0 ${
                online
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
              }`}
              title={online ? '服务在线' : '连接断开'}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-rose-500'}`}
              />
              <span className="hidden sm:inline">{online ? '在线' : '离线'}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleQuickStart()}
              disabled={quickBusy !== null}
              className={btnPrimary}
            >
              {quickBusy === 'start' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Power className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">一键启动</span>
            </button>
            <button
              type="button"
              onClick={() => void handleQuickStop()}
              disabled={quickBusy !== null}
              className={btnDanger}
            >
              {quickBusy === 'stop' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <PowerOff className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">一键关闭</span>
            </button>
            <button
              type="button"
              onClick={cycleTheme}
              title={`切换外观（当前：${theme}）`}
              className={btnSecondary}
            >
              {theme === 'light' ? (
                <Sun className="h-3.5 w-3.5" />
              ) : theme === 'dark' ? (
                <Moon className="h-3.5 w-3.5" />
              ) : (
                <SunMoon className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void bootstrap()}
              title="刷新工作台数据"
              className={btnSecondary}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Mobile Drawer Bar */}
        {mobileNavOpen && (
          <nav className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 md:hidden">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setView(item.key);
                    setMobileNavOpen(false);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                    item.key === view
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        )}

        {/* Active View Area */}
        <main className="flex-1 overflow-auto p-4 sm:p-5">
          {view === 'overview' && (
            <OverviewView
              config={config}
              envInfo={envInfo}
              toolCount={tools.length}
              liveLogs={liveLogs}
              onJumpView={setView}
              onConfigUpdated={setConfig}
              onQuickStart={handleQuickStart}
              onQuickStop={handleQuickStop}
              quickBusy={quickBusy}
              lastQuickSteps={lastQuickSteps}
              notify={notify}
            />
          )}
          {view === 'files' && <FilesView config={config} notify={notify} />}
          {view === 'terminal' && <TerminalView config={config} notify={notify} />}
          {view === 'antigravity' && (
            <AntigravityView
              config={config}
              onConfigUpdated={setConfig}
              onJumpView={setView}
              notify={notify}
            />
          )}
          {view === 'ops' && (
            <OpsView config={config} onConfigUpdated={setConfig} notify={notify} />
          )}
          {view === 'logs' && (
            <LogsView
              config={config}
              liveLogs={liveLogs}
              liveConnected={liveConnected}
              livePaused={livePaused}
              onToggleLivePause={() => setLivePaused((p) => !p)}
              onClearLiveLogs={handleClearLiveLogs}
              notify={notify}
            />
          )}
          {view === 'config' && (
            <ConfigView config={config} onConfigUpdated={setConfig} notify={notify} />
          )}
          {view === 'settings' && (
            <SettingsView
              config={config}
              tools={tools}
              onConfigUpdated={setConfig}
              onQuickStart={handleQuickStart}
              onQuickStop={handleQuickStop}
              quickBusy={quickBusy}
              notify={notify}
            />
          )}
        </main>
      </div>

      {/* Bearer Auth Dialog */}
      <ModalDialog
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        title="Bearer Token 鉴权"
        widthClass="w-[min(90vw,440px)]"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setStoredToken(authInput.trim());
            setAuthOpen(false);
            void bootstrap();
          }}
          className="space-y-3"
        >
          <p className="text-xs text-slate-500 dark:text-slate-400">
            服务端当前启用了 HTTP Token 鉴权，请输入与 mcp-config.json 一致的密钥：
          </p>
          <input
            type="password"
            autoFocus
            value={authInput}
            onChange={(e) => setAuthInput(e.target.value)}
            placeholder="输入 Bearer Token"
            className={`${inputCls} font-mono`}
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAuthOpen(false)} className={btnSecondary}>
              取消
            </button>
            <button type="submit" className={btnPrimary}>
              保存并重连
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Command Palette Cmd+K */}
      <ModalDialog
        open={cmdkOpen}
        onClose={() => setCmdkOpen(false)}
        title="快捷命令面板"
        widthClass="w-[min(92vw,520px)]"
      >
        <div className="space-y-3">
          <input
            type="search"
            autoFocus
            value={cmdkQuery}
            onChange={(e) => setCmdkQuery(e.target.value)}
            placeholder="搜索视图或一键操作..."
            className={inputCls}
          />
          <div className="max-h-72 overflow-auto divide-y divide-slate-100 dark:divide-slate-800">
            {cmdkResults.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  item.action();
                  setCmdkOpen(false);
                  setCmdkQuery('');
                }}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <span className="font-medium text-slate-800 dark:text-slate-200">{item.label}</span>
                <Badge>{item.hint}</Badge>
              </button>
            ))}
          </div>
        </div>
      </ModalDialog>

      <ToastHost
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}

export default App;
