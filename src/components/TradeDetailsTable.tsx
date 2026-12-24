import { useEffect, useMemo, useState } from 'react';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type PaginationState,
  type SortingState,
} from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from 'lucide-react';
import { ERROR_TRADE_STATUSES } from '../engine/aggregator';
import { formatHumanDate } from '../engine/dateParser';
import type { TradeResult, TradeStatus } from '../engine/types';

type StatusFilter = 'ALL' | 'TARGET_HIT' | 'STOPLOSS_HIT' | 'AMBIGUOUS' | 'OPEN' | 'SKIPPED' | 'ERRORS';

interface TradeDetailsTableProps {
  trades: readonly TradeResult[];
  monthlyBuyLimit: boolean;
  stockFilter: string | null;
  onClearStockFilter: () => void;
}

const columnHelper = createColumnHelper<TradeResult>();

const STATUS_BADGE_MAP: Record<TradeStatus, { label: string; className: string }> = {
  TARGET_HIT: {
    label: 'Target Hit',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  STOPLOSS_HIT: {
    label: 'Stoploss Hit',
    className: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
  AMBIGUOUS: {
    label: 'Ambiguous',
    className: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
  OPEN: {
    label: 'Open',
    className: 'bg-blue-50 text-blue-700 ring-blue-200',
  },
  NON_TRADING_DATE: {
    label: 'Non-Trading Date',
    className: 'bg-slate-100 text-slate-700 ring-slate-200',
  },
  FUTURE_DATE: {
    label: 'Future Date',
    className: 'bg-slate-100 text-slate-700 ring-slate-200',
  },
  SYMBOL_NOT_FOUND: {
    label: 'Symbol Not Found',
    className: 'bg-slate-100 text-slate-700 ring-slate-200',
  },
  DATA_ERROR: {
    label: 'Data Error',
    className: 'bg-slate-100 text-slate-700 ring-slate-200',
  },
  INVALID_ROW: {
    label: 'Invalid Row',
    className: 'bg-slate-100 text-slate-700 ring-slate-200',
  },
  SKIPPED: {
    label: 'Skipped',
    className: 'bg-slate-100 text-slate-500 ring-slate-200',
  },
};

function formatPrice(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return `₹${val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function TradeDetailsTable({
  trades,
  monthlyBuyLimit,
  stockFilter,
  onClearStockFilter,
}: TradeDetailsTableProps) {
  const [selectedStatus, setStatusFilter] = useState<StatusFilter>('ALL');
  // The Skipped chip disappears with the monthly limit, so don't leave its filter stuck on.
  const statusFilter = selectedStatus === 'SKIPPED' && !monthlyBuyLimit ? 'ALL' : selectedStatus;
  const [search, setSearch] = useState('');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'rowNumber', desc: false }]);
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 50 });

  useEffect(() => {
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  }, [stockFilter, statusFilter, search]);

  const counts = useMemo(() => {
    const c = { all: trades.length, target: 0, sl: 0, ambiguous: 0, open: 0, skipped: 0, errors: 0 };
    for (const t of trades) {
      if (stockFilter && t.symbol !== stockFilter) continue;
      if (t.status === 'TARGET_HIT') c.target++;
      else if (t.status === 'STOPLOSS_HIT') c.sl++;
      else if (t.status === 'AMBIGUOUS') c.ambiguous++;
      else if (t.status === 'OPEN') c.open++;
      else if (t.status === 'SKIPPED') c.skipped++;
      else if (ERROR_TRADE_STATUSES.has(t.status)) c.errors++;
    }
    if (stockFilter) {
      c.all = c.target + c.sl + c.ambiguous + c.open + c.skipped + c.errors;
    }
    return c;
  }, [trades, stockFilter]);

  const filteredData = useMemo(() => {
    const query = search.trim().toLowerCase();
    return trades.filter((t) => {
      if (stockFilter && t.symbol !== stockFilter) return false;
      if (statusFilter === 'ERRORS') {
        if (!ERROR_TRADE_STATUSES.has(t.status)) return false;
      } else if (statusFilter !== 'ALL' && t.status !== statusFilter) {
        return false;
      }
      if (query) {
        return (
          t.symbol.toLowerCase().includes(query) ||
          t.rawSymbol.toLowerCase().includes(query) ||
          t.sector.toLowerCase().includes(query) ||
          t.notes.toLowerCase().includes(query)
        );
      }
      return true;
    });
  }, [trades, stockFilter, statusFilter, search]);

  const columns = useMemo(
    () => [
      columnHelper.accessor('rowNumber', {
        header: 'Row #',
        cell: (info) => <span className="font-mono text-slate-500">{info.getValue()}</span>,
      }),
      columnHelper.accessor('entryDate', {
        header: 'Entry Date',
        cell: (info) => {
          const val = info.getValue();
          return (
            <span className="font-medium text-slate-900">
              {val ? formatHumanDate(val) : info.row.original.rawDate || '—'}
            </span>
          );
        },
      }),
      columnHelper.accessor('symbol', {
        header: 'Symbol',
        cell: (info) => (
          <div>
            <span className="font-semibold text-slate-900">
              {info.getValue() || info.row.original.rawSymbol || '—'}
            </span>
            {info.row.original.rawSymbol &&
              info.getValue() &&
              info.row.original.rawSymbol.toUpperCase() !== info.getValue().toUpperCase() && (
                <span className="ml-1.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                  {info.row.original.rawSymbol}
                </span>
              )}
          </div>
        ),
      }),
      columnHelper.accessor('entryClose', {
        header: 'Entry Close',
        cell: (info) => <span className="font-mono text-slate-800">{formatPrice(info.getValue())}</span>,
      }),
      columnHelper.accessor('targetPrice', {
        header: 'Target',
        cell: (info) => (
          <span className="font-mono text-emerald-700">{formatPrice(info.getValue())}</span>
        ),
      }),
      columnHelper.accessor('stoplossPrice', {
        header: 'Stoploss',
        cell: (info) => <span className="font-mono text-rose-700">{formatPrice(info.getValue())}</span>,
      }),
      columnHelper.accessor('status', {
        header: 'Status',
        cell: (info) => {
          const badge = STATUS_BADGE_MAP[info.getValue()];
          return (
            <span
              className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${badge.className}`}
            >
              {badge.label}
            </span>
          );
        },
      }),
      columnHelper.accessor('hitDate', {
        header: 'Hit Date',
        cell: (info) => {
          const val = info.getValue();
          return <span className="text-slate-700">{val ? formatHumanDate(val) : '—'}</span>;
        },
      }),
      columnHelper.accessor('tradingDaysHeld', {
        header: 'Days Held',
        cell: (info) => {
          const trading = info.getValue();
          const cal = info.row.original.calendarDaysHeld;
          if (trading === null) return <span className="text-slate-400">—</span>;
          return (
            <span className="text-slate-700" title={`${cal ?? 0} calendar days`}>
              {trading}d <span className="text-[10px] text-slate-400">({cal}c)</span>
            </span>
          );
        },
      }),
      columnHelper.accessor('exitOrCurrentPrice', {
        header: 'Exit / Current',
        cell: (info) => <span className="font-mono text-slate-800">{formatPrice(info.getValue())}</span>,
      }),
      columnHelper.accessor('returnPct', {
        header: 'Return %',
        cell: (info) => {
          const val = info.getValue();
          if (val === null) return <span className="text-slate-400">—</span>;
          const color = val > 0 ? 'text-emerald-700' : val < 0 ? 'text-rose-700' : 'text-slate-600';
          return (
            <span className={`font-mono font-semibold ${color}`}>
              {val >= 0 ? '+' : ''}
              {val.toFixed(2)}%
            </span>
          );
        },
      }),
      columnHelper.accessor('notes', {
        header: 'Notes',
        enableSorting: false,
        cell: (info) => {
          const notes = info.getValue();
          const gap = info.row.original.gapFlag;
          if (!notes && !gap) return <span className="text-slate-300">—</span>;
          return (
            <div className="flex max-w-64 items-center gap-1.5">
              {gap && (
                <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                  GAP
                </span>
              )}
              <span className="truncate text-[11px] text-slate-600" title={notes}>
                {notes}
              </span>
            </div>
          );
        },
      }),
    ],
    [],
  );

  const table = useReactTable({
    data: filteredData,
    columns,
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const statusChips: Array<{ id: StatusFilter; label: string; count: number }> = [
    { id: 'ALL', label: 'All', count: counts.all },
    { id: 'TARGET_HIT', label: 'Target Hit', count: counts.target },
    { id: 'STOPLOSS_HIT', label: 'Stoploss Hit', count: counts.sl },
    { id: 'AMBIGUOUS', label: 'Ambiguous', count: counts.ambiguous },
    { id: 'OPEN', label: 'Open', count: counts.open },
    ...(monthlyBuyLimit
      ? [{ id: 'SKIPPED' as const, label: 'Skipped', count: counts.skipped }]
      : []),
    { id: 'ERRORS', label: 'Errors', count: counts.errors },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {stockFilter && (
            <button
              type="button"
              onClick={onClearStockFilter}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-indigo-600 px-3 py-1 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
            >
              Stock: {stockFilter}
              <X className="h-3.5 w-3.5" />
            </button>
          )}

          {statusChips.map((chip) => {
            const active = statusFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setStatusFilter(chip.id)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {chip.label}{' '}
                <span className={active ? 'text-slate-300' : 'text-slate-500'}>({chip.count})</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search symbol or notes…"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    const canSort = header.column.getCanSort();
                    const sorted = header.column.getIsSorted();
                    return (
                      <th key={header.id} className="px-3.5 py-3 whitespace-nowrap">
                        {canSort ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className="inline-flex cursor-pointer items-center gap-1 hover:text-slate-900"
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {sorted === 'asc' ? (
                              <ArrowUp className="h-3 w-3 text-indigo-600" />
                            ) : sorted === 'desc' ? (
                              <ArrowDown className="h-3 w-3 text-indigo-600" />
                            ) : (
                              <ArrowUpDown className="h-3 w-3 text-slate-300" />
                            )}
                          </button>
                        ) : (
                          flexRender(header.column.columnDef.header, header.getContext())
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="px-4 py-10 text-center text-slate-500">
                    No trades match the current filters.
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-3.5 py-2.5 whitespace-nowrap">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <select
              value={pagination.pageSize}
              onChange={(e) =>
                setPagination({ pageIndex: 0, pageSize: Number(e.target.value) })
              }
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800"
            >
              {[50, 100, 250].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
            <span className="ml-2">
              Showing{' '}
              <strong>
                {filteredData.length === 0
                  ? 0
                  : pagination.pageIndex * pagination.pageSize + 1}
              </strong>
              –
              <strong>
                {Math.min((pagination.pageIndex + 1) * pagination.pageSize, filteredData.length)}
              </strong>{' '}
              of <strong>{filteredData.length}</strong> trades
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!table.getCanPreviousPage()}
              onClick={() => table.previousPage()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <span>
              Page <strong>{pagination.pageIndex + 1}</strong> of{' '}
              <strong>{Math.max(1, table.getPageCount())}</strong>
            </span>
            <button
              type="button"
              disabled={!table.getCanNextPage()}
              onClick={() => table.nextPage()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
