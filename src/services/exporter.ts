import { ERROR_TRADE_STATUSES } from '../engine/aggregator';
import { getTodayIst } from '../engine/dateParser';
import type {
  BacktestConfig,
  DataManifest,
  OverallSummary,
  StockSummary,
  TradeResult,
} from '../engine/types';

export interface ExportReportInput {
  fileName: string;
  config: BacktestConfig;
  manifest: DataManifest | null;
  overall: OverallSummary;
  stockSummaries: readonly StockSummary[];
  trades: readonly TradeResult[];
  generatedAt?: Date;
  monthlyBuyLimit?: boolean;
}

const UTF8_BOM = '\uFEFF';
const IST_OFFSET_MS = 330 * 60_000;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function formatIstTimestamp(date: Date = new Date()): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return `${ist.getUTCFullYear()}-${pad2(ist.getUTCMonth() + 1)}-${pad2(ist.getUTCDate())} ${pad2(ist.getUTCHours())}:${pad2(ist.getUTCMinutes())} IST`;
}

export function buildExportFilename(
  config: BacktestConfig,
  suffix: 'report' | 'stock-summary' | 'trade-details',
  ext: 'xlsx' | 'csv',
  date: Date = new Date(),
  monthlyBuyLimit = false,
): string {
  const dateStamp = getTodayIst(date);
  const t = String(config.targetPct).replace(/\./g, '_');
  const sl = String(config.stoplossPct).replace(/\./g, '_');
  const limit = monthlyBuyLimit ? '-once-a-month' : '';
  if (suffix === 'report') {
    return `chartink-backtest-T${t}-SL${sl}${limit}-${dateStamp}.${ext}`;
  }
  return `chartink-backtest-${suffix}-T${t}-SL${sl}${limit}-${dateStamp}.${ext}`;
}

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatNum(value: number | null, decimals: number): string {
  if (value === null || !Number.isFinite(value)) return '';
  return value.toFixed(decimals);
}

function toCsvLines(headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  const lines: string[] = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return `${UTF8_BOM}${lines.join('\r\n')}\r\n`;
}

export const STOCK_SUMMARY_HEADERS = [
  'Symbol',
  'Yahoo Symbol',
  'Sector',
  'Market Cap',
  'Total Signals',
  'Target Hit',
  'Stoploss Hit',
  'Ambiguous (Both Hit)',
  'Open',
  'Errors',
  'Win Rate (%)',
  'Avg Days to Target',
  'Avg Days to Stoploss',
  'Avg Days to Hit',
] as const;

export const TRADE_DETAILS_HEADERS = [
  'Row #',
  'Entry Date',
  'Raw Symbol',
  'Normalized Symbol',
  'Market Cap',
  'Sector',
  'Entry Close (₹)',
  'Target Price (₹)',
  'Stoploss Price (₹)',
  'Status',
  'Hit Date',
  'Trading Days Held',
  'Calendar Days Held',
  'Exit / Current Price (₹)',
  'Return (%)',
  'Gap Open Flag',
  'Notes',
] as const;

export const ERRORS_WARNINGS_HEADERS = [
  'Type',
  'Row #',
  'Entry Date',
  'Raw Symbol',
  'Normalized Symbol',
  'Status / Category',
  'Details',
] as const;

/** The Skipped column goes last, and only when the monthly buy limit is on. */
function stockSummaryHeaders(monthlyBuyLimit: boolean): string[] {
  return monthlyBuyLimit ? [...STOCK_SUMMARY_HEADERS, 'Skipped'] : [...STOCK_SUMMARY_HEADERS];
}

export function buildStockSummaryCsv(
  stockSummaries: readonly StockSummary[],
  monthlyBuyLimit = false,
): string {
  const rows = stockSummaries.map((s) => [
    s.symbol,
    s.yahooSymbol,
    s.sector,
    s.marketCap,
    s.totalSignals,
    s.targetHit,
    s.stoplossHit,
    s.ambiguous,
    s.open,
    s.errors,
    formatNum(s.winRatePct, 2),
    formatNum(s.avgDaysToTarget, 1),
    formatNum(s.avgDaysToStoploss, 1),
    formatNum(s.avgDaysToHit, 1),
    ...(monthlyBuyLimit ? [s.skipped] : []),
  ]);
  return toCsvLines(stockSummaryHeaders(monthlyBuyLimit), rows);
}

export function buildTradeDetailsCsv(trades: readonly TradeResult[]): string {
  const rows = trades.map((t) => [
    t.rowNumber,
    t.entryDate ?? t.rawDate,
    t.rawSymbol,
    t.symbol,
    t.marketCap,
    t.sector,
    formatNum(t.entryClose, 2),
    formatNum(t.targetPrice, 2),
    formatNum(t.stoplossPrice, 2),
    t.status,
    t.hitDate ?? '',
    t.tradingDaysHeld ?? '',
    t.calendarDaysHeld ?? '',
    formatNum(t.exitOrCurrentPrice, 2),
    formatNum(t.returnPct, 2),
    t.gapFlag ? 'TRUE' : 'FALSE',
    t.notes,
  ]);
  return toCsvLines(TRADE_DETAILS_HEADERS, rows);
}

function autoFitWorksheetColumns(
  sheet: import('exceljs').Worksheet,
  minWidth = 10,
  maxWidth = 48,
): void {
  sheet.columns.forEach((column) => {
    if (!column) return;
    let longest = minWidth;
    column.eachCell?.({ includeEmpty: true }, (cell) => {
      const val = cell.value;
      const text =
        val === null || val === undefined
          ? ''
          : typeof val === 'object' && 'richText' in val
            ? val.richText.map((r) => r.text).join('')
            : String(val);
      if (text.length + 3 > longest) {
        longest = text.length + 3;
      }
    });
    column.width = Math.min(maxWidth, Math.max(minWidth, longest));
  });
}

function styleHeaderRow(row: import('exceljs').Row): void {
  row.font = { bold: true, color: { argb: 'FF0F172A' } };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF1F5F9' },
  };
  row.alignment = { vertical: 'middle' };
  row.height = 22;
}

/**
 * Generates a formatted 4-sheet .xlsx workbook using lazy-loaded ExcelJS.
 * Dynamic import keeps ExcelJS completely outside the initial SPA bundle.
 */
export async function buildExcelWorkbookBuffer(input: ExportReportInput): Promise<Uint8Array> {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;
  const workbook = new ExcelJS.Workbook();
  const generatedAt = input.generatedAt ?? new Date();
  const monthlyBuyLimit = input.monthlyBuyLimit ?? false;

  workbook.creator = 'Chartink Backtest Analyzer';
  workbook.created = generatedAt;

  // Sheet 1: Overview
  const overviewSheet = workbook.addWorksheet('Overview', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  overviewSheet.addRow(['Metric / Field', 'Value', 'Notes / Definition']);
  styleHeaderRow(overviewSheet.getRow(1));

  const overviewRows: Array<[string, string | number | null, string]> = [
    ['Source File', input.fileName, 'Uploaded Chartink CSV / Excel filename'],
    ['Generated Timestamp (IST)', formatIstTimestamp(generatedAt), 'Local browser export timestamp'],
    [
      'NSE EOD Data Cutoff',
      input.manifest
        ? `${input.manifest.updatedAtIst} (Last Trading Date: ${input.manifest.lastTradingDate})`
        : 'N/A',
      'Split-adjusted daily NSE OHLC EOD dataset cutoff',
    ],
    ['Target (%)', input.config.targetPct, 'Long target above entry Close: Entry Close × (1 + Target% / 100)'],
    ['Stoploss (%)', input.config.stoplossPct, 'Long stoploss below entry Close: Entry Close × (1 - Stoploss% / 100)'],
    ...(monthlyBuyLimit
      ? [
          [
            'Buy Limit',
            'Each stock once a month',
            'After a buy, signals for the same stock are skipped until the same date next month',
          ] satisfies [string, string, string],
        ]
      : []),
    [
      'Evaluation Basis',
      'Long-Only at Entry Close (Intraday High/Low Triggers)',
      'Scans strictly subsequent NSE trading days (d > entryDate) with 1e-9 precision tolerance',
    ],
    ['', '', ''],
    ['Total Signals', input.overall.totalSignals, 'All non-empty rows from the uploaded file'],
    ['Valid Trades', input.overall.validTrades, 'Target Hit + Stoploss Hit + Ambiguous + Open'],
    ['Unique Stocks', input.overall.uniqueStocks, 'Unique normalized NSE symbols'],
    ['Target Hit', input.overall.targetHit, 'High reached Target before Low hit Stoploss'],
    ['Stoploss Hit', input.overall.stoplossHit, 'Low reached Stoploss before High hit Target'],
    ['Ambiguous (Both Hit)', input.overall.ambiguous, 'Both Target and Stoploss breached on the exact same trading day'],
    ['Open', input.overall.open, 'Neither Target nor Stoploss hit through latest EOD bar'],
    ['Errors', input.overall.errors, 'NON_TRADING_DATE, FUTURE_DATE, SYMBOL_NOT_FOUND, DATA_ERROR, INVALID_ROW'],
    ...(monthlyBuyLimit
      ? [
          [
            'Skipped',
            input.overall.skipped,
            'Signals not bought because of the monthly buy limit (excluded from Valid Trades)',
          ] satisfies [string, number, string],
        ]
      : []),
    ['Resolved Trades', input.overall.resolvedTrades, 'Target Hit + Stoploss Hit (Win Rate denominator)'],
    [
      'Win Rate (%)',
      input.overall.winRatePct !== null ? Number(input.overall.winRatePct.toFixed(2)) : null,
      'Target Hit ÷ (Target Hit + Stoploss Hit) × 100 (excludes Ambiguous, Open, Errors)',
    ],
    [
      'Avg Days to Target',
      input.overall.avgDaysToTarget !== null ? Number(input.overall.avgDaysToTarget.toFixed(1)) : null,
      'Mean NSE trading days held for TARGET_HIT trades',
    ],
    [
      'Avg Days to Stoploss',
      input.overall.avgDaysToStoploss !== null ? Number(input.overall.avgDaysToStoploss.toFixed(1)) : null,
      'Mean NSE trading days held for STOPLOSS_HIT trades',
    ],
    [
      'Avg Days to Hit',
      input.overall.avgDaysToHit !== null ? Number(input.overall.avgDaysToHit.toFixed(1)) : null,
      'Mean NSE trading days held across all resolved (Target + Stoploss) trades',
    ],
    [
      'Theoretical Expectancy (%)',
      input.overall.theoreticalExpectancyPct !== null
        ? Number(input.overall.theoreticalExpectancyPct.toFixed(2))
        : null,
      '(Win Rate × Target%) - (Loss Rate × Stoploss%) ignoring brokerage/slippage/gaps',
    ],
  ];

  for (const rowVals of overviewRows) {
    const row = overviewSheet.addRow(rowVals);
    if (rowVals[0] === 'Total Signals' || rowVals[0] === 'Win Rate (%)') {
      row.getCell(1).font = { bold: true };
      row.getCell(2).font = { bold: true };
    }
  }
  autoFitWorksheetColumns(overviewSheet, 14, 62);

  // Sheet 2: Stock Summary
  const stockSheet = workbook.addWorksheet('Stock Summary', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  stockSheet.addRow(stockSummaryHeaders(monthlyBuyLimit));
  styleHeaderRow(stockSheet.getRow(1));

  for (const s of input.stockSummaries) {
    const row = stockSheet.addRow([
      s.symbol,
      s.yahooSymbol,
      s.sector,
      s.marketCap,
      s.totalSignals,
      s.targetHit,
      s.stoplossHit,
      s.ambiguous,
      s.open,
      s.errors,
      s.winRatePct,
      s.avgDaysToTarget,
      s.avgDaysToStoploss,
      s.avgDaysToHit,
      ...(monthlyBuyLimit ? [s.skipped] : []),
    ]);
    for (const colIdx of [5, 6, 7, 8, 9, 10]) {
      row.getCell(colIdx).numFmt = '#,##0';
    }
    if (s.winRatePct !== null) row.getCell(11).numFmt = '0.00';
    if (s.avgDaysToTarget !== null) row.getCell(12).numFmt = '0.0';
    if (s.avgDaysToStoploss !== null) row.getCell(13).numFmt = '0.0';
    if (s.avgDaysToHit !== null) row.getCell(14).numFmt = '0.0';
  }
  autoFitWorksheetColumns(stockSheet, 12, 36);

  // Sheet 3: Trade Details
  const tradeSheet = workbook.addWorksheet('Trade Details', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  tradeSheet.addRow([...TRADE_DETAILS_HEADERS]);
  styleHeaderRow(tradeSheet.getRow(1));

  for (const t of input.trades) {
    const row = tradeSheet.addRow([
      t.rowNumber,
      t.entryDate ?? t.rawDate,
      t.rawSymbol,
      t.symbol,
      t.marketCap,
      t.sector,
      t.entryClose,
      t.targetPrice,
      t.stoplossPrice,
      t.status,
      t.hitDate ?? '',
      t.tradingDaysHeld,
      t.calendarDaysHeld,
      t.exitOrCurrentPrice,
      t.returnPct,
      t.gapFlag,
      t.notes,
    ]);
    for (const colIdx of [7, 8, 9, 14]) {
      if (row.getCell(colIdx).value !== null) {
        row.getCell(colIdx).numFmt = '₹#,##0.00';
      }
    }
    if (t.returnPct !== null) row.getCell(15).numFmt = '0.00';
    if (t.tradingDaysHeld !== null) row.getCell(12).numFmt = '#,##0';
    if (t.calendarDaysHeld !== null) row.getCell(13).numFmt = '#,##0';
  }
  autoFitWorksheetColumns(tradeSheet, 11, 44);

  // Sheet 4: Errors & Warnings
  const errorsSheet = workbook.addWorksheet('Errors & Warnings', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  errorsSheet.addRow([...ERRORS_WARNINGS_HEADERS]);
  styleHeaderRow(errorsSheet.getRow(1));

  for (const t of input.trades) {
    if (ERROR_TRADE_STATUSES.has(t.status)) {
      errorsSheet.addRow([
        'Error',
        t.rowNumber,
        t.entryDate ?? t.rawDate,
        t.rawSymbol,
        t.symbol,
        t.status,
        t.notes,
      ]);
    }
  }

  // Record distinct applied NSE symbol alias mappings
  const seenAliases = new Set<string>();
  for (const t of input.trades) {
    if (t.rawSymbol && t.symbol && t.rawSymbol.toUpperCase() !== t.symbol.toUpperCase()) {
      const key = `${t.rawSymbol.toUpperCase()}->${t.symbol.toUpperCase()}`;
      if (!seenAliases.has(key)) {
        seenAliases.add(key);
        errorsSheet.addRow([
          'Alias Mapping',
          t.rowNumber,
          t.entryDate ?? t.rawDate,
          t.rawSymbol,
          t.symbol,
          'SYMBOL_ALIASED',
          `Mapped ${t.rawSymbol.toUpperCase()} -> ${t.symbol} (${t.yahooSymbol})`,
        ]);
      }
    }
  }
  autoFitWorksheetColumns(errorsSheet, 12, 54);

  const rawBuffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(rawBuffer as ArrayBuffer);
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadStockSummaryCsv(
  stockSummaries: readonly StockSummary[],
  config: BacktestConfig,
  monthlyBuyLimit = false,
): void {
  const csv = buildStockSummaryCsv(stockSummaries, monthlyBuyLimit);
  const filename = buildExportFilename(config, 'stock-summary', 'csv', undefined, monthlyBuyLimit);
  triggerBrowserDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), filename);
}

export function downloadTradeDetailsCsv(
  trades: readonly TradeResult[],
  config: BacktestConfig,
  monthlyBuyLimit = false,
): void {
  const csv = buildTradeDetailsCsv(trades);
  const filename = buildExportFilename(config, 'trade-details', 'csv', undefined, monthlyBuyLimit);
  triggerBrowserDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), filename);
}

export async function downloadExcelReport(input: ExportReportInput): Promise<void> {
  const bytes = await buildExcelWorkbookBuffer(input);
  const filename = buildExportFilename(
    input.config,
    'report',
    'xlsx',
    input.generatedAt,
    input.monthlyBuyLimit,
  );
  const arrayBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  triggerBrowserDownload(
    new Blob([arrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename,
  );
}
