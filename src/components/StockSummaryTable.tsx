import { useMemo, useState } from 'react';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react';
import type { StockSummary } from '../engine/types';

interface StockSummaryTableProps {
  stockSummaries: readonly StockSummary[];
  monthlyBuyLimit: boolean;
  onSelectStock: (symbol: string) => void;
}

const columnHelper = createColumnHelper<StockSummary>();

export function StockSummaryTable({
  stockSummaries,
  monthlyBuyLimit,
  onSelectStock,
}: StockSummaryTableProps) {
  const [search, setSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState('');
  const [mcapFilter, setMcapFilter] = useState('');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'totalSignals', desc: true }]);

  const { sectors, marketCaps } = useMemo(() => {
    const sectorSet = new Set<string>();
    const mcapSet = new Set<string>();
    for (const s of stockSummaries) {
      if (s.sector) sectorSet.add(s.sector);
      if (s.marketCap) mcapSet.add(s.marketCap);
    }
    return {
      sectors: Array.from(sectorSet).sort(),
      marketCaps: Array.from(mcapSet).sort(),
    };
  }, [stockSummaries]);

  const filteredData = useMemo(() => {
    const query = search.trim().toLowerCase();
    return stockSummaries.filter((s) => {
      if (sectorFilter && s.sector !== sectorFilter) return false;
      if (mcapFilter && s.marketCap !== mcapFilter) return false;
      if (query) {
        return (
          s.symbol.toLowerCase().includes(query) || s.sector.toLowerCase().includes(query)
        );
      }
      return true;
    });
  }, [stockSummaries, search, sectorFilter, mcapFilter]);

  const columns = useMemo(
    () => [
      columnHelper.accessor('symbol', {
        header: 'Stock',
        cell: (info) => (
          <div>
            <div className="font-semibold text-indigo-700 group-hover:underline">
              {info.getValue()}
            </div>
            {info.row.original.sector && (
              <div className="max-w-48 truncate text-[11px] text-slate-500">
                {info.row.original.sector}
              </div>
            )}
          </div>
        ),
      }),
      columnHelper.accessor('marketCap', {
        header: 'Market Cap',
        cell: (info) => <span className="text-slate-600">{info.getValue() || '—'}</span>,
      }),
      columnHelper.accessor('totalSignals', {
        header: 'Signals',
        cell: (info) => <span className="font-semibold text-slate-900">{info.getValue()}</span>,
      }),
      columnHelper.accessor('targetHit', {
        header: 'Target Hit',
        cell: (info) => <span className="font-semibold text-emerald-700">{info.getValue()}</span>,
      }),
      columnHelper.accessor('stoplossHit', {
        header: 'SL Hit',
        cell: (info) => <span className="font-semibold text-rose-700">{info.getValue()}</span>,
      }),
      columnHelper.accessor('ambiguous', {
        header: 'Ambiguous',
        cell: (info) => (
          <span className={info.getValue() > 0 ? 'font-medium text-amber-700' : 'text-slate-400'}>
            {info.getValue()}
          </span>
        ),
      }),
      columnHelper.accessor('open', {
        header: 'Open',
        cell: (info) => (
          <span className={info.getValue() > 0 ? 'font-medium text-blue-700' : 'text-slate-400'}>
            {info.getValue()}
          </span>
        ),
      }),
      columnHelper.accessor('errors', {
        header: 'Errors',
        cell: (info) => (
          <span className={info.getValue() > 0 ? 'font-medium text-slate-700' : 'text-slate-400'}>
            {info.getValue()}
          </span>
        ),
      }),
      columnHelper.accessor('skipped', {
        header: 'Skipped',
        cell: (info) => (
          <span className={info.getValue() > 0 ? 'font-medium text-slate-700' : 'text-slate-400'}>
            {info.getValue()}
          </span>
        ),
      }),
      columnHelper.accessor('winRatePct', {
        header: 'Win Rate',
        sortUndefined: 'last',
        cell: (info) => {
          const val = info.getValue();
          if (val === null) return <span className="text-slate-400">—</span>;
          const color =
            val >= 60
              ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
              : val >= 40
                ? 'bg-slate-100 text-slate-800 ring-slate-200'
                : 'bg-rose-50 text-rose-700 ring-rose-200';
          return (
            <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${color}`}>
              {val.toFixed(1)}%
            </span>
          );
        },
      }),
      columnHelper.accessor('avgDaysToTarget', {
        header: 'Avg Days (T)',
        sortUndefined: 'last',
        cell: (info) => {
          const v = info.getValue();
          return <span className="text-slate-600">{v !== null ? `${v.toFixed(1)}d` : '—'}</span>;
        },
      }),
      columnHelper.accessor('avgDaysToStoploss', {
        header: 'Avg Days (SL)',
        sortUndefined: 'last',
        cell: (info) => {
          const v = info.getValue();
          return <span className="text-slate-600">{v !== null ? `${v.toFixed(1)}d` : '—'}</span>;
        },
      }),
      columnHelper.accessor('avgDaysToHit', {
        header: 'Avg Days (Hit)',
        sortUndefined: 'last',
        cell: (info) => {
          const v = info.getValue();
          return <span className="text-slate-600">{v !== null ? `${v.toFixed(1)}d` : '—'}</span>;
        },
      }),
    ],
    [],
  );

  const table = useReactTable({
    data: filteredData,
    columns,
    state: { sorting, columnVisibility: { skipped: monthlyBuyLimit } },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search stock or sector…"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {marketCaps.length > 0 && (
            <select
              value={mcapFilter}
              onChange={(e) => setMcapFilter(e.target.value)}
              aria-label="Filter by Market Cap"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">All Market Caps</option>
              {marketCaps.map((mc) => (
                <option key={mc} value={mc}>
                  {mc}
                </option>
              ))}
            </select>
          )}

          {sectors.length > 0 && (
            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              aria-label="Filter by Sector"
              className="max-w-56 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">All Sectors</option>
              {sectors.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>
          )}
        </div>

        <p className="text-xs text-slate-500">
          Showing <strong>{filteredData.length}</strong> of {stockSummaries.length} stocks · Click a
          row to inspect its trades
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    const sorted = header.column.getIsSorted();
                    return (
                      <th key={header.id} className="px-4 py-3 whitespace-nowrap">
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
                    No stocks match the current filter.
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => onSelectStock(row.original.symbol)}
                    className="group cursor-pointer transition hover:bg-indigo-50/40"
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3 whitespace-nowrap">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
