import React from 'react';
import { Card } from '../../components/ui';
import styles from './TerminalPage.module.css';
import { POSIX_QUICK_COMMANDS, WIN_QUICK_COMMANDS, type TerminalPageProps } from './types';
import { useTerminalTabs } from './hooks/useTerminalTabs';
import { TerminalTabBar } from './components/TerminalTabBar';
import { TerminalToolbar } from './components/TerminalToolbar';
import { CommandHistoryDrawer } from './components/CommandHistoryDrawer';

export function TerminalPage({ config, notify }: TerminalPageProps) {
  const term = useTerminalTabs(config, notify);
  const isWinHost = /^[A-Za-z]:/.test(term.defaultCwd) || term.defaultCwd.includes('\\');
  const quickCommands = isWinHost ? WIN_QUICK_COMMANDS : POSIX_QUICK_COMMANDS;

  return (
    <div className={styles.container}>
      <Card className="p-4 space-y-3">
        <TerminalTabBar
          tabs={term.tabs}
          activeTab={term.activeTab}
          isRunning={term.isRunning}
          onSelectTab={term.setActiveId}
          onCloseTab={term.handleCloseTab}
          onCreateTab={term.handleCreateTab}
        />
        <TerminalToolbar
          command={term.command}
          onCommandChange={term.setCommand}
          cwdInput={term.cwdInput}
          onCwdChange={term.setCwdInput}
          timeoutMs={term.timeoutMs}
          onTimeoutChange={term.setTimeoutMs}
          shellInput={term.shellInput}
          onShellChange={term.setShellInput}
          isWinHost={isWinHost}
          isRunning={term.isRunning}
          onExecute={(e) => void term.handleExecute(e)}
          onStop={() => void term.handleStop()}
          onClear={term.handleClear}
        />
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-9 overflow-hidden bg-[#080c14] border-slate-800">
          <div ref={term.hostRef} className={`xterm-container ${styles.terminalHeight} w-full`} />
        </Card>
        <CommandHistoryDrawer
          quickCommands={quickCommands}
          history={term.activeTab.history}
          onPickCommand={term.setCommand}
        />
      </div>
    </div>
  );
}

export { TerminalPage as TerminalView };
