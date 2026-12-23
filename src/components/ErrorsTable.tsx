import { useMemo } from 'react';
import { AlertCircle, ArrowRightLeft, CheckCircle2 } from 'lucide-react';
import { ERROR_TRADE_STATUSES } from '../engine/aggregator';
import { formatHumanDate } from '../engine/dateParser';
import type { TradeResult, TradeStatus } from '../engine/types';

interface ErrorsTableProps {
  trades: readonly TradeResult[];
}

const ERROR_EXPLANATIONS: Partial<Record<TradeStatus, string>> = {
  NON_TRADING_DATE: 'Signal date fell on a weekend, NSE holiday, or before the stock listed.',
  FUTURE_DATE: 'Signal date is in the future (check DD/MM vs MM/DD date format).',
  SYMBOL_NOT_FOUND: 'Ticker not found in NSE EOD dataset (delisted, merged, or brand-new IPO).',
  DATA_ERROR: 'Price data unavailable or pending today’s post-market NSE EOD update (~4:30 PM IST).',
  INVALID_ROW: 'Row had an unparseable date or missing stock symbol.',
};

export function ErrorsTable({ trades }: ErrorsTableProps) {
  const { errorRows, countsByStatus, aliasMappings } = useMemo(() => {
    const errors: TradeResult[] = [];
    const byStatus = new Map<TradeStatus, number>();
    const aliases = new Map<string, { rawSymbol: string; symbol: string; yahooSymbol: string; count: number }>();

    for (const t of trades) {
      if (ERROR_TRADE_STATUSES.has(t.status)) {
        errors.push(t);
        byStatus.set(t.status, (byStatus.get(t.status) ?? 0) + 1);
      }

      if (t.rawSymbol && t.symbol && t.rawSymbol.toUpperCase() !== t.symbol.toUpperCase()) {
        const key = `${t.rawSymbol.toUpperCase()}->${t.symbol.toUpperCase()}`;
        const existing = aliases.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          aliases.set(key, {
            rawSymbol: t.rawSymbol.toUpperCase(),
            symbol: t.symbol,
            yahooSymbol: t.yahooSymbol,
            count: 1,
          });
        }
      }
    }

    return {
      errorRows: errors,
      countsByStatus: Array.from(byStatus.entries()),
      aliasMappings: Array.from(aliases.values()),
    };
  }, [trades]);

  return (
    <div className="space-y-6">
      {/* Applied NSE Symbol Aliases */}
      {aliasMappings.length > 0 && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-indigo-950">
            <ArrowRightLeft className="h-4 w-4 text-indigo-600" />
            NSE Rename / Merger Aliases Applied ({aliasMappings.length})
          </div>
          <p className="mt-1 text-xs text-indigo-900/80">
            Historical Chartink symbols were automatically mapped to their current NSE tickers so
            price history stays accurate.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {aliasMappings.map((m) => (
              <span
                key={`${m.rawSymbol}-${m.symbol}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-slate-800 shadow-2xs ring-1 ring-indigo-200"
              >
                <span className="font-mono text-slate-500">{m.rawSymbol}</span>
                <span className="text-indigo-500">→</span>
                <span className="font-mono font-semibold text-indigo-700">{m.symbol}</span>
                <span className="text-[11px] text-slate-400">({m.count} rows)</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Error Rows Breakdown */}
      {errorRows.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50/40 px-6 py-12 text-center">
          <CheckCircle2 className="h-10 w-10 text-emerald-600" />
          <h3 className="mt-3 text-base font-semibold text-emerald-950">
            Zero Errors Across All {trades.length.toLocaleString('en-IN')} Rows
          </h3>
          <p className="mt-1 text-xs text-emerald-800">
            Every row in your file matched a valid NSE trading date and price history.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {countsByStatus.map(([status, count]) => (
              <div
                key={status}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
              >
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                    {status}
                  </span>
                  <span className="text-lg font-bold text-slate-900">{count}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  {ERROR_EXPLANATIONS[status]}
                </p>
              </div>
            ))}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-800">
              <AlertCircle className="h-4 w-4 text-slate-500" />
              Affected Rows ({errorRows.length})
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50/60 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Row #</th>
                    <th className="px-4 py-2.5">Entry Date</th>
                    <th className="px-4 py-2.5">Raw Symbol</th>
                    <th className="px-4 py-2.5">Normalized</th>
                    <th className="px-4 py-2.5">Error Type</th>
                    <th className="px-4 py-2.5">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {errorRows.map((row) => (
                    <tr key={`${row.rowNumber}-${row.status}`} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-slate-500">{row.rowNumber}</td>
                      <td className="px-4 py-2.5 text-slate-800">
                        {row.entryDate ? formatHumanDate(row.entryDate) : row.rawDate || '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">
                        {row.rawSymbol || '—'}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {row.symbol || '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                          {row.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{row.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
