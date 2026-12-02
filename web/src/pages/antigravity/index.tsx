import React from 'react';
import { AlertCircle, ArrowUpRight } from 'lucide-react';
import { FolderPickerModal } from '../../components/common/FolderPickerModal';
import './AntigravityPage.css';
import styles from './AntigravityPage.module.css';
import type { AntigravityPageProps } from './types';
import { useAntigravityPage } from './hooks/useAntigravityPage';
import { StudioHeader } from './components/StudioHeader';
import { ConversationSidebar } from './components/ConversationSidebar';
import { LinkedStrip } from './components/LinkedStrip';
import { MessageStream } from './components/MessageStream';
import { ComposerFooter } from './components/ComposerFooter';
import { CompressResultModal } from './components/CompressResultModal';
import { TaskDetailModal } from './components/TaskDetailModal';

export function AntigravityPage(props: AntigravityPageProps) {
  const { onJumpView, notify } = props;
  const page = useAntigravityPage(props);
  const { ui, quota, session, stream } = page;

  return (
    <div
      className={`prism-studio ${styles.studioShell} relative flex flex-col overflow-hidden rounded-2xl border transition-colors`}
      data-prism-theme={ui.prismTheme}
      style={{
        background: 'var(--prism-canvas)',
        borderColor: 'var(--prism-border-strong)',
        color: 'var(--prism-text)',
        boxShadow: 'var(--prism-shadow)',
      }}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-24"
        style={{ background: 'var(--prism-glow)' }}
      />

      <StudioHeader
        sidebarCollapsed={ui.sidebarCollapsed}
        onToggleSidebar={ui.toggleSidebar}
        official={quota.official}
        officialGroups={quota.officialGroups}
        activeQuotaGroup={quota.activeQuotaGroup}
        activeModelObj={quota.activeModelObj}
        conversationCount={session.conversations.length}
        nowMs={quota.nowMs}
        statsOpen={ui.statsOpen}
        onToggleStats={() => {
          ui.setStatsOpen((o) => !o);
          ui.setThemeMenuOpen(false);
        }}
        onCloseStats={() => ui.setStatsOpen(false)}
        statsRef={ui.statsRef}
        prismTheme={ui.prismTheme}
        themeMenuOpen={ui.themeMenuOpen}
        onToggleThemeMenu={() => ui.setThemeMenuOpen((o) => !o)}
        onSelectPrismTheme={ui.selectPrismTheme}
        themeRef={ui.themeRef}
        refreshingOfficial={quota.refreshingOfficial}
        onSyncAll={() => {
          void session.loadConversations();
          void quota.loadOfficial('force');
        }}
        updatingCli={quota.updatingCli}
        onUpdateCli={() => void quota.handleUpdateCli()}
      />

      {(page.disabled || (quota.official && !quota.official.installed)) && (
        <div className="relative z-10 flex items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-400">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>
              {page.disabled
                ? 'Antigravity 协同模块尚未启用，请前往「软件配置」开启。'
                : '未检测到 agy 命令，请先安装 Antigravity CLI 或在「软件配置」中指定路径。'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onJumpView('config')}
            className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 px-2 py-0.5 text-[11px] font-medium hover:bg-amber-500/15"
          >
            前往配置 <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
      )}

      <div className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
        <ConversationSidebar
          collapsed={ui.sidebarCollapsed}
          onCloseMobile={() => {
            if (!ui.sidebarCollapsed && window.innerWidth < 768) {
              ui.toggleSidebar();
            }
          }}
          leftTab={ui.leftTab}
          onChangeTab={ui.setLeftTab}
          conversations={session.conversations}
          filteredConversations={session.filteredConversations}
          loadingConvs={session.loadingConvs}
          convSearch={session.convSearch}
          onConvSearchChange={session.setConvSearch}
          linkedConvId={session.linkedConv?.id ?? null}
          compressingId={session.compressingId}
          tasks={session.tasks}
          onStartNew={page.handleStartNew}
          onSelectConversation={(c) => void session.handleSelectConversation(c)}
          onCompressConversation={page.handleCompress}
          onRenameConversation={(id, title) => void session.handleRenameConversation(id, title)}
          onOpenHistoryTask={(id) => void session.handleOpenHistoryTask(id)}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          {session.linkedConv && (
            <LinkedStrip
              linkedConv={session.linkedConv}
              compressingId={session.compressingId}
              onCompress={page.handleCompress}
              onRename={(id, title) => void session.handleRenameConversation(id, title)}
              onStartNew={page.handleStartNew}
            />
          )}
          <MessageStream
            loadingHistory={session.loadingHistory}
            turns={page.turns}
            activeModelLabel={
              quota.activeModelObj?.label || quota.official?.activeModel || '已就绪'
            }
            activeModelObj={quota.activeModelObj}
            activeQuotaGroup={quota.activeQuotaGroup}
            todayTasks={quota.official?.telemetry?.today?.tasks}
            todayTokens={quota.official?.telemetry?.today?.totalTokens}
            workspace={page.workspace}
            isPrismDark={ui.isPrismDark}
            liveElapsedSec={stream.liveElapsedSec}
            copiedTurnId={ui.copiedTurnId}
            messagesEndRef={page.messagesEndRef}
            onOpenFolderPicker={() => ui.setFolderPickerOpen(true)}
            onOpenModelPicker={() => ui.setModelPickerOpen(true)}
            onPickStarterPrompt={(p) => page.setPrompt(p)}
            onCopyTurn={(t) => ui.copyTurnResponse(t.id, t.response)}
            onRetryTurn={(p) => void stream.sendPrompt(p)}
          />
          <ComposerFooter
            prompt={page.prompt}
            onPromptChange={page.setPrompt}
            workspace={page.workspace}
            execMode={page.execMode}
            onSelectExecMode={page.setExecMode}
            autoApprove={page.autoApprove}
            onToggleAutoApprove={() => page.setAutoApprove((v) => !v)}
            sandbox={page.sandbox}
            onToggleSandbox={() => page.setSandbox((v) => !v)}
            streaming={stream.streaming}
            disabled={page.disabled}
            official={quota.official}
            officialGroups={quota.officialGroups}
            modelFamilies={quota.modelFamilies}
            activeModelObj={quota.activeModelObj}
            activeFamilyGroup={quota.activeFamilyGroup}
            switchingModel={quota.switchingModel}
            refreshingModels={quota.refreshingOfficial}
            modelPickerOpen={ui.modelPickerOpen}
            onToggleModelPicker={() => {
              ui.setModelPickerOpen((o) => !o);
              ui.setVialPopoverOpen(false);
            }}
            onCloseModelPicker={() => ui.setModelPickerOpen(false)}
            onSelectModel={(id, clear) => {
              void quota.handleSwitchModel(id);
              if (clear) page.setEffort('');
            }}
            onRefreshModels={() => void quota.loadOfficial('force')}
            modelPickerRef={ui.modelPickerRef}
            activeContextInfo={page.activeContextInfo}
            vialPopoverOpen={ui.vialPopoverOpen}
            onToggleVialPopover={() => {
              ui.setVialPopoverOpen((o) => !o);
              ui.setModelPickerOpen(false);
            }}
            onCloseVialPopover={() => ui.setVialPopoverOpen(false)}
            vialRef={ui.vialRef}
            linkedConv={session.linkedConv}
            onCompressConversation={page.handleCompress}
            onOpenFolderPicker={() => ui.setFolderPickerOpen(true)}
            onSend={page.handleSend}
            onStop={() => void stream.handleStopStream()}
          />
        </div>
      </div>

      <FolderPickerModal
        open={ui.folderPickerOpen}
        initialPath={page.workspace}
        recentWorkspaces={page.recentWorkspaces}
        onSelect={(picked) => {
          page.setWorkspace(picked);
          notify(`已切换工作区：${picked}`, 'ok');
        }}
        onClose={() => ui.setFolderPickerOpen(false)}
      />
      <CompressResultModal
        result={session.compressResult}
        isPrismDark={ui.isPrismDark}
        onClose={() => session.setCompressResult(null)}
        onStartWithSummary={page.handleStartWithSummary}
      />
      <TaskDetailModal
        detail={session.selectedTaskDetail}
        isPrismDark={ui.isPrismDark}
        onClose={() => session.setSelectedTaskDetail(null)}
        onLoadInChat={session.handleLoadTaskInChat}
      />
    </div>
  );
}

export { AntigravityPage as AntigravityView };
