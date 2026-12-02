import React from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import type { ModelFamilyGroup, OfficialModelInfo } from '../types';
import { formatNumber } from '../utils';
import { ProviderBrandIcon } from './ProviderBrandIcon';

export interface ModelEffortPopoverProps {
  open: boolean;
  switchingModel: boolean;
  source: 'official' | 'fallback' | undefined;
  modelFamilies: ModelFamilyGroup[];
  activeModelObj: OfficialModelInfo | null;
  activeFamilyGroup: ModelFamilyGroup | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onToggle: () => void;
  onClose: () => void;
  onSelectModel: (modelId: string, clearEffort?: boolean) => void;
}

export function ModelEffortPopover({
  open,
  switchingModel,
  source,
  modelFamilies,
  activeModelObj,
  activeFamilyGroup,
  containerRef,
  onToggle,
  onClose,
  onSelectModel,
}: ModelEffortPopoverProps) {
  const variants = activeFamilyGroup?.variants || [];
  const activeIdx = Math.max(
    0,
    variants.findIndex((v) => v.id === activeModelObj?.id),
  );
  const pct = variants.length > 1 ? (activeIdx / (variants.length - 1)) * 100 : 100;
  const isStandardEffort = variants.some((v) =>
    ['low', 'medium', 'high', 'xhigh', 'max'].includes(v.effort.toLowerCase()),
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={onToggle}
        disabled={switchingModel}
        data-prism-tip="切换官方模型与推理深度"
        className="prism-tip-trigger inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition active:scale-[0.97] hover:opacity-90"
        style={{
          borderColor: open ? 'var(--prism-accent)' : 'var(--prism-border-strong)',
          background: 'var(--prism-surface-2)',
          color: 'var(--prism-text)',
        }}
      >
        <ProviderBrandIcon
          provider={activeModelObj?.provider}
          modelId={activeModelObj?.id}
          className="h-3.5 w-3.5"
        />
        <span className="max-w-[150px] truncate">
          {activeModelObj?.family || activeModelObj?.label || '加载官方模型…'}
        </span>
        {activeModelObj?.effort && (
          <span
            className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none"
            style={{
              background: 'var(--prism-accent-soft)',
              color: 'var(--prism-accent)',
            }}
          >
            {activeModelObj.effort}
          </span>
        )}
        <ChevronDown
          className={`h-3 w-3 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--prism-text-dim)' }}
        />
      </button>

      {open && (
        <div className="prism-popover-up prism-popover-surface absolute bottom-9 left-0 z-50 w-80 rounded-2xl p-3">
          <div className="mb-2 flex items-center justify-between">
            <span
              className="text-[11px] font-semibold tracking-wide"
              style={{ color: 'var(--prism-text-muted)' }}
            >
              官方模型选择 ({source === 'official' ? 'agy 实时' : '缓存'})
            </span>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-5 w-5 items-center justify-center rounded-md transition hover:opacity-80"
              style={{ color: 'var(--prism-text-dim)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="max-h-60 space-y-1 overflow-y-auto pr-0.5">
            {modelFamilies.map((fam) => {
              const isCurrentFamily = activeFamilyGroup?.family === fam.family;
              const targetVariant =
                fam.variants.find((v) => v.effort === activeModelObj?.effort) ??
                fam.variants[Math.min(2, fam.variants.length - 1)] ??
                fam.variants[0];
              return (
                <button
                  key={fam.family}
                  type="button"
                  onClick={() => {
                    if (targetVariant) onSelectModel(targetVariant.id, false);
                  }}
                  className="flex w-full items-center justify-between rounded-xl border px-2.5 py-2 text-left transition"
                  style={{
                    borderColor: isCurrentFamily ? 'var(--prism-accent)' : 'var(--prism-border)',
                    background: isCurrentFamily
                      ? 'var(--prism-accent-soft)'
                      : 'var(--prism-canvas)',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="flex h-6 w-6 items-center justify-center rounded-lg"
                      style={{
                        background: 'var(--prism-surface-2)',
                      }}
                    >
                      <ProviderBrandIcon
                        provider={fam.provider}
                        modelId={targetVariant?.id}
                        className="h-3.5 w-3.5"
                      />
                    </span>
                    <div>
                      <div className="text-xs font-semibold">{fam.family}</div>
                      <div
                        className="font-mono text-[10px]"
                        style={{ color: 'var(--prism-text-dim)' }}
                      >
                        {fam.provider} · {formatNumber(fam.contextWindow)} 上下文
                      </div>
                    </div>
                  </div>
                  {isCurrentFamily && (
                    <Check className="h-3.5 w-3.5" style={{ color: 'var(--prism-accent)' }} />
                  )}
                </button>
              );
            })}
          </div>

          {variants.length > 1 && (
            <div
              className="mt-3 rounded-xl border p-2.5"
              style={{
                borderColor: 'var(--prism-border)',
                background: 'var(--prism-canvas)',
              }}
            >
              <div className="mb-2 flex items-center justify-between text-[11px]">
                <span style={{ color: 'var(--prism-text-muted)' }}>
                  {isStandardEffort ? '推理深度 (Reasoning Effort)' : '模型变体 / 模式'}
                </span>
                <span className="font-mono font-semibold" style={{ color: 'var(--prism-accent)' }}>
                  {activeModelObj?.effort || 'High'}
                </span>
              </div>

              <div className="relative my-3 px-2">
                <div
                  className="relative h-2 w-full rounded-full"
                  style={{ background: 'var(--prism-surface-2)' }}
                >
                  <div
                    className="prism-effort-fill h-full rounded-full"
                    style={{
                      width: `${pct}%`,
                      background: 'var(--prism-effort-track)',
                    }}
                  />
                  {variants.map((v, i) => {
                    const tickLeft = variants.length > 1 ? (i / (variants.length - 1)) * 100 : 50;
                    return (
                      <button
                        key={`tick-${v.id}`}
                        type="button"
                        onClick={() => onSelectModel(v.id, true)}
                        aria-label={v.effort}
                        className="absolute top-1/2 h-2.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity hover:scale-125"
                        style={{
                          left: `${tickLeft}%`,
                          background:
                            i <= activeIdx
                              ? 'rgba(255,255,255,0.85)'
                              : 'var(--prism-border-strong)',
                        }}
                      />
                    );
                  })}
                  <span
                    className="prism-effort-knob pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow-md"
                    style={{
                      left: `${pct}%`,
                      background: 'var(--prism-surface)',
                      borderColor: 'var(--prism-accent)',
                      boxShadow: '0 0 0 3px var(--prism-accent-soft), 0 2px 6px rgba(0,0,0,0.35)',
                    }}
                  />
                </div>
              </div>

              <div
                className="relative grid rounded-xl p-0.5"
                style={{
                  background: 'var(--prism-surface-2)',
                  gridTemplateColumns: `repeat(${variants.length}, minmax(0, 1fr))`,
                }}
              >
                <span
                  aria-hidden="true"
                  className="prism-effort-pill pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 rounded-lg"
                  style={{
                    width: `calc((100% - 4px) / ${variants.length})`,
                    transform: `translateX(${activeIdx * 100}%)`,
                    background: 'var(--prism-surface)',
                    boxShadow: '0 1px 4px rgba(0,0,0,0.16)',
                  }}
                />
                {variants.map((v) => {
                  const selected = v.id === activeModelObj?.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onSelectModel(v.id, true)}
                      className="relative z-10 rounded-lg py-1 text-center font-mono text-[10.5px] font-semibold transition-colors duration-200"
                      style={{
                        color: selected ? 'var(--prism-accent)' : 'var(--prism-text-dim)',
                      }}
                    >
                      {v.effort}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
