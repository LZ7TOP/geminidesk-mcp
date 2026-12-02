import React from 'react';
import {
  Activity,
  ChevronRight,
  FolderOpen,
  GitBranch,
  Globe,
  Loader2,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { ChatTurn, OfficialModelInfo, OfficialQuotaGroup } from '../types';
import {
  formatContextWindowShort,
  formatGroupShortName,
  formatNumber,
  getBucketTone,
} from '../utils';
import { AssistantTurnCard } from './AssistantTurnCard';
import { AntigravityLogo, ProviderBrandIcon } from './ProviderBrandIcon';

const QUICK_STARTERS: Array<{
  label: string;
  desc: string;
  prompt: string;
  icon: 'arch' | 'git' | 'browser' | 'debug';
}> = [
  {
    label: '梳理项目结构',
    desc: '快速扫描目录与入口模块',
    prompt: '请先扫描当前工作区的目录结构、技术栈与核心入口文件，并给出架构概览。',
    icon: 'arch',
  },
  {
    label: '检查 Git 改动与待办',
    desc: '分析未提交代码与潜在风险',
    prompt: '查看当前 Git 状态和最近提交记录，帮我审查未提交改动是否有潜在缺陷或遗漏。',
    icon: 'git',
  },
  {
    label: '浏览器巡检本地项目',
    desc: '打开网页截图并检查报错',
    prompt: '帮我用浏览器检查本地运行中的 Web 项目，查看页面截图、Console 报错与失败请求。',
    icon: 'browser',
  },
  {
    label: '定位构建或运行报错',
    desc: '运行 typecheck / build 并修复',
    prompt: '帮我运行当前项目的类型检查与构建命令，如果存在错误请定位原因并给出修复方案。',
    icon: 'debug',
  },
];

export interface MessageStreamProps {
  loadingHistory: boolean;
  turns: ChatTurn[];
  activeModelLabel: string;
  activeModelObj: OfficialModelInfo | null;
  activeQuotaGroup: OfficialQuotaGroup | null;
  todayTasks?: number;
  todayTokens?: number;
  workspace: string;
  isPrismDark: boolean;
  liveElapsedSec: number;
  copiedTurnId: string | null;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  onOpenFolderPicker: () => void;
  onOpenModelPicker: () => void;
  onPickStarterPrompt: (prompt: string) => void;
  onCopyTurn: (turn: ChatTurn) => void;
  onRetryTurn: (prompt: string) => void;
}

export function MessageStream({
  loadingHistory,
  turns,
  activeModelLabel,
  activeModelObj,
  activeQuotaGroup,
  todayTasks = 0,
  todayTokens = 0,
  workspace,
  isPrismDark,
  liveElapsedSec,
  copiedTurnId,
  messagesEndRef,
  onOpenFolderPicker,
  onOpenModelPicker,
  onPickStarterPrompt,
  onCopyTurn,
  onRetryTurn,
}: MessageStreamProps) {
  const b5h = activeQuotaGroup?.buckets.find((b) => b.window === '5h' || b.id.includes('5h'));
  const bWeekly = activeQuotaGroup?.buckets.find(
    (b) => b.window === 'weekly' || b.id.includes('weekly'),
  );

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-6">
      {loadingHistory ? (
        <div
          className="flex h-full items-center justify-center gap-2 text-xs"
          style={{ color: 'var(--prism-text-muted)' }}
        >
          <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--prism-accent)' }} />
          正在读取历史会话消息…
        </div>
      ) : turns.length === 0 ? (
        <div className="mx-auto flex h-full max-w-[720px] flex-col items-center justify-center py-4 text-center">
          <div className="relative mb-3.5">
            <div
              className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border p-2 shadow-sm"
              style={{
                borderColor: 'var(--prism-border-strong)',
                background: 'var(--prism-surface)',
              }}
            >
              {activeModelObj ? (
                <ProviderBrandIcon
                  provider={activeModelObj.provider}
                  modelId={activeModelObj.id}
                  className="h-9 w-9"
                />
              ) : (
                <AntigravityLogo className="h-9 w-9" />
              )}
            </div>
            <span
              className="absolute -right-1.5 -bottom-1.5 flex h-6 w-6 items-center justify-center overflow-hidden rounded-lg border shadow-sm"
              style={{
                borderColor: 'var(--prism-border-strong)',
                background: 'var(--prism-surface-2)',
              }}
              title="Antigravity Studio"
            >
              <AntigravityLogo className="h-4 w-4" />
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="text-base font-semibold tracking-tight">{activeModelLabel}</span>
            {activeModelObj?.contextWindow ? (
              <span
                className="rounded-md border px-1.5 py-0.5 font-mono text-[10.5px]"
                style={{
                  borderColor: 'var(--prism-border-strong)',
                  background: 'var(--prism-surface)',
                  color: 'var(--prism-text-muted)',
                }}
              >
                {formatContextWindowShort(activeModelObj.contextWindow)} 上下文
              </span>
            ) : null}
            <button
              type="button"
              onClick={onOpenModelPicker}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition hover:opacity-85"
              style={{
                background: 'var(--prism-accent-soft)',
                color: 'var(--prism-accent)',
              }}
            >
              切换模型
              <ChevronRight className="h-3 w-3" />
            </button>
          </div>

          <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--prism-text-dim)' }}>
            选择左侧历史会话回放并续聊，或指定本地工作区目录后直接下达编码与诊断任务
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onOpenFolderPicker}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11px] transition hover:opacity-90"
              style={{
                borderColor: 'var(--prism-border-strong)',
                background: 'var(--prism-surface)',
                color: 'var(--prism-text-muted)',
              }}
            >
              <FolderOpen className="h-3.5 w-3.5" style={{ color: 'var(--prism-accent)' }} />
              <span className="max-w-[280px] truncate">{workspace || '选择工作区文件夹…'}</span>
            </button>

            {b5h && (
              <div
                className="inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 font-mono text-[11px]"
                style={{
                  borderColor: 'var(--prism-border)',
                  background: 'var(--prism-surface)',
                  color: 'var(--prism-text-muted)',
                }}
              >
                <span>{formatGroupShortName(activeQuotaGroup?.name || '')} 额度</span>
                <span
                  className="font-semibold"
                  style={{ color: getBucketTone(b5h.remainingPercent) }}
                >
                  5h {b5h.remainingPercent.toFixed(0)}%
                </span>
                {bWeekly && (
                  <span
                    className="font-semibold"
                    style={{ color: getBucketTone(bWeekly.remainingPercent) }}
                  >
                    周 {bWeekly.remainingPercent.toFixed(0)}%
                  </span>
                )}
              </div>
            )}

            {(todayTasks > 0 || todayTokens > 0) && (
              <div
                className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11px]"
                style={{
                  borderColor: 'var(--prism-border)',
                  background: 'var(--prism-surface)',
                  color: 'var(--prism-text-dim)',
                }}
              >
                <Activity className="h-3 w-3" style={{ color: 'var(--prism-accent)' }} />
                <span>
                  今日 {todayTasks} 任务 · {formatNumber(todayTokens)} tok
                </span>
              </div>
            )}
          </div>

          <div className="mt-5 grid w-full grid-cols-1 gap-2 text-left sm:grid-cols-2">
            {QUICK_STARTERS.map((item) => {
              const Icon =
                item.icon === 'git'
                  ? GitBranch
                  : item.icon === 'browser'
                    ? Globe
                    : item.icon === 'debug'
                      ? Wrench
                      : Sparkles;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onPickStarterPrompt(item.prompt)}
                  className="group flex items-start gap-2.5 rounded-xl border px-3 py-2.5 transition hover:opacity-95"
                  style={{
                    borderColor: 'var(--prism-border)',
                    background: 'var(--prism-surface)',
                  }}
                >
                  <span
                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                    style={{
                      background: 'var(--prism-accent-soft)',
                      color: 'var(--prism-accent)',
                    }}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1 text-xs font-semibold">
                      <span>{item.label}</span>
                      <ChevronRight
                        className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-75"
                        style={{ color: 'var(--prism-text-dim)' }}
                      />
                    </div>
                    <div
                      className="mt-0.5 truncate text-[11px]"
                      style={{ color: 'var(--prism-text-dim)' }}
                    >
                      {item.desc}
                    </div>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-[880px] min-w-0 space-y-5">
          {turns.map((turn) => (
            <AssistantTurnCard
              key={turn.id}
              turn={turn}
              isPrismDark={isPrismDark}
              liveElapsedSec={liveElapsedSec}
              copiedTurnId={copiedTurnId}
              onCopy={onCopyTurn}
              onRetry={onRetryTurn}
            />
          ))}
          <div ref={messagesEndRef} />
        </div>
      )}
    </div>
  );
}
