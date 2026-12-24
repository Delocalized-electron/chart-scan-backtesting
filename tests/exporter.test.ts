import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type {
  BacktestConfig,
  DataManifest,
  OverallSummary,
  StockSummary,
  TradeResult,
} from '../src/engine/types';
import {
  buildExcelWorkbookBuffer,
  buildExportFilename,
  buildStockSummaryCsv,
  buildTradeDetailsCsv,
  escapeCsvCell,
  STOCK_SUMMARY_HEADERS,
  TRADE_DETAILS_HEADERS,
} from '../src/services/exporter';

const CONFIG: BacktestConfig = { targetPct: 5, stoplossPct: 5 };

const MANIFEST: DataManifest = {
  schemaVersion: 1,
  dataVersion: '2026-12-22T11:15:00Z',
  updatedAtIst: '2026-12-22 16:45 IST',
  lastTradingDate: '2026-12-22',
  lookbackYears: 5,
  symbolCount: 2,
  aliases: { ZOMATO: 'ETERNAL' },
  slugOverrides: {},
  symbols: ['RELIANCE', 'ETERNAL'],
};

const TRADES: TradeResult[] = [
  {
    rowNumber: 2,
    entryDate: '2025-07-04',
    rawDate: '04-07-2025',
    rawSymbol: 'ZOMATO',
    symbol: 'ETERNAL',
    yahooSymbol: 'ETERNAL.NS',
    marketCap: 'Large Cap',
    sector: 'Consumer Services, "Digital"',
    entryClose: 262,
    targetPrice: 275.1,
    stoplossPrice: 248.9,
    status: 'TARGET_HIT',
    hitDate: '2025-07-08',
    tradingDaysHeld: 2,
    calendarDaysHeld: 4,
    exitOrCurrentPrice: 275.1,
    returnPct: 5,
    gapFlag: true,
    notes: 'Mapped ZOMATO -> ETERNAL; Gap open at ₹279.00 (+6.49%)',
  },
  {
    rowNumber: 3,
    entryDate: '2025-07-05',
    rawDate: '05-07-2025',
    rawSymbol: 'RELIANCE',
    symbol: 'RELIANCE',
    yahooSymbol: 'RELIANCE.NS',
    marketCap: 'Large Cap',
    sector: 'Oil Gas & Consumable Fuels',
    entryClose: null,
    targetPrice: null,
    stoplossPrice: null,
    status: 'NON_TRADING_DATE',
    hitDate: null,
    tradingDaysHeld: null,
    calendarDaysHeld: null,
    exitOrCurrentPrice: null,
    returnPct: null,
    gapFlag: false,
    notes: 'Market closed (weekend/holiday) on 2025-07-05.',
  },
];

const STOCK_SUMMARIES: StockSummary[] = [
  {
    symbol: 'ETERNAL',
    yahooSymbol: 'ETERNAL.NS',
    sector: 'Consumer Services, "Digital"',
    marketCap: 'Large Cap',
    totalSignals: 1,
    targetHit: 1,
    stoplossHit: 0,
    ambiguous: 0,
    open: 0,
    errors: 0,
    skipped: 0,
    resolvedTrades: 1,
    winRatePct: 100,
    avgDaysToTarget: 2,
    avgDaysToStoploss: null,
    avgDaysToHit: 2,
    theoreticalExpectancyPct: 5,
  },
  {
    symbol: 'RELIANCE',
    yahooSymbol: 'RELIANCE.NS',
    sector: 'Oil Gas & Consumable Fuels',
    marketCap: 'Large Cap',
    totalSignals: 1,
    targetHit: 0,
    stoplossHit: 0,
    ambiguous: 0,
    open: 0,
    errors: 1,
    skipped: 0,
    resolvedTrades: 0,
    winRatePct: null,
    avgDaysToTarget: null,
    avgDaysToStoploss: null,
    avgDaysToHit: null,
    theoreticalExpectancyPct: null,
  },
];

const OVERALL: OverallSummary = {
  totalSignals: 2,
  validTrades: 1,
  uniqueStocks: 2,
  targetHit: 1,
  stoplossHit: 0,
  ambiguous: 0,
  open: 0,
  errors: 1,
  skipped: 0,
  resolvedTrades: 1,
  winRatePct: 100,
  avgDaysToTarget: 2,
  avgDaysToStoploss: null,
  avgDaysToHit: 2,
  theoreticalExpectancyPct: 5,
};

describe('exporter', () => {
  it('formats filenames with Target/SL parameters and IST date', () => {
    const fixedDate = new Date('2026-12-22T10:00:00Z');
    expect(buildExportFilename({ targetPct: 5, stoplossPct: 5 }, 'report', 'xlsx', fixedDate)).toBe(
      'chartink-backtest-T5-SL5-2026-12-22.xlsx',
    );
    expect(
      buildExportFilename({ targetPct: 7.5, stoplossPct: 3 }, 'stock-summary', 'csv', fixedDate),
    ).toBe('chartink-backtest-stock-summary-T7_5-SL3-2026-12-22.csv');
  });

  it('produces UTF-8 BOM CSV files with proper RFC-4180 quoting and exact spec columns', () => {
    expect(escapeCsvCell('A, "B"')).toBe('"A, ""B"""');

    const stockCsv = buildStockSummaryCsv(STOCK_SUMMARIES);
    expect(stockCsv.charCodeAt(0)).toBe(0xfeff);
    const stockLines = stockCsv.slice(1).trim().split('\r\n');
    expect(stockLines).toHaveLength(3);
    expect(stockLines[0]).toBe(STOCK_SUMMARY_HEADERS.join(','));
    expect(stockLines[1]).toContain('"Consumer Services, ""Digital"""');
    expect(stockLines[1]).toContain('100.00');

    const tradeCsv = buildTradeDetailsCsv(TRADES);
    expect(tradeCsv.charCodeAt(0)).toBe(0xfeff);
    const tradeLines = tradeCsv.slice(1).trim().split('\r\n');
    expect(tradeLines).toHaveLength(3);
    expect(tradeLines[0]).toBe(TRADE_DETAILS_HEADERS.join(','));
    expect(tradeLines[1]).toContain('TARGET_HIT');
    expect(tradeLines[1]).toContain('TRUE');
    expect(tradeLines[2]).toContain('NON_TRADING_DATE');
  });

  it('generates a valid 4-sheet Excel workbook with frozen headers, KPIs, trades, errors, and aliases', async () => {
    const bytes = await buildExcelWorkbookBuffer({
      fileName: 'sampleChartink.csv',
      config: CONFIG,
      manifest: MANIFEST,
      overall: OVERALL,
      stockSummaries: STOCK_SUMMARIES,
      trades: TRADES,
      generatedAt: new Date('2026-12-22T11:30:00Z'),
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      'Overview',
      'Stock Summary',
      'Trade Details',
      'Errors & Warnings',
    ]);

    const overview = wb.getWorksheet('Overview')!;
    expect(overview.views[0]?.state).toBe('frozen');
    expect(overview.getRow(2).getCell(2).value).toBe('sampleChartink.csv');
    expect(String(overview.getRow(4).getCell(2).value)).toContain('2026-12-22 16:45 IST');

    const stockSheet = wb.getWorksheet('Stock Summary')!;
    expect(stockSheet.rowCount).toBe(3); // 1 header + 2 stocks
    const stockHeaderValues = stockSheet.getRow(1).values;
    expect(Array.isArray(stockHeaderValues) ? stockHeaderValues.slice(1) : []).toEqual([
      ...STOCK_SUMMARY_HEADERS,
    ]);
    expect(stockSheet.getRow(2).getCell(1).value).toBe('ETERNAL');
    expect(stockSheet.getRow(2).getCell(11).value).toBe(100);

    const tradeSheet = wb.getWorksheet('Trade Details')!;
    expect(tradeSheet.rowCount).toBe(3); // 1 header + 2 trades
    const tradeHeaderValues = tradeSheet.getRow(1).values;
    expect(Array.isArray(tradeHeaderValues) ? tradeHeaderValues.slice(1) : []).toEqual([
      ...TRADE_DETAILS_HEADERS,
    ]);
    expect(tradeSheet.getRow(2).getCell(10).value).toBe('TARGET_HIT');
    expect(tradeSheet.getRow(2).getCell(16).value).toBe(true);

    const errorsSheet = wb.getWorksheet('Errors & Warnings')!;
    expect(errorsSheet.rowCount).toBe(3); // 1 header + 1 error row + 1 alias mapping row
    expect(errorsSheet.getRow(2).getCell(1).value).toBe('Error');
    expect(errorsSheet.getRow(2).getCell(6).value).toBe('NON_TRADING_DATE');
    expect(errorsSheet.getRow(3).getCell(1).value).toBe('Alias Mapping');
    expect(errorsSheet.getRow(3).getCell(4).value).toBe('ZOMATO');
    expect(errorsSheet.getRow(3).getCell(5).value).toBe('ETERNAL');
  });

  it('adds the monthly buy limit to exports only when it is on', async () => {
    const date = new Date('2026-12-22T11:30:00Z');
    expect(buildExportFilename(CONFIG, 'report', 'xlsx', date, true)).toBe(
      'chartink-backtest-T5-SL5-once-a-month-2026-12-22.xlsx',
    );

    const summaries = [{ ...STOCK_SUMMARIES[0], skipped: 3 }];
    const lines = buildStockSummaryCsv(summaries, true).slice(1).trim().split('\r\n');
    expect(lines[0]).toBe([...STOCK_SUMMARY_HEADERS, 'Skipped'].join(','));
    expect(lines[1].endsWith(',3')).toBe(true);

    const overviewFor = async (monthlyBuyLimit: boolean) => {
      const bytes = await buildExcelWorkbookBuffer({
        fileName: 'sampleChartink.csv',
        config: CONFIG,
        manifest: MANIFEST,
        overall: { ...OVERALL, skipped: 3 },
        stockSummaries: summaries,
        trades: TRADES,
        generatedAt: date,
        monthlyBuyLimit,
      });
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      const values = new Map<unknown, unknown>();
      wb.getWorksheet('Overview')!.eachRow((r) => values.set(r.getCell(1).value, r.getCell(2).value));
      return { values, lastHeader: wb.getWorksheet('Stock Summary')!.getRow(1).getCell(15).value };
    };

    const on = await overviewFor(true);
    expect(on.values.get('Buy Limit')).toBe('Each stock once a month');
    expect(on.values.get('Skipped')).toBe(3);
    expect(on.lastHeader).toBe('Skipped');

    const off = await overviewFor(false);
    expect(off.values.has('Buy Limit')).toBe(false);
    expect(off.values.has('Skipped')).toBe(false);
    expect(off.lastHeader).toBeNull();
  });
});
