import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import type { ModelFamilyGroup, OfficialModelInfo, OfficialQuotaGroup } from '../types';
import { formatContextWindowShort, getBucketTone, matchQuotaGroupForProvider } from '../utils';
import { ProviderBrandIcon } from './ProviderBrandIcon';

export interface ModelEffortPopoverProps {
  open: boolean;
  switchingModel: boolean;
  refreshingModels?: boolean;
  source: 'official' | 'fallback' | undefined;
  modelFamilies: ModelFamilyGroup[];
  officialGroups?: OfficialQuotaGroup[];
  activeModelObj: OfficialModelInfo | null;
  activeFamilyGroup: ModelFamilyGroup | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onToggle: () => void;
  onClose: () => void;
  onSelectModel: (modelId: string, clearEffort?: boolean) => void;
  onRefreshModels?: () => void;
}

export function ModelEffortPopover({
  open,
  switchingModel,
  refreshingModels = false,
  source,
  modelFamilies,
  officialGroups = [],
  activeModelObj,
  activeFamilyGroup,
  containerRef,
  onToggle,
  onClose,
  onSelectModel,
  onRefreshModels,
}: ModelEffortPopoverProps) {
  const [providerFilter, setProviderFilter] = useState<string>('all');

  const providers = useMemo(() => {
    const map = new Map<string, number>();
    for (const fam of modelFamilies) {
      const p = fam.provider || 'Other';
      map.set(p, (map.get(p) || 0) + 1);
    }
    return Array.from(map.entries()).map(([name, count]) => {
      const grp = matchQuotaGroupForProvider(officialGroups, name);
      const bucket5h = grp?.buckets.find((b) => b.window === '5h' || b.id.includes('5h'));
      return {
        name,
        count,
        quota5h: bucket5h?.remainingPercent,
      };
    });
  }, [modelFamilies, officialGroups]);

  const visibleFamilies = useMemo(() => {
    if (providerFilter === 'all') return modelFamilies;
    return modelFamilies.filter((f) => (f.provider || 'Other') === providerFilter);
  }, [modelFamilies, providerFilter]);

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
        data-prism-tip={open ? undefined : '切换官方模型、厂商池与推理深度'}
        className="prism-tip-trigger inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition active:scale-[0.97] hover:opacity-90"
        style={{
          borderColor: open ? 'var(--prism-accent)' : 'var(--prism-border-strong)',
          background: 'var(--prism-surface-2)',
          color: 'var(--prism-text)',
        }}
      >
        {switchingModel ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--prism-accent)' }} />
        ) : (
          <ProviderBrandIcon
            provider={activeModelObj?.provider}
            modelId={activeModelObj?.id}
            className="h-3.5 w-3.5"
          />
        )}
        <span className="max-w-[140px] truncate">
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
        {activeModelObj?.contextWindow ? (
          <span
            className="hidden rounded px-1 py-0.5 font-mono text-[9.5px] leading-none sm:inline"
            style={{
              background: 'var(--prism-canvas)',
              color: 'var(--prism-text-dim)',
            }}
          >
            {formatContextWindowShort(activeModelObj.contextWindow)}
          </span>
        ) : null}
        <ChevronDown
          className={`h-3 w-3 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--prism-text-dim)' }}
        />
      </button>

      {open && (
        <div className="prism-popover-up prism-popover-surface absolute bottom-9 left-0 z-50 w-[410px] max-w-[calc(100vw-2rem)] rounded-2xl p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--prism-accent)' }} />
              <span
                className="text-[11.5px] font-semibold tracking-wide"
                style={{ color: 'var(--prism-text)' }}
              >
                官方模型与推理深度
              </span>
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[9.5px]"
                style={{
                  background:
                    source === 'official' ? 'rgba(16,185,129,0.14)' : 'var(--prism-surface-2)',
                  color: source === 'official' ? '#10b981' : 'var(--prism-text-dim)',
                }}
              >
                {source === 'official' ? 'agy 实时' : '缓存'} · {modelFamilies.length} 系列
              </span>
            </div>
            <div className="flex items-center gap-1">
              {onRefreshModels && (
                <button
                  type="button"
                  onClick={onRefreshModels}
                  disabled={refreshingModels}
                  title="立即重新拉取 agy 官方模型与额度"
                  className="inline-flex h-5 w-5 items-center justify-center rounded-md transition hover:opacity-80 disabled:opacity-50"
                  style={{ color: 'var(--prism-text-dim)' }}
                >
                  <RefreshCw className={`h-3 w-3 ${refreshingModels ? 'animate-spin' : ''}`} />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-5 w-5 items-center justify-center rounded-md transition hover:opacity-80"
                style={{ color: 'var(--prism-text-dim)' }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {providers.length > 1 && (
            <div className="mb-2.5 flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setProviderFilter('all')}
                className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition"
                style={{
                  borderColor:
                    providerFilter === 'all' ? 'var(--prism-accent)' : 'var(--prism-border)',
                  background:
                    providerFilter === 'all' ? 'var(--prism-accent-soft)' : 'var(--prism-canvas)',
                  color:
                    providerFilter === 'all' ? 'var(--prism-accent)' : 'var(--prism-text-muted)',
                }}
              >
                全部 ({modelFamilies.length})
              </button>
              {providers.map((p) => {
                const selected = providerFilter === p.name;
                return (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => setProviderFilter(p.name)}
                    className="inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition"
                    style={{
                      borderColor: selected ? 'var(--prism-accent)' : 'var(--prism-border)',
                      background: selected ? 'var(--prism-accent-soft)' : 'var(--prism-canvas)',
                      color: selected ? 'var(--prism-accent)' : 'var(--prism-text-muted)',
                    }}
                  >
                    <ProviderBrandIcon provider={p.name} className="h-3 w-3" />
                    <span>{p.name}</span>
                    {p.quota5h !== undefined && (
                      <span
                        className="font-mono text-[9.5px] font-semibold"
                        style={{ color: getBucketTone(p.quota5h) }}
                      >
                        {p.quota5h.toFixed(0)}%
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
            {visibleFamilies.map((fam) => {
              const isCurrentFamily = activeFamilyGroup?.family === fam.family;
              const targetVariant =
                (isCurrentFamily ? activeModelObj : null) ??
                fam.variants.find((v) => v.effort === activeModelObj?.effort) ??
                fam.variants[Math.min(2, fam.variants.length - 1)] ??
                fam.variants[0];
              const famQuota = matchQuotaGroupForProvider(
                officialGroups,
                fam.provider,
                targetVariant?.id,
              );
              const q5h = famQuota?.buckets.find((b) => b.window === '5h' || b.id.includes('5h'));

              return (
                <button
                  key={fam.family}
                  type="button"
                  onClick={() => {
                    if (targetVariant) onSelectModel(targetVariant.id, false);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition hover:opacity-95"
                  style={{
                    borderColor: isCurrentFamily ? 'var(--prism-accent)' : 'var(--prism-border)',
                    background: isCurrentFamily
                      ? 'var(--prism-accent-soft)'
                      : 'var(--prism-canvas)',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border"
                      style={{
                        borderColor: 'var(--prism-border)',
                        background: 'var(--prism-surface)',
                      }}
                    >
                      <ProviderBrandIcon
                        provider={fam.provider}
                        modelId={targetVariant?.id}
                        className="h-4.5 w-4.5"
                      />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold">{fam.family}</span>
                        {targetVariant?.tag && (
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-medium"
                            style={{
                              background: 'var(--prism-surface-2)',
                              color: 'var(--prism-text-muted)',
                            }}
                          >
                            {targetVariant.tag}
                          </span>
                        )}
                      </div>
                      <div
                        className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px]"
                        style={{ color: 'var(--prism-text-dim)' }}
                      >
                        <span>{fam.provider}</span>
                        <span>·</span>
                        <span>{formatContextWindowShort(fam.contextWindow)} 上下文</span>
                        <span>·</span>
                        <span>{fam.variants.length} 档</span>
                        {q5h && (
                          <>
                            <span>·</span>
                            <span style={{ color: getBucketTone(q5h.remainingPercent) }}>
                              5h {q5h.remainingPercent.toFixed(0)}%
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  {isCurrentFamily && (
                    <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--prism-accent)' }} />
                  )}
                </button>
              );
            })}
          </div>

          {variants.length > 0 && (
            <div
              className="mt-3 rounded-xl border p-2.5"
              style={{
                borderColor: 'var(--prism-border)',
                background: 'var(--prism-canvas)',
              }}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                <span style={{ color: 'var(--prism-text-muted)' }}>
                  {isStandardEffort ? '推理深度 (Reasoning Effort)' : '模型变体 / 模式'}
                </span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--prism-text-dim)' }}>
                  {activeModelObj?.id}
                </span>
              </div>

              {variants.length > 1 && (
                <>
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
                        const tickLeft =
                          variants.length > 1 ? (i / (variants.length - 1)) * 100 : 50;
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
                          boxShadow:
                            '0 0 0 3px var(--prism-accent-soft), 0 2px 6px rgba(0,0,0,0.35)',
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
                          title={`${v.label} · ${v.tag}`}
                          className="relative z-10 rounded-lg py-1 text-center transition-colors duration-200"
                          style={{
                            color: selected ? 'var(--prism-accent)' : 'var(--prism-text-dim)',
                          }}
                        >
                          <div className="font-mono text-[10.5px] font-semibold leading-tight">
                            {v.effort}
                          </div>
                          {v.tag && (
                            <div className="text-[9px] leading-tight opacity-75">{v.tag}</div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
