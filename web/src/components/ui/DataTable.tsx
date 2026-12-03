import React from 'react';
import { Inbox } from 'lucide-react';

export interface DataTableColumn<T> {
  key: string;
  title: React.ReactNode;
  align?: 'left' | 'center' | 'right';
  fixed?: 'left' | 'right';
  width?: string | number;
  minWidth?: string | number;
  className?: string;
  headerClassName?: string;
  cellClassName?: string;
  render: (row: T, index: number) => React.ReactNode;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  rowKey: (row: T, index: number) => string | number;
  onRowClick?: (row: T, index: number) => void;
  rowClassName?: (row: T, index: number) => string;
  emptyText?: string;
  emptyIcon?: React.ReactNode;
  emptyState?: React.ReactNode;
  maxHeightClassName?: string;
  compact?: boolean;
  className?: string;
  wrapperClassName?: string;
  minTableWidth?: string | number;
}

const ALIGN_CLS: Record<'left' | 'center' | 'right', string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};

export function DataTable<T>({
  columns,
  data,
  rowKey,
  onRowClick,
  rowClassName,
  emptyText = '暂无数据',
  emptyIcon,
  emptyState,
  maxHeightClassName = 'max-h-[520px]',
  compact = false,
  className = '',
  wrapperClassName = '',
  minTableWidth,
}: DataTableProps<T>) {
  const thPad = compact ? 'px-3 py-2.5' : 'px-3.5 py-3';
  const tdPad = compact ? 'px-3 py-2' : 'px-3.5 py-2.5';

  return (
    <div className={`table-scroll min-h-0 ${maxHeightClassName} ${wrapperClassName}`}>
      <table
        className={`sticky-table w-full text-left text-xs ${className}`}
        style={minTableWidth ? { minWidth: minTableWidth } : undefined}
      >
        <thead className="text-[11px] font-semibold tracking-wide text-[var(--text-muted)]">
          <tr>
            {columns.map((col) => {
              const align = ALIGN_CLS[col.align || 'left'];
              const stickyCls =
                col.fixed === 'right'
                  ? 'dt-sticky-right'
                  : col.fixed === 'left'
                    ? 'dt-sticky-left'
                    : '';
              const effectiveWidth =
                col.width ?? (col.fixed === 'right' ? col.minWidth : undefined);
              return (
                <th
                  key={col.key}
                  style={{
                    width: effectiveWidth,
                    minWidth: col.minWidth,
                  }}
                  className={`${thPad} whitespace-nowrap select-none ${align} ${stickyCls} ${col.className || ''} ${col.headerClassName || ''}`}
                >
                  {col.title}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {data.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length}
                className="px-4 py-12 text-center text-xs text-[var(--text-muted)]"
              >
                {emptyState ?? (
                  <div className="inline-flex flex-col items-center gap-2">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                      {emptyIcon ?? <Inbox className="h-5 w-5" />}
                    </span>
                    <span>{emptyText}</span>
                  </div>
                )}
              </td>
            </tr>
          ) : (
            data.map((row, idx) => (
              <tr
                key={rowKey(row, idx)}
                onClick={onRowClick ? () => onRowClick(row, idx) : undefined}
                className={`dt-row-hover ${onRowClick ? 'cursor-pointer' : ''} ${rowClassName ? rowClassName(row, idx) : ''}`}
              >
                {columns.map((col) => {
                  const align = ALIGN_CLS[col.align || 'left'];
                  const stickyCls =
                    col.fixed === 'right'
                      ? 'dt-sticky-right'
                      : col.fixed === 'left'
                        ? 'dt-sticky-left'
                        : '';
                  const effectiveWidth =
                    col.width ?? (col.fixed === 'right' ? col.minWidth : undefined);
                  return (
                    <td
                      key={col.key}
                      style={{
                        width: effectiveWidth,
                        minWidth: col.minWidth,
                      }}
                      className={`${tdPad} ${align} ${stickyCls} ${col.className || ''} ${col.cellClassName || ''}`}
                    >
                      {col.render(row, idx)}
                    </td>
                  );
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
