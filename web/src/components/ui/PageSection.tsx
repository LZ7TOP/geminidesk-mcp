import React from 'react';
import { Card } from './Card';
import { IconTile, type IconTone } from './IconTile';

export interface FilterBarProps {
  left?: React.ReactNode;
  right?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

export function FilterBar({ left, right, children, className = '' }: FilterBarProps) {
  return (
    <Card className={`p-4 flex flex-wrap items-center justify-between gap-3 ${className}`}>
      {children ?? (
        <>
          <div className="flex flex-wrap items-center gap-2 min-w-0">{left}</div>
          {right && <div className="flex flex-wrap items-center gap-2.5">{right}</div>}
        </>
      )}
    </Card>
  );
}

export interface StatCardProps {
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
  tone?: IconTone;
  hint?: React.ReactNode;
  className?: string;
}

export function StatCard({
  label,
  value,
  icon,
  tone = 'blue',
  hint,
  className = '',
}: StatCardProps) {
  return (
    <Card className={`p-4 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-medium text-[var(--text-muted)] truncate">{label}</div>
        {icon && (
          <IconTile tone={tone} size="xs" variant="soft">
            {icon}
          </IconTile>
        )}
      </div>
      <div className="mt-2 text-lg font-bold tracking-tight tabular-nums text-[var(--text-main)]">
        {value}
      </div>
      {hint && <div className="mt-1 text-[11px] text-[var(--text-muted)] truncate">{hint}</div>}
    </Card>
  );
}

export interface SectionHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: IconTone;
  actions?: React.ReactNode;
  className?: string;
}

export function SectionHeader({
  title,
  subtitle,
  icon,
  tone = 'blue',
  actions,
  className = '',
}: SectionHeaderProps) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3 ${className}`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {icon && (
          <IconTile tone={tone} size="xs" variant="soft">
            {icon}
          </IconTile>
        )}
        <div className="min-w-0">
          <h3 className="text-xs font-semibold text-[var(--text-main)] truncate">{title}</h3>
          {subtitle && <p className="text-[11px] text-[var(--text-muted)] truncate">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
