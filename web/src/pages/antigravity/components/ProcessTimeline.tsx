import React, { useEffect, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  Loader2,
  Terminal,
  Wrench,
} from 'lucide-react';
import type { ChatTurn } from '../types';
import { formatNumber, summarizeToolTarget } from '../utils';

/** Obsidian Prism 风格：思考过程 + 工具执行流程轨道 */
export function ProcessTimeline({
  turn,
  liveElapsedSec,
}: {
  turn: ChatTurn;
  liveElapsedSec: number;
}) {
  const isRunning = turn.status === 'running';
  const [timelineOpen, setTimelineOpen] = useState(isRunning);
  const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (isRunning) setTimelineOpen(true);
  }, [isRunning]);

  const toolSteps = turn.steps.filter((s) => s.stepType === 'tool' || s.toolName);
  const thinkingSteps = turn.steps.filter(
    (s) => s.stepType === 'thinking' || (s.thinkingTokens && s.thinkingTokens > 0),
  );
  const totalThinkTokens = Math.max(
    turn.usage.thinkingTokens || 0,
    thinkingSteps.reduce((acc, s) => acc + (s.thinkingTokens || 0), 0),
  );

  const hasProcess =
    isRunning || Boolean(turn.thinking) || toolSteps.length > 0 || totalThinkTokens > 0;
  if (!hasProcess) return null;

  const activeTool = toolSteps.find((s) => s.state === 'ACTIVE');
  const headerLabel = isRunning
    ? activeTool
      ? `正在执行工具 ${activeTool.toolName}…`
      : turn.response
        ? '正在流式生成回复…'
        : `正在深度思考与规划… ${liveElapsedSec.toFixed(1)}s`
    : [
        totalThinkTokens > 0 ? `思考 ${formatNumber(totalThinkTokens)} tok` : null,
        toolSteps.length > 0 ? `${toolSteps.length} 次工具调用` : null,
        turn.ttftMs ? `首字 ${(turn.ttftMs / 1000).toFixed(1)}s` : null,
      ]
        .filter(Boolean)
        .join(' · ') || '执行流程';

  return (
    <div
      className="mb-3 overflow-hidden rounded-xl border"
      style={{
        borderColor: isRunning ? 'var(--prism-accent)' : 'var(--prism-border)',
        background: 'var(--prism-canvas)',
      }}
    >
      <button
        type="button"
        onClick={() => setTimelineOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11.5px] transition hover:opacity-90"
        style={{ color: 'var(--prism-text-muted)' }}
      >
        <span className="flex items-center gap-2 font-medium">
          {isRunning ? (
            <Loader2
              className="h-3.5 w-3.5 animate-spin"
              style={{ color: 'var(--prism-accent)' }}
            />
          ) : (
            <Brain className="h-3.5 w-3.5" style={{ color: 'var(--prism-accent)' }} />
          )}
          <span style={{ color: isRunning ? 'var(--prism-text)' : 'var(--prism-text-muted)' }}>
            {headerLabel}
          </span>
        </span>
        <span className="flex items-center gap-1.5 text-[10.5px]">
          {turn.tokensPerSec > 0 && isRunning && (
            <span
              className="rounded px-1.5 py-0.5 font-mono"
              style={{ background: 'var(--prism-accent-soft)', color: 'var(--prism-accent)' }}
            >
              {turn.tokensPerSec} tok/s
            </span>
          )}
          {timelineOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </span>
      </button>

      {timelineOpen && (
        <div
          className="space-y-2 border-t px-3 py-2.5 text-xs"
          style={{ borderColor: 'var(--prism-border)' }}
        >
          {((isRunning && !turn.response && toolSteps.length === 0) ||
            turn.thinking ||
            totalThinkTokens > 0) && (
            <div className="flex items-start gap-2.5">
              <div
                className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md"
                style={{
                  background: 'var(--prism-accent-soft)',
                  color: 'var(--prism-accent)',
                }}
              >
                <Brain className="h-3 w-3" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium" style={{ color: 'var(--prism-text)' }}>
                    思考与推理规划
                  </span>
                  <span
                    className="font-mono text-[10.5px]"
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    {totalThinkTokens > 0
                      ? `${formatNumber(totalThinkTokens)} tokens`
                      : `${liveElapsedSec.toFixed(1)}s`}
                  </span>
                </div>
                {turn.thinking && (
                  <div
                    className="mt-1.5 max-h-48 overflow-y-auto rounded-lg border px-2.5 py-2 text-[11.5px] leading-relaxed whitespace-pre-wrap"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-surface)',
                      color: 'var(--prism-text-muted)',
                    }}
                  >
                    {turn.thinking}
                  </div>
                )}
              </div>
            </div>
          )}

          {toolSteps.map((step) => {
            const isStepActive = step.state === 'ACTIVE';
            const target = summarizeToolTarget(step);
            const isExpanded = Boolean(expandedSteps[step.stepIndex]);
            const isCmd = step.toolName?.includes('command') || step.toolName?.includes('terminal');
            const isFile =
              step.toolName?.includes('file') ||
              step.toolName?.includes('dir') ||
              step.toolName?.includes('grep');
            const Icon = isCmd ? Terminal : isFile ? FileCode2 : Wrench;

            return (
              <div
                key={`step-${step.stepIndex}`}
                className="overflow-hidden rounded-lg border"
                style={{
                  borderColor: isStepActive ? 'var(--prism-accent)' : 'var(--prism-border)',
                  background: 'var(--prism-surface)',
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    setExpandedSteps((prev) => ({
                      ...prev,
                      [step.stepIndex]: !prev[step.stepIndex],
                    }))
                  }
                  className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] transition hover:opacity-90"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {isStepActive ? (
                      <Loader2
                        className="h-3 w-3 shrink-0 animate-spin"
                        style={{ color: 'var(--prism-accent)' }}
                      />
                    ) : (
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />
                    )}
                    <Icon className="h-3 w-3 shrink-0" style={{ color: 'var(--prism-text-dim)' }} />
                    <span
                      className="shrink-0 font-mono font-semibold"
                      style={{ color: 'var(--prism-text)' }}
                    >
                      {step.toolName || step.stepType}
                    </span>
                    {target && (
                      <span
                        className="truncate font-mono text-[10.5px]"
                        style={{ color: 'var(--prism-text-dim)' }}
                      >
                        {target}
                      </span>
                    )}
                  </div>
                  <div
                    className="flex shrink-0 items-center gap-1.5 font-mono text-[10px]"
                    style={{ color: 'var(--prism-text-dim)' }}
                  >
                    {typeof step.durationSeconds === 'number' && (
                      <span>{step.durationSeconds.toFixed(2)}s</span>
                    )}
                    {(step.toolParameters || step.toolOutput) &&
                      (isExpanded ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      ))}
                  </div>
                </button>

                {isExpanded && (step.toolParameters || step.toolOutput) && (
                  <div
                    className="space-y-2 border-t p-2.5 font-mono text-[11px]"
                    style={{
                      borderColor: 'var(--prism-border)',
                      background: 'var(--prism-code-bg)',
                      color: '#cbd5e1',
                    }}
                  >
                    {step.toolParameters && (
                      <div>
                        <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-400">
                          参数
                        </div>
                        <pre className="m-0 max-h-36 overflow-auto whitespace-pre-wrap text-[11px] text-indigo-200">
                          {JSON.stringify(step.toolParameters, null, 2)}
                        </pre>
                      </div>
                    )}
                    {step.toolOutput && (
                      <div>
                        <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-400">
                          执行输出
                        </div>
                        <pre className="m-0 max-h-52 overflow-auto whitespace-pre-wrap text-[11px] text-slate-200">
                          {step.toolOutput}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
