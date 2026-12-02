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
  MobileNavDrawer,
  NAV_ITEMS,
} from './layouts';
import { OverviewView } from './views/OverviewView';
import { FilesView } from './views/FilesView';
import { TerminalView } from './views/TerminalView';
import { AntigravityPage } from './pages/antigravity';
import { OpsView } from './views/OpsView';
import { LogsView } from './views/LogsView';
import { ConfigPage } from './pages/config';
import { SettingsView } from './views/SettingsView';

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
        />

        <MobileNavDrawer
          open={mobileNavOpen}
          view={view}
          onSelectView={setView}
          onClose={() => setMobileNavOpen(false)}
        />

        <main className="flex-1 overflow-auto p-4 sm:p-5">
          {view === 'overview' && (
            <OverviewView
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
          {view === 'files' && <FilesView config={app.config} notify={notify} />}
          {view === 'terminal' && <TerminalView config={app.config} notify={notify} />}
          {view === 'antigravity' && (
            <AntigravityPage
              config={app.config}
              onConfigUpdated={app.setConfig}
              onJumpView={setView}
              notify={notify}
            />
          )}
          {view === 'ops' && (
            <OpsView config={app.config} onConfigUpdated={app.setConfig} notify={notify} />
          )}
          {view === 'logs' && (
            <LogsView
              config={app.config}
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
          {view === 'settings' && (
            <SettingsView
              config={app.config}
              tools={app.tools}
              onConfigUpdated={app.setConfig}
              onQuickStart={app.handleQuickStart}
              onQuickStop={app.handleQuickStop}
              quickBusy={app.quickBusy}
              notify={notify}
            />
          )}
        </main>
      </div>

      <AuthModal
        open={app.authOpen}
        value={app.authInput}
        onChange={app.setAuthInput}
        onClose={() => app.setAuthOpen(false)}
        onSubmit={app.submitAuth}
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
