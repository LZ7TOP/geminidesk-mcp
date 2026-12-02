import React from 'react';
import { FolderOpen, Send, Shield, Square, Zap } from 'lucide-react';
import type {
  ConversationItem,
  ExecMode,
  ModelFamilyGroup,
  OfficialModelInfo,
  OfficialQuotaBucketWithGroup,
  OfficialSnapshot,
} from '../types';
import { ContextVial } from './ContextVial';
import { ModelEffortPopover } from './ModelEffortPopover';

export interface ComposerFooterProps {
  prompt: string;
  onPromptChange: (value: string) => void;
  workspace: string;
  execMode: ExecMode;
  onCycleExecMode: () => void;
  autoApprove: boolean;
  onToggleAutoApprove: () => void;
  sandbox: boolean;
  onToggleSandbox: () => void;
  streaming: boolean;
  disabled: boolean;
  official: OfficialSnapshot | null;
  officialBuckets: OfficialQuotaBucketWithGroup[];
  modelFamilies: ModelFamilyGroup[];
  activeModelObj: OfficialModelInfo | null;
  activeFamilyGroup: ModelFamilyGroup | null;
  switchingModel: boolean;
  modelPickerOpen: boolean;
  onToggleModelPicker: () => void;
  onCloseModelPicker: () => void;
  onSelectModel: (modelId: string, clearEffort?: boolean) => void;
  modelPickerRef: React.RefObject<HTMLDivElement | null>;
  activeContextInfo: { used: number; cw: number; pct: number };
  vialPopoverOpen: boolean;
  onToggleVialPopover: () => void;
  onCloseVialPopover: () => void;
  vialRef: React.RefObject<HTMLDivElement | null>;
  linkedConv: ConversationItem | null;
  onCompressConversation: (convId: string) => void;
  onOpenFolderPicker: () => void;
  onSend: () => void;
  onStop: () => void;
}

export function ComposerFooter({
  prompt,
  onPromptChange,
  workspace,
  execMode,
  onCycleExecMode,
  autoApprove,
  onToggleAutoApprove,
  sandbox,
  onToggleSandbox,
  streaming,
  disabled,
  official,
  officialBuckets,
  modelFamilies,
  activeModelObj,
  activeFamilyGroup,
  switchingModel,
  modelPickerOpen,
  onToggleModelPicker,
  onCloseModelPicker,
  onSelectModel,
  modelPickerRef,
  activeContextInfo,
  vialPopoverOpen,
  onToggleVialPopover,
  onCloseVialPopover,
  vialRef,
  linkedConv,
  onCompressConversation,
  onOpenFolderPicker,
  onSend,
  onStop,
}: ComposerFooterProps) {
  return (
    <div className="px-4 pb-3.5 pt-1 sm:px-6">
      <div className="prism-composer-card mx-auto max-w-[820px] rounded-2xl transition">
        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => onPromptChange(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              onSend();
            }
          }}
          placeholder="输入指令… 支持 Markdown 文档与 Mermaid 流程图（⌘/Ctrl + Enter 发送）"
          className="w-full resize-none bg-transparent px-4 pt-3 text-[13.5px] leading-relaxed outline-none"
          style={{ color: 'var(--prism-text)' }}
        />

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2"
          style={{ borderColor: 'var(--prism-border)' }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <ModelEffortPopover
              open={modelPickerOpen}
              switchingModel={switchingModel}
              source={official?.models?.source}
              modelFamilies={modelFamilies}
              activeModelObj={activeModelObj}
              activeFamilyGroup={activeFamilyGroup}
              containerRef={modelPickerRef}
              onToggle={onToggleModelPicker}
              onClose={onCloseModelPicker}
              onSelectModel={onSelectModel}
            />

            <button
              type="button"
              onClick={onCycleExecMode}
              className="inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition hover:opacity-90"
              style={{
                borderColor: 'var(--prism-border)',
                background: 'var(--prism-canvas)',
                color: 'var(--prism-text-muted)',
              }}
              title="点击切换执行模式（Auto / Plan / Edit）"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  background:
                    execMode === 'auto' ? '#10b981' : execMode === 'plan' ? '#669df6' : '#f59e0b',
                }}
              />
              <span>{execMode === 'auto' ? 'Auto' : execMode === 'plan' ? 'Plan' : 'Edit'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenFolderPicker}
              className="inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] transition hover:opacity-90"
              style={{
                borderColor: 'var(--prism-border)',
                background: 'var(--prism-canvas)',
                color: 'var(--prism-text-muted)',
              }}
              title={`当前工作区：${workspace || '未设置'}（点击浏览选择文件夹）`}
            >
              <FolderOpen className="h-3 w-3" style={{ color: 'var(--prism-accent)' }} />
              <span className="max-w-[125px] truncate font-mono">
                {workspace ? workspace.split('/').pop() || workspace : '选择文件夹'}
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleAutoApprove}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border transition"
              style={{
                borderColor: autoApprove ? 'rgba(245,158,11,0.5)' : 'var(--prism-border)',
                background: autoApprove ? 'rgba(245,158,11,0.14)' : 'transparent',
                color: autoApprove ? '#f59e0b' : 'var(--prism-text-dim)',
              }}
              title={autoApprove ? '已开启：自动放行工具权限' : '自动放行工具权限（点击开启）'}
            >
              <Zap className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={onToggleSandbox}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border transition"
              style={{
                borderColor: sandbox ? 'rgba(16,185,129,0.5)' : 'var(--prism-border)',
                background: sandbox ? 'rgba(16,185,129,0.14)' : 'transparent',
                color: sandbox ? '#10b981' : 'var(--prism-text-dim)',
              }}
              title={sandbox ? '已开启：沙盒模式' : '沙盒隔离模式（点击开启）'}
            >
              <Shield className="h-3 w-3" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <ContextVial
              percent={activeContextInfo.pct}
              usedTokens={activeContextInfo.used}
              contextWindow={activeContextInfo.cw}
              open={vialPopoverOpen}
              onToggle={onToggleVialPopover}
              onClose={onCloseVialPopover}
              officialBuckets={officialBuckets}
              linkedConv={linkedConv}
              onCompress={onCompressConversation}
              containerRef={vialRef}
            />

            {streaming ? (
              <button
                type="button"
                onClick={onStop}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white shadow-sm transition active:scale-[0.97] hover:bg-rose-500"
              >
                <Square className="h-3 w-3 fill-current" />
                停止
              </button>
            ) : (
              <button
                type="button"
                onClick={onSend}
                disabled={!prompt.trim() || disabled || (official ? !official.installed : false)}
                title="发送指令 (⌘/Ctrl + Enter)"
                className="inline-flex h-7 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white shadow-sm transition active:scale-[0.97] hover:opacity-90 disabled:opacity-40"
                style={{ background: 'var(--prism-accent)' }}
              >
                <Send className="h-3 w-3" />
                发送
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
