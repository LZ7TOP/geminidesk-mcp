import React, { useId, useState } from 'react';
import { Eye, EyeOff, Search, X } from 'lucide-react';

export type FormInputKind = 'text' | 'number' | 'password' | 'search' | 'textarea';
export type FormInputSize = 'sm' | 'md';

export interface FormInputProps {
  kind?: FormInputKind;
  value: string | number;
  onValueChange?: (next: string) => void;
  onChange?: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  onBlur?: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  onFocus?: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: string;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
  name?: string;
  id?: string;
  ariaLabel?: string;
  min?: number | string;
  max?: number | string;
  step?: number | string;
  rows?: number;
  maxLength?: number;
  mono?: boolean;
  size?: FormInputSize;
  clearable?: boolean;
  prefixIcon?: React.ReactNode;
  suffix?: React.ReactNode;
  className?: string;
  inputClassName?: string;
  wrapperClassName?: string;
}

const SIZE_CLS: Record<FormInputSize, string> = {
  sm: 'min-h-8 text-xs py-1.5',
  md: 'min-h-9 text-xs py-2',
};

export function FormInput({
  kind = 'text',
  value,
  onValueChange,
  onChange,
  onKeyDown,
  onBlur,
  onFocus,
  label,
  hint,
  error,
  placeholder,
  disabled,
  readOnly,
  required,
  autoFocus,
  autoComplete,
  name,
  id,
  ariaLabel,
  min,
  max,
  step,
  rows = 4,
  maxLength,
  mono = false,
  size = 'md',
  clearable,
  prefixIcon,
  suffix,
  className = '',
  inputClassName = '',
  wrapperClassName = '',
}: FormInputProps) {
  const autoId = useId();
  const fieldId = id || autoId;
  const [showPassword, setShowPassword] = useState(false);

  const strValue = value === undefined || value === null ? '' : String(value);
  const isSearch = kind === 'search';
  const isPassword = kind === 'password';
  const isTextarea = kind === 'textarea';
  const isNumber = kind === 'number';
  const showClear = (clearable ?? isSearch) && strValue.length > 0 && !disabled && !readOnly;

  const resolvedPrefix =
    prefixIcon !== undefined ? (
      prefixIcon
    ) : isSearch ? (
      <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
    ) : null;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    onValueChange?.(e.target.value);
    onChange?.(e);
  };

  const handleClear = () => {
    onValueChange?.('');
    if (onChange) {
      const synthetic = {
        target: { value: '' },
        currentTarget: { value: '' },
      } as React.ChangeEvent<HTMLInputElement>;
      onChange(synthetic);
    }
  };

  const baseControlCls = `ui-field-control w-full rounded-2xl placeholder:text-[var(--text-muted)] ${SIZE_CLS[size]} ${
    mono || isNumber ? 'font-mono tabular-nums' : ''
  } ${resolvedPrefix ? 'pl-9' : 'px-3.5'} ${
    isPassword || showClear || suffix ? 'pr-9' : resolvedPrefix ? 'pr-3.5' : ''
  } ${inputClassName}`;

  return (
    <div className={`min-w-0 ${wrapperClassName} ${className}`}>
      {label && (
        <label
          htmlFor={fieldId}
          className="mb-1.5 block text-[11.5px] font-medium text-[var(--text-secondary)]"
        >
          {label}
          {required && <span className="ml-0.5 text-[#ff3b30]">*</span>}
        </label>
      )}

      <div className="relative flex items-center">
        {resolvedPrefix && !isTextarea && (
          <span className="pointer-events-none absolute left-3 inline-flex items-center">
            {resolvedPrefix}
          </span>
        )}

        {isTextarea ? (
          <textarea
            id={fieldId}
            name={name}
            value={strValue}
            rows={rows}
            maxLength={maxLength}
            placeholder={placeholder}
            disabled={disabled}
            readOnly={readOnly}
            required={required}
            autoFocus={autoFocus}
            aria-label={ariaLabel}
            data-invalid={error ? 'true' : undefined}
            onChange={handleChange}
            onKeyDown={onKeyDown}
            onBlur={onBlur}
            onFocus={onFocus}
            className={`ui-field-control w-full rounded-2xl px-3.5 py-2.5 text-xs placeholder:text-[var(--text-muted)] resize-y ${
              mono ? 'font-mono' : ''
            } ${inputClassName}`}
          />
        ) : (
          <input
            id={fieldId}
            name={name}
            type={isPassword ? (showPassword ? 'text' : 'password') : isSearch ? 'text' : kind}
            value={strValue}
            min={min}
            max={max}
            step={step}
            maxLength={maxLength}
            placeholder={placeholder}
            disabled={disabled}
            readOnly={readOnly}
            required={required}
            autoFocus={autoFocus}
            autoComplete={autoComplete}
            aria-label={ariaLabel}
            data-invalid={error ? 'true' : undefined}
            onChange={handleChange}
            onKeyDown={onKeyDown}
            onBlur={onBlur}
            onFocus={onFocus}
            className={baseControlCls}
          />
        )}

        {!isTextarea && (showClear || isPassword || suffix) && (
          <div className="absolute right-2.5 inline-flex items-center gap-1">
            {showClear && (
              <button
                type="button"
                onClick={handleClear}
                aria-label="清空输入"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-main)] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
            {isPassword && (
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-main)] cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            {suffix}
          </div>
        )}
      </div>

      {error ? (
        <div className="mt-1 text-[11px] text-[#ff3b30]">{error}</div>
      ) : hint ? (
        <div className="mt-1 text-[11px] text-[var(--text-muted)]">{hint}</div>
      ) : null}
    </div>
  );
}
