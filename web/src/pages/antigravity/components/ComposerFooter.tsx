import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, FolderOpen, Send, Shield, Square, Zap } from 'lucide-react';
import type {
  ConversationItem,
  ExecMode,
  ModelFamilyGroup,
  OfficialModelInfo,
  OfficialQuotaGroup,
  OfficialSnapshot,
} from '../types';
import { ContextVial } from './ContextVial';
import { ModelEffortPopover } from './ModelEffortPopover';

const EXEC_MODES: Array<{ key: ExecMode; label: string; desc: string; dot: string }> = [
  { key: 'auto', label: 'Auto 自动执行', desc: '按需读写文件并执行命令', dot: '#10b981' },
  { key: 'plan', label: 'Plan 规划模式', desc: '先分析方案，不直接改代码', dot: '#669df6' },
  { key: 'accept-edits', label: 'Edit 直接编辑', desc: '自动接受文件修改加速开发', dot: '#f59e0b' },
];

export interface ComposerFooterProps {
  prompt: string;
  onPromptChange: (value: string) => void;
  workspace: string;
  execMode: ExecMode;
  onSelectExecMode: (mode: ExecMode) => void;
  autoApprove: boolean;
  onToggleAutoApprove: () => void;
  sandbox: boolean;
  onToggleSandbox: () => void;
  streaming: boolean;
  disabled: boolean;
  official: OfficialSnapshot | null;
  officialGroups: OfficialQuotaGroup[];
  modelFamilies: ModelFamilyGroup[];
  activeModelObj: OfficialModelInfo | null;
  activeFamilyGroup: ModelFamilyGroup | null;
  switchingModel: boolean;
  refreshingModels?: boolean;
  modelPickerOpen: boolean;
  onToggleModelPicker: () => void;
  onCloseModelPicker: () => void;
  onSelectModel: (modelId: string, clearEffort?: boolean) => void;
  onRefreshModels?: () => void;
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
  onSelectExecMode,
  autoApprove,
  onToggleAutoApprove,
  sandbox,
  onToggleSandbox,
  streaming,
  disabled,
  official,
  officialGroups,
  modelFamilies,
  activeModelObj,
  activeFamilyGroup,
  switchingModel,
  refreshingModels,
  modelPickerOpen,
  onToggleModelPicker,
  onCloseModelPicker,
  onSelectModel,
  onRefreshModels,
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
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!modeMenuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (modeRef.current && !modeRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [modeMenuOpen]);

  const activeModeInfo = EXEC_MODES.find((m) => m.key === execMode) ?? EXEC_MODES[0];

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(180, Math.max(66, el.scrollHeight))}px`;
  }, [prompt]);

  return (
    <div className="px-4 pb-3.5 pt-1 sm:px-6">
      <div className="prism-composer-card mx-auto max-w-[880px] rounded-2xl transition">
        <textarea
          ref={textareaRef}
          rows={2}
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
              refreshingModels={refreshingModels}
              source={official?.models?.source}
              modelFamilies={modelFamilies}
              officialGroups={officialGroups}
              activeModelObj={activeModelObj}
              activeFamilyGroup={activeFamilyGroup}
              containerRef={modelPickerRef}
              onToggle={onToggleModelPicker}
              onClose={onCloseModelPicker}
              onSelectModel={onSelectModel}
              onRefreshModels={onRefreshModels}
            />

            <div ref={modeRef} className="relative">
              <button
                type="button"
                onClick={() => setModeMenuOpen((o) => !o)}
                data-prism-tip={`执行模式：${activeModeInfo.label}（点击展开选择）`}
                className="prism-tip-trigger inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition active:scale-[0.97] hover:opacity-90"
                style={{
                  borderColor: modeMenuOpen ? 'var(--prism-accent)' : 'var(--prism-border)',
                  background: modeMenuOpen ? 'var(--prism-accent-soft)' : 'var(--prism-canvas)',
                  color: 'var(--prism-text-muted)',
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: activeModeInfo.dot }}
                />
                <span>{execMode === 'auto' ? 'Auto' : execMode === 'plan' ? 'Plan' : 'Edit'}</span>
                <ChevronDown
                  className={`h-2.5 w-2.5 opacity-60 transition-transform duration-150 ${modeMenuOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {modeMenuOpen && (
                <div className="prism-popover-up prism-popover-surface absolute bottom-9 left-0 z-50 w-56 rounded-xl p-1.5">
                  <div
                    className="px-2 py-1 text-[10px] font-semibold tracking-wide"
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    选择执行模式
                  </div>
                  {EXEC_MODES.map((m) => {
                    const selected = m.key === execMode;
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => {
                          onSelectExecMode(m.key);
                          setModeMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition hover:opacity-90"
                        style={{
                          background: selected ? 'var(--prism-accent-soft)' : 'transparent',
                        }}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11.5px] font-medium">
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ background: m.dot }}
                            />
                            <span
                              style={{
                                color: selected ? 'var(--prism-accent)' : 'var(--prism-text)',
                              }}
                            >
                              {m.label}
                            </span>
                          </div>
                          <div
                            className="mt-0.5 pl-3 text-[10px]"
                            style={{ color: 'var(--prism-text-dim)' }}
                          >
                            {m.desc}
                          </div>
                        </div>
                        {selected && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: 'var(--prism-accent)' }}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenFolderPicker}
              data-prism-tip={`工作区目录：${workspace || '点击选择文件夹'}`}
              className="prism-tip-trigger inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] transition active:scale-[0.97] hover:opacity-90"
              style={{
                borderColor: 'var(--prism-border)',
                background: 'var(--prism-canvas)',
                color: 'var(--prism-text-muted)',
              }}
            >
              <FolderOpen className="h-3 w-3" style={{ color: 'var(--prism-accent)' }} />
              <span className="max-w-[125px] truncate font-mono">
                {workspace
                  ? workspace.split(/[\\/]/).filter(Boolean).pop() || workspace
                  : '选择文件夹'}
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleAutoApprove}
              data-prism-tip={
                autoApprove ? '自动放行工具权限（已开启）' : '自动放行工具权限（点击开启）'
              }
              className="prism-tip-trigger inline-flex h-7 w-7 items-center justify-center rounded-lg border transition active:scale-[0.95]"
              style={{
                borderColor: autoApprove ? 'rgba(245,158,11,0.5)' : 'var(--prism-border)',
                background: autoApprove ? 'rgba(245,158,11,0.14)' : 'transparent',
                color: autoApprove ? '#f59e0b' : 'var(--prism-text-dim)',
              }}
            >
              <Zap className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={onToggleSandbox}
              data-prism-tip={sandbox ? '沙盒隔离模式（已开启）' : '沙盒隔离模式（点击开启）'}
              className="prism-tip-trigger inline-flex h-7 w-7 items-center justify-center rounded-lg border transition active:scale-[0.95]"
              style={{
                borderColor: sandbox ? 'rgba(16,185,129,0.5)' : 'var(--prism-border)',
                background: sandbox ? 'rgba(16,185,129,0.14)' : 'transparent',
                color: sandbox ? '#10b981' : 'var(--prism-text-dim)',
              }}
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
              officialGroups={officialGroups}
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
