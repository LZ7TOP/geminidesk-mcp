import React, { useCallback, useEffect, useState } from 'react';
import type { ViewKey } from './types';
import { ToastHost, type ToastItem } from './components/ui';
import { useTheme } from './hooks/useTheme';
import { useAppBootstrap } from './hooks/useAppBootstrap';
import { useLiveLogsSse } from './hooks/useLiveLogsSse';
import {
  AppHeader,
  AppSidebar,
  AuthModal,
  CommandPaletteModal,
  ConsoleLockScreen,
  MobileNavDrawer,
  NAV_ITEMS,
} from './layouts';
import { OverviewPage } from './pages/overview';
import { FilesPage } from './pages/files';
import { TerminalPage } from './pages/terminal';
import { AntigravityPage } from './pages/antigravity';
import { OpsPage } from './pages/ops';
import { ExtensionsPage } from './pages/extensions';
import { LogsPage } from './pages/logs';
import { ConfigPage } from './pages/config';
import { SecurityPage } from './pages/security';
import { SettingsPage } from './pages/settings';

export function App() {
  const [view, setView] = useState<ViewKey>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const { theme, cycleTheme } = useTheme();

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3500);
  }, []);

  const app = useAppBootstrap(notify);
  const live = useLiveLogsSse(app.sseEpoch, notify);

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

  const currentNav = NAV_ITEMS.find((n) => n.key === view) || NAV_ITEMS[0];

  if (app.checkingConsoleAuth) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-[var(--surface-bg)] text-xs text-slate-400">
        正在检查控制台安全门禁状态…
      </div>
    );
  }

  if (app.consoleStatus?.locked) {
    return (
      <>
        <ConsoleLockScreen
          status={app.consoleStatus}
          onUnlocked={() => {
            void app.bootstrap();
          }}
        />
        <ToastHost
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[var(--surface-bg)] text-[var(--text-main)]">
      <AppSidebar
        view={view}
        collapsed={sidebarCollapsed}
        config={app.config}
        envInfo={app.envInfo}
        onSelectView={setView}
        onOpenAuth={() => app.setAuthOpen(true)}
        onOpenCmdk={() => setCmdkOpen(true)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <AppHeader
          currentNav={currentNav}
          online={app.online}
          quickBusy={app.quickBusy}
          theme={theme}
          onToggleNav={() => {
            if (window.innerWidth < 768) setMobileNavOpen((o) => !o);
            else setSidebarCollapsed((c) => !c);
          }}
          onGoHome={() => setView('overview')}
          onQuickStart={() => void app.handleQuickStart()}
          onQuickStop={() => void app.handleQuickStop()}
          onCycleTheme={cycleTheme}
          onRefresh={() => void app.bootstrap()}
          consoleGateEnabled={Boolean(app.consoleStatus?.enabled)}
          onLockConsole={() => void app.lockConsole()}
        />

        <MobileNavDrawer
          open={mobileNavOpen}
          view={view}
          onSelectView={setView}
          onClose={() => setMobileNavOpen(false)}
        />

        <main
          className={
            view === 'antigravity'
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden p-2.5 sm:p-3.5'
              : view === 'files'
                ? 'flex min-h-0 flex-1 flex-col overflow-auto lg:overflow-hidden p-4 sm:p-6'
                : 'flex-1 overflow-auto p-5 sm:p-7'
          }
        >
          <div
            className={
              view === 'antigravity'
                ? 'flex min-h-0 flex-1 flex-col'
                : view === 'files'
                  ? 'ui-page-shell min-h-0 flex-1 lg:overflow-hidden'
                  : 'ui-page-shell'
            }
          >
            {view === 'overview' && (
              <OverviewPage
                config={app.config}
                envInfo={app.envInfo}
                toolCount={app.tools.length}
                liveLogs={live.liveLogs}
                onJumpView={setView}
                onConfigUpdated={app.setConfig}
                onQuickStart={app.handleQuickStart}
                onQuickStop={app.handleQuickStop}
                quickBusy={app.quickBusy}
                lastQuickSteps={app.lastQuickSteps}
                notify={notify}
              />
            )}
            {view === 'files' && <FilesPage config={app.config} notify={notify} />}
            {view === 'terminal' && <TerminalPage config={app.config} notify={notify} />}
            {view === 'antigravity' && (
              <AntigravityPage
                config={app.config}
                onConfigUpdated={app.setConfig}
                onJumpView={setView}
                notify={notify}
              />
            )}
            {view === 'ops' && (
              <OpsPage config={app.config} onConfigUpdated={app.setConfig} notify={notify} />
            )}
            {view === 'extensions' && (
              <ExtensionsPage
                config={app.config}
                onConfigUpdated={app.setConfig}
                onToolsChanged={() => void app.bootstrap()}
                notify={notify}
              />
            )}
            {view === 'logs' && (
              <LogsPage
                config={app.config}
                onConfigUpdated={app.setConfig}
                liveLogs={live.liveLogs}
                liveConnected={live.liveConnected}
                livePaused={live.livePaused}
                onToggleLivePause={live.toggleLivePause}
                onClearLiveLogs={live.clearLiveLogs}
                notify={notify}
              />
            )}
            {view === 'config' && (
              <ConfigPage config={app.config} onConfigUpdated={app.setConfig} notify={notify} />
            )}
            {view === 'security' && (
              <SecurityPage config={app.config} onConfigUpdated={app.setConfig} notify={notify} />
            )}
            {view === 'settings' && (
              <SettingsPage
                config={app.config}
                tools={app.tools}
                onConfigUpdated={app.setConfig}
                onQuickStart={app.handleQuickStart}
                onQuickStop={app.handleQuickStop}
                quickBusy={app.quickBusy}
                notify={notify}
              />
            )}
          </div>
        </main>
      </div>

      <AuthModal
        open={app.authOpen}
        value={app.authInput}
        hasAuthToken={Boolean(app.config?.http?.hasAuthToken)}
        generatingToken={app.generatingToken}
        onChange={app.setAuthInput}
        onClose={() => app.setAuthOpen(false)}
        onSubmit={app.submitAuth}
        onGenerateToken={() => void app.generateAndApplyToken()}
      />

      <CommandPaletteModal
        open={cmdkOpen}
        onClose={() => setCmdkOpen(false)}
        onSelectView={setView}
        onQuickStart={() => void app.handleQuickStart()}
        onQuickStop={() => void app.handleQuickStop()}
      />

      <ToastHost
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}

export default App;
