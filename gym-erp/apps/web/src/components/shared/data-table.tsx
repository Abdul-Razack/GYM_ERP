import React, { useId } from 'react';
import { cn } from '@/lib/utils';
import { EmptyState } from './empty-state';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  isRowHeader?: boolean;
  render: (row: T) => React.ReactNode;
}

export interface DataTableProps<T> {
  caption: string;
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  getRowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  emptyTitle?: string;
  emptyDescription?: string;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('a, button, input, select, textarea, [role="menuitem"]'));
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  getRowKey,
  onRowClick,
  emptyTitle = 'No records yet',
  emptyDescription = 'Items will appear here once added.',
}: DataTableProps<T>) {
  const captionId = useId();

  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div
      tabIndex={0}
      role="region"
      aria-labelledby={captionId}
      className="table-wrapper rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <table className="responsive-table text-left text-sm">
        <caption id={captionId} className="visually-hidden">
          {caption}
        </caption>
        <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className="border-b border-slate-200 px-4 py-3">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-slate-800">
          {rows.map((row) => (
            <tr
              key={getRowKey(row)}
              onClick={
                onRowClick
                  ? (event) => {
                      if (isInteractiveTarget(event.target)) return;
                      onRowClick(row);
                    }
                  : undefined
              }
              className={cn('hover:bg-slate-50/70', onRowClick && 'cursor-pointer')}
            >
              {columns.map((column, index) => {
                const useRowHeader = column.isRowHeader ?? index === 0;
                if (useRowHeader) {
                  return (
                    <th
                      key={column.key}
                      scope="row"
                      className="bg-white px-4 py-3 font-medium text-slate-900 sm:sticky sm:left-0"
                    >
                      {column.render(row)}
                    </th>
                  );
                }
                return (
                  <td key={column.key} data-label={column.header} className="px-4 py-3">
                    {column.render(row)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

