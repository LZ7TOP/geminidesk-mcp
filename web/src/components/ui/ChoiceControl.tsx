import React, { useId } from 'react';
import { Check, Minus } from 'lucide-react';

export type ChoiceVariant = 'inline' | 'pill' | 'card';

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  indeterminate?: boolean;
  label?: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
  variant?: ChoiceVariant;
  ariaLabel?: string;
  title?: string;
  className?: string;
}

export function Checkbox({
  checked,
  onChange,
  indeterminate = false,
  label,
  description,
  disabled = false,
  variant = 'inline',
  ariaLabel,
  title,
  className = '',
}: CheckboxProps) {
  const id = useId();
  const active = checked || indeterminate;

  const wrapperCls =
    variant === 'card'
      ? `flex items-start gap-3 rounded-2xl border px-3.5 py-2.5 transition-all ${
          active
            ? 'border-[#0071e3]/45 bg-[#0071e3]/[0.05] dark:border-[#0a84ff]/50 dark:bg-[#0a84ff]/[0.1]'
            : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-strong)]'
        }`
      : variant === 'pill'
        ? `inline-flex items-center gap-2 rounded-full border px-3 py-1.5 transition-all ${
            active
              ? 'border-[#0071e3]/40 bg-[#0071e3]/10 text-[#0071e3] dark:border-[#0a84ff]/45 dark:bg-[#0a84ff]/18 dark:text-[#64b5ff]'
              : 'border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
          }`
        : 'inline-flex items-center gap-2';

  return (
    <label
      htmlFor={id}
      title={title}
      className={`select-none text-xs ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} ${wrapperCls} ${className}`}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={`inline-flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-[5px] border transition-all duration-150 ${
          variant === 'card' ? 'mt-0.5' : ''
        } ${
          active
            ? 'border-[#0071e3] bg-[#0071e3] text-white dark:border-[#0a84ff] dark:bg-[#0a84ff] shadow-xs'
            : 'border-[var(--border-strong)] bg-[var(--field-bg)]'
        }`}
      >
        {indeterminate ? (
          <Minus className="h-3 w-3 stroke-[2.8]" />
        ) : checked ? (
          <Check className="h-3 w-3 stroke-[2.8]" />
        ) : null}
      </span>
      {(label || description) && (
        <span className="min-w-0 flex-1">
          {label && (
            <span className="block font-medium text-[var(--text-main)] leading-snug">{label}</span>
          )}
          {description && (
            <span className="mt-0.5 block text-[11px] text-[var(--text-muted)] leading-snug">
              {description}
            </span>
          )}
        </span>
      )}
    </label>
  );
}

export interface RadioProps {
  checked: boolean;
  onChange: () => void;
  name?: string;
  label?: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
  variant?: ChoiceVariant;
  className?: string;
}

export function Radio({
  checked,
  onChange,
  name,
  label,
  description,
  disabled = false,
  variant = 'inline',
  className = '',
}: RadioProps) {
  const id = useId();

  const wrapperCls =
    variant === 'card'
      ? `flex items-start gap-3 rounded-2xl border px-3.5 py-2.5 transition-all ${
          checked
            ? 'border-[#0071e3]/50 bg-[#0071e3]/[0.06] dark:border-[#0a84ff]/55 dark:bg-[#0a84ff]/[0.12]'
            : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-strong)]'
        }`
      : variant === 'pill'
        ? `inline-flex items-center gap-2 rounded-full border px-3 py-1.5 transition-all ${
            checked
              ? 'border-[#0071e3]/45 bg-[#0071e3]/10 text-[#0071e3] dark:border-[#0a84ff]/45 dark:bg-[#0a84ff]/18 dark:text-[#64b5ff]'
              : 'border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
          }`
        : 'inline-flex items-center gap-2';

  return (
    <label
      htmlFor={id}
      className={`select-none text-xs ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} ${wrapperCls} ${className}`}
    >
      <input
        id={id}
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={`inline-flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-full border transition-all duration-150 ${
          variant === 'card' ? 'mt-0.5' : ''
        } ${
          checked
            ? 'border-[#0071e3] bg-[#0071e3] dark:border-[#0a84ff] dark:bg-[#0a84ff]'
            : 'border-[var(--border-strong)] bg-[var(--field-bg)]'
        }`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full bg-white transition-transform duration-150 ${
            checked ? 'scale-100' : 'scale-0'
          }`}
        />
      </span>
      {(label || description) && (
        <span className="min-w-0 flex-1">
          {label && (
            <span className="block font-medium text-[var(--text-main)] leading-snug">{label}</span>
          )}
          {description && (
            <span className="mt-0.5 block text-[11px] text-[var(--text-muted)] leading-snug">
              {description}
            </span>
          )}
        </span>
      )}
    </label>
  );
}

export interface RadioGroupOption<T extends string> {
  value: T;
  label: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
}

export interface RadioGroupProps<T extends string> {
  options: RadioGroupOption<T>[];
  value: T;
  onChange: (next: T) => void;
  label?: React.ReactNode;
  name?: string;
  direction?: 'row' | 'col';
  variant?: ChoiceVariant;
  className?: string;
}

export function RadioGroup<T extends string>({
  options,
  value,
  onChange,
  label,
  name,
  direction = 'row',
  variant = 'pill',
  className = '',
}: RadioGroupProps<T>) {
  const autoName = useId();
  const groupName = name || autoName;

  return (
    <div role="radiogroup" className={className}>
      {label && (
        <div className="mb-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">{label}</div>
      )}
      <div
        className={
          direction === 'col' ? 'flex flex-col gap-2' : 'flex flex-wrap items-center gap-2'
        }
      >
        {options.map((opt) => (
          <Radio
            key={opt.value}
            name={groupName}
            checked={opt.value === value}
            disabled={opt.disabled}
            variant={variant}
            label={opt.label}
            description={opt.description}
            onChange={() => onChange(opt.value)}
          />
        ))}
      </div>
    </div>
  );
}

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className = '',
}: SwitchProps) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={`inline-flex items-center justify-between gap-3 select-none text-xs ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      } ${className}`}
    >
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
      />
      {(label || description) && (
        <span className="min-w-0 flex-1">
          {label && <span className="block font-medium text-[var(--text-main)]">{label}</span>}
          {description && (
            <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">{description}</span>
          )}
        </span>
      )}
      <span
        aria-hidden="true"
        className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-200 ${
          checked ? 'bg-[#34c759] dark:bg-[#30d158]' : 'bg-black/[0.16] dark:bg-white/[0.2]'
        }`}
      >
        <span
          className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 ${
            checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
          }`}
        />
      </span>
    </label>
  );
}
