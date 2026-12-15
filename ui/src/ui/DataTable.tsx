import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';

import { EmptyState } from './EmptyState';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  align?: 'left' | 'right';
  sortValue?: (row: T) => string | number;
}

export interface DataTableProps<T> {
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
  ariaLabel?: string;
}

type SortState = { key: string; dir: 'asc' | 'desc' } | null;

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('button, a, input, select, textarea') !== null;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  empty,
  ariaLabel,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<SortState>(null);

  const sortedRows = useMemo(() => {
    if (!sort) return rows.slice();
    const column = columns.find((item) => item.key === sort.key);
    if (!column?.sortValue) return rows.slice();
    const factor = sort.dir === 'asc' ? 1 : -1;
    return rows.slice().sort((a, b) => {
      const left = column.sortValue!(a);
      const right = column.sortValue!(b);
      if (typeof left === 'number' && typeof right === 'number') return (left - right) * factor;
      return String(left).localeCompare(String(right), 'zh-CN') * factor;
    });
  }, [columns, rows, sort]);

  const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: T) => {
    if (!onRowClick) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    onRowClick(row);
  };

  return (
    <div className="v2-table-wrap">
      <table className="v2-table" aria-label={ariaLabel}>
        <thead>
          <tr>
            {columns.map((column) => {
              const sortable = Boolean(column.sortValue);
              const ariaSort = sortable
                ? sort?.key === column.key
                  ? sort.dir === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
                : undefined;

              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={ariaSort as 'ascending' | 'descending' | 'none' | undefined}
                  className={column.align === 'right' ? 'v2-table__num' : undefined}
                >
                  {sortable ? (
                    <button
                      type="button"
                      className="v2-table__sort"
                      onClick={() => {
                        setSort((current) => {
                          if (current?.key === column.key) {
                            return { key: column.key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
                          }
                          return { key: column.key, dir: 'asc' };
                        });
                      }}
                    >
                      {column.header}
                      <span aria-hidden="true">
                        {sort?.key === column.key ? (sort.dir === 'asc' ? '↑' : '↓') : '↕'}
                      </span>
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sortedRows.map((row) => (
            <tr
              key={rowKey(row)}
              className={onRowClick ? 'v2-table__row--clickable' : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={
                onRowClick
                  ? (event) => {
                      if (isInteractiveTarget(event.target)) return;
                      onRowClick(row);
                    }
                  : undefined
              }
              onKeyDown={onRowClick ? (event) => onRowKeyDown(event, row) : undefined}
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  data-label={column.header}
                  className={column.align === 'right' ? 'v2-table__num' : undefined}
                >
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
          {sortedRows.length === 0 ? (
            <tr>
              <td colSpan={columns.length}>
                <div className="v2-table__empty">
                  {empty ?? <EmptyState title="暂无数据" description="当前筛选条件下没有可显示的内容。" />}
                </div>
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}