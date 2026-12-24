import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Info,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import { formatHumanDate } from '../engine/dateParser';
import type {
  BacktestConfig,
  ColumnMapping,
  DataManifest,
  DateFormatMode,
  FileParseResult,
} from '../engine/types';
import { MonthlyBuyLimitCheckbox } from './MonthlyBuyLimitCheckbox';
import { PRESET_CONFIGS } from './presets';

interface PreviewConfigPanelProps {
  fileName: string;
  parseResult: FileParseResult;
  manifest: DataManifest | null;
  config: BacktestConfig;
  onConfigChange: (next: BacktestConfig) => void;
  monthlyBuyLimit: boolean;
  onMonthlyBuyLimitChange: (next: boolean) => void;
  onDateFormatModeChange: (mode: DateFormatMode) => void;
  onColumnMappingApply: (mapping: ColumnMapping) => void;
  onBack: () => void;
  onAnalyze: () => void;
}

export function PreviewConfigPanel({
  fileName,
  parseResult,
  manifest,
  config,
  onConfigChange,
  monthlyBuyLimit,
  onMonthlyBuyLimitChange,
  onDateFormatModeChange,
  onColumnMappingApply,
  onBack,
  onAnalyze,
}: PreviewConfigPanelProps) {
  const [dateCol, setDateCol] = useState(
    parseResult.detectedMapping.date ?? parseResult.headers[0] ?? '',
  );
  const [symbolCol, setSymbolCol] = useState(
    parseResult.detectedMapping.symbol ?? parseResult.headers[1] ?? parseResult.headers[0] ?? '',
  );
  const [mcapCol, setMcapCol] = useState(parseResult.detectedMapping.marketcapname ?? '');
  const [sectorCol, setSectorCol] = useState(parseResult.detectedMapping.sector ?? '');

  const stats = useMemo(() => {
    const validRows = parseResult.rows.filter((r) => !r.parseError && r.date && r.symbol);
    const invalidCount = parseResult.rows.length - validRows.length;
    const uniqueSymbols = new Set<string>();
    let minDate: string | null = null;
    let maxDate: string | null = null;
    const aliasedSymbols = new Map<string, string>();

    for (const r of validRows) {
      uniqueSymbols.add(r.symbol);
      if (r.date) {
        if (!minDate || r.date < minDate) minDate = r.date;
        if (!maxDate || r.date > maxDate) maxDate = r.date;
      }
      if (r.aliasNote && r.rawSymbol) {
        aliasedSymbols.set(r.rawSymbol.toUpperCase(), r.symbol);
      }
    }

    const manifestSet = manifest ? new Set(manifest.symbols) : null;
    const missingFromManifest: string[] = [];
    if (manifestSet) {
      for (const sym of uniqueSymbols) {
        if (!manifestSet.has(sym)) {
          missingFromManifest.push(sym);
        }
      }
    }

    return {
      totalRows: parseResult.rows.length,
      validCount: validRows.length,
      invalidCount,
      uniqueCount: uniqueSymbols.size,
      minDate,
      maxDate,
      aliasedSymbols,
      missingFromManifest: missingFromManifest.sort(),
    };
  }, [parseResult.rows, manifest]);

  const isTargetValid = Number.isFinite(config.targetPct) && config.targetPct >= 0.1 && config.targetPct <= 500;
  const isStoplossValid =
    Number.isFinite(config.stoplossPct) && config.stoplossPct >= 0.1 && config.stoplossPct <= 99.9;
  const canAnalyze = !parseResult.needsColumnMapping && stats.totalRows > 0 && isTargetValid && isStoplossValid;

  const previewRows = parseResult.rows.slice(0, 8);

  return (
    <div className="space-y-6">
      {/* Top file summary header */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Change File
            </button>
            <span className="text-slate-300">|</span>
            <span className="truncate text-sm font-semibold text-slate-900">{fileName}</span>
          </div>

          {!parseResult.needsColumnMapping && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-800">
                {stats.totalRows.toLocaleString('en-IN')} rows
              </span>
              <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-1 font-medium text-indigo-800">
                {stats.uniqueCount.toLocaleString('en-IN')} unique NSE stocks
              </span>
              {stats.minDate && stats.maxDate && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
                  <Calendar className="h-3.5 w-3.5 text-slate-500" />
                  {formatHumanDate(stats.minDate)} to {formatHumanDate(stats.maxDate)}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Date Format Mode Toggle */}
        {!parseResult.needsColumnMapping && (
          <div className="flex items-center gap-2 self-start sm:self-center">
            <span className="text-xs font-medium text-slate-500">Date Format:</span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => onDateFormatModeChange('DMY')}
                className={`cursor-pointer rounded-md px-2.5 py-1 font-medium transition ${
                  parseResult.dateFormatMode === 'DMY'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                DD/MM/YYYY
              </button>
              <button
                type="button"
                onClick={() => onDateFormatModeChange('MDY')}
                className={`cursor-pointer rounded-md px-2.5 py-1 font-medium transition ${
                  parseResult.dateFormatMode === 'MDY'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                MM/DD/YYYY
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Fallback 2-Dropdown Column Mapper */}
      {parseResult.needsColumnMapping && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <SlidersHorizontal className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div className="flex-1">
              <h3 className="text-base font-semibold text-amber-950">
                Match Your Spreadsheet Columns
              </h3>
              <p className="mt-1 text-sm text-amber-900">
                We couldn&apos;t automatically find the <strong>Date</strong> or{' '}
                <strong>Symbol</strong> column headers. Select which columns in your file match
                each field below.
              </p>

              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-800">
                    Signal Date Column <span className="text-rose-600">*</span>
                  </span>
                  <select
                    value={dateCol}
                    onChange={(e) => setDateCol(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-indigo-500 focus:outline-none"
                  >
                    {parseResult.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-800">
                    Stock Symbol Column <span className="text-rose-600">*</span>
                  </span>
                  <select
                    value={symbolCol}
                    onChange={(e) => setSymbolCol(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-indigo-500 focus:outline-none"
                  >
                    {parseResult.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-800">
                    Market Cap (Optional)
                  </span>
                  <select
                    value={mcapCol}
                    onChange={(e) => setMcapCol(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">None</option>
                    {parseResult.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-800">Sector (Optional)</span>
                  <select
                    value={sectorCol}
                    onChange={(e) => setSectorCol(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">None</option>
                    {parseResult.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <button
                type="button"
                disabled={!dateCol || !symbolCol}
                onClick={() =>
                  onColumnMappingApply({
                    date: dateCol,
                    symbol: symbolCol,
                    marketcapname: mcapCol || undefined,
                    sector: sectorCol || undefined,
                  })
                }
                className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-amber-800 disabled:opacity-50"
              >
                Apply Column Mapping
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Alerts & Pre-Flight Warnings */}
      {!parseResult.needsColumnMapping && (
        <div className="space-y-3">
          {parseResult.suspectedUsDateFormat && parseResult.dateFormatMode === 'DMY' && (
            <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <span className="font-semibold">Possible US-format dates detected (MM/DD/YYYY).</span>{' '}
                  Some rows look like Excel saved them in US month-first format. Check the preview
                  dates below or switch to MM/DD/YYYY in one click.
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDateFormatModeChange('MDY')}
                className="shrink-0 cursor-pointer rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-800"
              >
                Switch to MM/DD/YYYY
              </button>
            </div>
          )}

          {parseResult.largeFileWarning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <span>
                Large file detected ({stats.totalRows.toLocaleString('en-IN')} rows). Initial price
                loading may take a few seconds if many unique symbols are uncached.
              </span>
            </div>
          )}

          {parseResult.hasDuplicateSignals && (
            <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <span>
                Found <strong>{parseResult.duplicateSignalCount}</strong> duplicate (date, symbol)
                entries.{' '}
                {monthlyBuyLimit
                  ? 'At most one row of each will be bought; the rest will be marked Skipped.'
                  : 'Each CSV row will be evaluated independently as its own trade while prices are downloaded only once per unique stock.'}
              </span>
            </div>
          )}

          {stats.invalidCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                <strong>{stats.invalidCount}</strong> row(s) have invalid dates or missing symbols.
                They will be isolated in the <strong>Errors &amp; Warnings</strong> tab without
                affecting your valid trades.
              </span>
            </div>
          )}

          {stats.missingFromManifest.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                <strong>{stats.missingFromManifest.length}</strong> stock(s) are not in the current
                NSE EOD dataset (delisted, merged, or brand-new IPO) and will be marked{' '}
                <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">SYMBOL_NOT_FOUND</code>:{' '}
                {stats.missingFromManifest.slice(0, 8).join(', ')}
                {stats.missingFromManifest.length > 8
                  ? ` +${stats.missingFromManifest.length - 8} more`
                  : ''}
                .
              </span>
            </div>
          )}

          {stats.aliasedSymbols.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-2.5 text-xs text-indigo-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600" />
              <span className="font-medium">NSE ticker renames applied automatically:</span>
              {Array.from(stats.aliasedSymbols.entries()).map(([oldSym, newSym]) => (
                <span
                  key={oldSym}
                  className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200"
                >
                  {oldSym} → {newSym}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Target & Stoploss Config + Analyze CTA */}
      {!parseResult.needsColumnMapping && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Configure Target &amp; Stoploss Levels
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Long-only entry at each signal date&apos;s NSE closing price. You can tweak these
                  percentages live on the results screen with instant recalculation.
                </p>
              </div>

              <div className="flex flex-wrap items-end gap-4">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Target % (0.1–500)</span>
                  <div className="relative mt-1 w-36">
                    <input
                      type="number"
                      min={0.1}
                      max={500}
                      step={0.5}
                      value={Number.isNaN(config.targetPct) ? '' : config.targetPct}
                      onChange={(e) =>
                        onConfigChange({
                          ...config,
                          targetPct: e.target.value === '' ? Number.NaN : Number(e.target.value),
                        })
                      }
                      className={`block w-full rounded-lg border px-3 py-2 pr-8 text-sm font-semibold text-slate-900 shadow-xs focus:outline-none ${
                        isTargetValid
                          ? 'border-slate-300 focus:border-emerald-500'
                          : 'border-rose-400 bg-rose-50'
                      }`}
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-slate-400">
                      %
                    </span>
                  </div>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">
                    Stoploss % (0.1–99.9)
                  </span>
                  <div className="relative mt-1 w-36">
                    <input
                      type="number"
                      min={0.1}
                      max={99.9}
                      step={0.5}
                      value={Number.isNaN(config.stoplossPct) ? '' : config.stoplossPct}
                      onChange={(e) =>
                        onConfigChange({
                          ...config,
                          stoplossPct: e.target.value === '' ? Number.NaN : Number(e.target.value),
                        })
                      }
                      className={`block w-full rounded-lg border px-3 py-2 pr-8 text-sm font-semibold text-slate-900 shadow-xs focus:outline-none ${
                        isStoplossValid
                          ? 'border-slate-300 focus:border-rose-500'
                          : 'border-rose-400 bg-rose-50'
                      }`}
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-slate-400">
                      %
                    </span>
                  </div>
                </label>

                <div className="flex flex-wrap items-center gap-1.5 pb-1">
                  <span className="mr-1 text-xs font-medium text-slate-500">Presets:</span>
                  {PRESET_CONFIGS.map((preset) => {
                    const active =
                      config.targetPct === preset.targetPct &&
                      config.stoplossPct === preset.stoplossPct;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          onConfigChange({
                            targetPct: preset.targetPct,
                            stoplossPct: preset.stoplossPct,
                          })
                        }
                        className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition ${
                          active
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <MonthlyBuyLimitCheckbox
                checked={monthlyBuyLimit}
                onChange={onMonthlyBuyLimitChange}
              />
            </div>

            <button
              type="button"
              disabled={!canAnalyze}
              onClick={onAnalyze}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-4 w-4 fill-current" />
              Analyze Backtest
            </button>
          </div>
        </div>
      )}

      {/* First 8 Parsed Rows Visual Date Verification Preview */}
      {!parseResult.needsColumnMapping && previewRows.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Pre-Run Verification Preview (First {previewRows.length} of{' '}
                {stats.totalRows.toLocaleString('en-IN')} rows)
              </h3>
              <p className="text-xs text-slate-500">
                Confirm the dates below look right (e.g., 04 Jul 2025) before running the backtest.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50/70 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-2.5">Row #</th>
                  <th className="px-4 py-2.5">Raw Date</th>
                  <th className="px-4 py-2.5">Parsed Date</th>
                  <th className="px-4 py-2.5">Symbol</th>
                  <th className="px-4 py-2.5">Market Cap</th>
                  <th className="px-4 py-2.5">Sector</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {previewRows.map((row) => (
                  <tr key={row.rowNumber} className={row.parseError ? 'bg-rose-50/50' : ''}>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{row.rowNumber}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{row.rawDate || '—'}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {row.date ? (
                        formatHumanDate(row.date)
                      ) : (
                        <span className="text-rose-600">{row.parseError ?? 'Invalid date'}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-900">
                          {row.symbol || <span className="text-rose-600">Missing</span>}
                        </span>
                        {row.aliasNote && (
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                            from {row.rawSymbol}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{row.marketCap || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-600">{row.sector || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
