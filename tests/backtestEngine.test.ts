import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  decodeOhlcFile,
  evaluateTrade,
  runBacktest,
} from '../src/engine/backtestEngine';
import { parseCsvText } from '../src/engine/fileParser';
import type {
  BacktestConfig,
  OhlcCandle,
  OhlcFilePayload,
  ParsedSignalRow,
} from '../src/engine/types';

function makeRow(overrides: Partial<ParsedSignalRow> = {}): ParsedSignalRow {
  const symbol = overrides.symbol ?? 'RELIANCE';
  return {
    rowNumber: overrides.rowNumber ?? 2,
    rawDate: overrides.rawDate ?? '04-07-2025',
    date: 'date' in overrides ? overrides.date! : '2025-07-04',
    rawSymbol: overrides.rawSymbol ?? symbol,
    symbol,
    yahooSymbol: overrides.yahooSymbol ?? (symbol ? `${symbol}.NS` : ''),
    fileSlug: overrides.fileSlug ?? symbol,
    marketCap: overrides.marketCap ?? 'Large Cap',
    sector: overrides.sector ?? 'Energy',
    aliasNote: overrides.aliasNote,
    parseError: overrides.parseError,
  };
}

const DEFAULT_CONFIG: BacktestConfig = { targetPct: 5, stoplossPct: 5 };
const TODAY_IST = '2025-07-25';

describe('backtestEngine', () => {
  it('1. classifies clean TARGET_HIT on day +3 (high >= target)', () => {
    const series: OhlcCandle[] = [
      { date: '2025-07-04', open: 99, high: 108, low: 92, close: 100 }, // entry day: high/low ignored
      { date: '2025-07-07', open: 100, high: 103, low: 97, close: 102 },
      { date: '2025-07-08', open: 102, high: 104.5, low: 99, close: 103 },
      { date: '2025-07-09', open: 103, high: 105.5, low: 101, close: 104 },
    ];

    const res = evaluateTrade(makeRow(), series, DEFAULT_CONFIG, { todayIst: TODAY_IST });
    expect(res.status).toBe('TARGET_HIT');
    expect(res.entryClose).toBe(100);
    expect(res.targetPrice).toBeCloseTo(105, 8);
    expect(res.stoplossPrice).toBeCloseTo(95, 8);
    expect(res.hitDate).toBe('2025-07-09');
    expect(res.tradingDaysHeld).toBe(3);
    expect(res.calendarDaysHeld).toBe(5);
    expect(res.exitOrCurrentPrice).toBeCloseTo(105, 8);
    expect(res.returnPct).toBe(5);
    expect(res.gapFlag).toBe(false);
  });

  it('2. classifies clean STOPLOSS_HIT on day +2 (low <= SL)', () => {
    const series: OhlcCandle[] = [
      { date: '2025-07-04', open: 101, high: 102, low: 90, close: 100 },
      { date: '2025-07-07', open: 99, high: 101, low: 96, close: 97 },
      { date: '2025-07-08', open: 97, high: 98, low: 94.5, close: 96 },
      { date: '2025-07-09', open: 96, high: 110, low: 95, close: 109 },
    ];

    const res = evaluateTrade(makeRow(), series, DEFAULT_CONFIG, { todayIst: TODAY_IST });
    expect(res.status).toBe('STOPLOSS_HIT');
    expect(res.hitDate).toBe('2025-07-08');
    expect(res.tradingDaysHeld).toBe(2);
    expect(res.calendarDaysHeld).toBe(4);
    expect(res.exitOrCurrentPrice).toBeCloseTo(95, 8);
    expect(res.returnPct).toBe(-5);
    expect(res.gapFlag).toBe(false);
  });

  it('3. handles exact boundary touch with floating-point precision (entry = 100.10, target = 5%)', () => {
    // In IEEE 754: 100.10 * 1.05 === 105.10500000000002, whereas bar.high is 105.105
    const series: OhlcCandle[] = [
      { date: '2025-07-04', open: 100, high: 101, low: 99, close: 100.1 },
      { date: '2025-07-07', open: 101, high: 105.105, low: 100, close: 104 },
    ];

    const res = evaluateTrade(makeRow(), series, DEFAULT_CONFIG, { todayIst: TODAY_IST });
    expect(res.status).toBe('TARGET_HIT');
    expect(res.tradingDaysHeld).toBe(1);
  });

  it('4. classifies same-day target & stoploss breach as AMBIGUOUS (even on gap open)', () => {
    const series: OhlcCandle[] = [
      { date: '2025-07-04', open: 100, high: 101, low: 99, close: 100 },
      { date: '2025-07-07', open: 107, high: 108, low: 94, close: 98 }, // gapped above target AND crashed below SL
    ];

    const res = evaluateTrade(makeRow(), series, DEFAULT_CONFIG, { todayIst: TODAY_IST });
    expect(res.status).toBe('AMBIGUOUS');
    expect(res.hitDate).toBe('2025-07-07');
    expect(res.tradingDaysHeld).toBe(1);
    expect(res.calendarDaysHeld).toBe(3);
    expect(res.exitOrCurrentPrice).toBeNull();
    expect(res.returnPct).toBeNull();
    expect(res.gapFlag).toBe(true);
    expect(res.notes).toContain('gap');
    expect(res.notes).toContain('breached both levels same day');
  });

  it('5. flags gap-up open (open >= target) as TARGET_HIT with gapFlag=true and note', () => {
    const series: OhlcCandle[] = [
      { date: '2025-07-04', open: 995, high: 1005, low: 990, close: 1000 },
      { date: '2025-07-07', open: 1082, high: 1090, low: 1060, close: 1075 },
    ];

    const res = evaluateTrade(makeRow(), series, DEFAULT_CONFIG, { todayIst: TODAY_IST });
    expect(res.status).toBe('TARGET_HIT');
    expect(res.gapFlag).toBe(true);
    expect(res.returnPct).toBe(5);
    expect(res.exitOrCurrentPrice).toBeCloseTo(1050, 8);
    expect(res.notes).toContain('Gap open');
    expect(res.notes).toContain('+8.20%');
  });

  it('6. flags gap-down open (open <= SL) as STOPLOSS_HIT with gapFlag=true and note', () => {
    const series: OhlcCandle[] = [
      { date: '2025-07-04', open: 995, high: 1005, low: 990, close: 1000 },
      { date: '2025-07-07', open: 930, high: 940, low: 920, close: 925 },
    ];

    const res = evaluateTrade(makeRow(), series, DEFAULT_CONFIG, { todayIst: TODAY_IST });
    expect(res.status).toBe('STOPLOSS_HIT');
    expect(res.gapFlag).toBe(true);
    expect(res.returnPct).toBe(-5);
    expect(res.exitOrCurrentPrice).toBeCloseTo(950, 8);
    expect(res.notes).toContain('Gap open');
    expect(res.notes).toContain('-7.00%');
  });

  it('7. classifies entry on latest available EOD bar as OPEN with tradingDaysHeld=0', () => {
    const series: OhlcCandle[] = [
      { date: '2025-07-03', open: 98, high: 100, low: 97, close: 99 },
      { date: '2025-07-04', open: 99, high: 102, low: 98, close: 100 },
    ];

    const res = evaluateTrade(makeRow({ date: '2025-07-04' }), series, DEFAULT_CONFIG, {
      todayIst: '2025-07-04',
    });
    expect(res.status).toBe('OPEN');
    expect(res.hitDate).toBeNull();
    expect(res.tradingDaysHeld).toBe(0);
    expect(res.calendarDaysHeld).toBe(0);
    expect(res.exitOrCurrentPrice).toBe(100);
    expect(res.returnPct).toBe(0);
  });

  it('8. classifies trade with neither target nor SL hit as OPEN with mark-to-market returnPct', () => {
    const series: OhlcCandle[] = [
      { date: '2025-07-04', open: 100, high: 101, low: 99, close: 100 },
      { date: '2025-07-07', open: 100, high: 104, low: 96, close: 102 },
      { date: '2025-07-08', open: 102, high: 104.9, low: 95.1, close: 103.5 },
    ];

    const res = evaluateTrade(makeRow(), series, DEFAULT_CONFIG, { todayIst: TODAY_IST });
    expect(res.status).toBe('OPEN');
    expect(res.hitDate).toBeNull();
    expect(res.tradingDaysHeld).toBe(2);
    expect(res.calendarDaysHeld).toBe(4);
    expect(res.exitOrCurrentPrice).toBe(103.5);
    expect(res.returnPct).toBeCloseTo(3.5, 8);
  });

  it('9. classifies weekend / holiday / pre-listing entry date as NON_TRADING_DATE with nearest days', () => {
    const series: OhlcCandle[] = [
      { date: '2025-07-04', open: 100, high: 102, low: 98, close: 100 },
      { date: '2025-07-07', open: 101, high: 103, low: 99, close: 102 },
    ];

    const weekendRes = evaluateTrade(makeRow({ date: '2025-07-05' }), series, DEFAULT_CONFIG, {
      todayIst: TODAY_IST,
    });
    expect(weekendRes.status).toBe('NON_TRADING_DATE');
    expect(weekendRes.notes).toContain('2025-07-04');
    expect(weekendRes.notes).toContain('2025-07-07');

    const preListingRes = evaluateTrade(makeRow({ date: '2025-07-01' }), series, DEFAULT_CONFIG, {
      todayIst: TODAY_IST,
    });
    expect(preListingRes.status).toBe('NON_TRADING_DATE');
    expect(preListingRes.notes).toContain('2025-07-04');
  });

  it('10. classifies future entry date as FUTURE_DATE', () => {
    const series: OhlcCandle[] = [
      { date: '2025-07-04', open: 100, high: 102, low: 98, close: 100 },
    ];

    const res = evaluateTrade(makeRow({ date: '2025-08-01' }), series, DEFAULT_CONFIG, {
      todayIst: TODAY_IST,
    });
    expect(res.status).toBe('FUTURE_DATE');
    expect(res.entryClose).toBeNull();
  });

  it('11. classifies missing ticker (absent from OHLC map) as SYMBOL_NOT_FOUND', () => {
    const res = evaluateTrade(makeRow({ symbol: 'DELISTEDCO' }), undefined, DEFAULT_CONFIG, {
      todayIst: TODAY_IST,
    });
    expect(res.status).toBe('SYMBOL_NOT_FOUND');
    expect(res.notes).toContain('DELISTEDCO');
  });

  it('12. safely ignores null / NaN / zero OHLC candles without triggering false STOPLOSS_HIT', () => {
    const series = [
      { date: '2025-07-04', open: 100, high: 101, low: 99, close: 100 },
      { date: '2025-07-07', open: null, high: null, low: null, close: null },
      { date: '2025-07-08', open: 0, high: 0, low: 0, close: 0 },
      { date: '2025-07-09', open: Number.NaN, high: 102, low: 98, close: 101 },
      { date: '2025-07-10', open: 102, high: 106, low: 101, close: 105 },
    ] as unknown as OhlcCandle[];

    const res = evaluateTrade(makeRow(), series, DEFAULT_CONFIG, { todayIst: TODAY_IST });
    expect(res.status).toBe('TARGET_HIT');
    expect(res.hitDate).toBe('2025-07-10');
    expect(res.tradingDaysHeld).toBe(1); // Only 2025-07-10 is a valid trading bar after entry
  });

  it('13. evaluates multiple rows for same stock (same and different dates) independently', () => {
    const series: OhlcCandle[] = [
      { date: '2025-07-04', open: 100, high: 101, low: 99, close: 100 },
      { date: '2025-07-07', open: 101, high: 106, low: 100, close: 105 },
      { date: '2025-07-08', open: 105, high: 106, low: 98, close: 99 },
    ];

    const rows = [
      makeRow({ rowNumber: 2, date: '2025-07-04', symbol: 'RELIANCE' }),
      makeRow({ rowNumber: 3, date: '2025-07-04', symbol: 'RELIANCE' }), // exact duplicate
      makeRow({ rowNumber: 4, date: '2025-07-07', symbol: 'RELIANCE' }), // re-entry at 105 -> SL 99.75 hit on 07-08
    ];

    const results = runBacktest(rows, { RELIANCE: series }, DEFAULT_CONFIG, {
      todayIst: TODAY_IST,
    });
    expect(results).toHaveLength(3);
    expect(results[0].status).toBe('TARGET_HIT');
    expect(results[1].status).toBe('TARGET_HIT');
    expect(results[2].status).toBe('STOPLOSS_HIT');
    expect(results[2].hitDate).toBe('2025-07-08');
  });

  it('14. supports independent asymmetric Target % (10%) and Stoploss % (3%)', () => {
    const series: OhlcCandle[] = [
      { date: '2025-07-04', open: 100, high: 101, low: 99, close: 100 },
      { date: '2025-07-07', open: 101, high: 106, low: 97.5, close: 105 }, // +6% not enough for 10% target; low 97.5 > 97 SL
      { date: '2025-07-08', open: 105, high: 107, low: 96.8, close: 97.5 }, // low 96.8 <= 97 SL
    ];

    const res = evaluateTrade(
      makeRow(),
      series,
      { targetPct: 10, stoplossPct: 3 },
      { todayIst: TODAY_IST },
    );
    expect(res.targetPrice).toBeCloseTo(110, 8);
    expect(res.stoplossPrice).toBeCloseTo(97, 8);
    expect(res.status).toBe('STOPLOSS_HIT');
    expect(res.hitDate).toBe('2025-07-08');
    expect(res.returnPct).toBe(-3);
  });

  it('15. handles INVALID_ROW and DATA_ERROR (failed fetch and pending today EOD close)', () => {
    const invalidRes = evaluateTrade(
      makeRow({ date: null, parseError: "Invalid date format: 'bad'" }),
      undefined,
      DEFAULT_CONFIG,
      { todayIst: TODAY_IST },
    );
    expect(invalidRes.status).toBe('INVALID_ROW');

    const failedRes = evaluateTrade(makeRow({ symbol: 'TCS' }), undefined, DEFAULT_CONFIG, {
      todayIst: TODAY_IST,
      failedSymbols: new Set(['TCS']),
    });
    expect(failedRes.status).toBe('DATA_ERROR');

    const seriesEndingYesterday: OhlcCandle[] = [
      { date: '2025-07-24', open: 100, high: 102, low: 99, close: 101 },
    ];
    const pendingEodRes = evaluateTrade(
      makeRow({ date: '2025-07-25', symbol: 'RELIANCE' }),
      seriesEndingYesterday,
      DEFAULT_CONFIG,
      { todayIst: '2025-07-25', lastTradingDate: '2025-07-24' },
    );
    expect(pendingEodRes.status).toBe('DATA_ERROR');
    expect(pendingEodRes.notes).toContain('Pending today');
  });

  it('16. integrates cleanly with tests/fixtures OHLC payloads and sampleChartink.csv', () => {
    const manifestPath = resolve(process.cwd(), 'tests/fixtures/manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as {
      symbols: string[];
      slugOverrides: Record<string, string>;
      lastTradingDate: string;
    };

    const ohlcMap = new Map<string, OhlcCandle[]>();
    for (const sym of manifest.symbols) {
      const slug = manifest.slugOverrides[sym] ?? sym;
      const payload = JSON.parse(
        readFileSync(resolve(process.cwd(), `tests/fixtures/ohlc/${slug}.json`), 'utf-8'),
      ) as OhlcFilePayload;
      ohlcMap.set(sym, decodeOhlcFile(payload));
    }

    const sampleCsv = readFileSync(
      resolve(process.cwd(), 'src/data/sampleChartink.csv'),
      'utf-8',
    );
    const parsed = parseCsvText(sampleCsv);
    const results = runBacktest(parsed.rows, ohlcMap, DEFAULT_CONFIG, {
      todayIst: manifest.lastTradingDate,
      lastTradingDate: manifest.lastTradingDate,
    });

    expect(results).toHaveLength(50);
    // RELIANCE on 04-07-2025 (close 1520 -> target 1596) hits on 09-07-2025 (high 1602)
    expect(results[0]).toMatchObject({
      symbol: 'RELIANCE',
      status: 'TARGET_HIT',
      hitDate: '2025-07-09',
    });
    // TCS on 04-07-2025 (close 3400 -> SL 3230) hits on 08-07-2025 (low 3215)
    expect(results[1]).toMatchObject({
      symbol: 'TCS',
      status: 'STOPLOSS_HIT',
      hitDate: '2025-07-08',
    });
    // M&M on 04-07-2025 (close 3150 -> target 3307.5) hits on 08-07-2025 (high 3320)
    expect(results[2]).toMatchObject({
      symbol: 'M&M',
      status: 'TARGET_HIT',
      hitDate: '2025-07-08',
    });
    // ZOMATO -> ETERNAL on 04-07-2025 (close 262 -> target 275.1) gaps up at 279 on 08-07-2025
    expect(results[4]).toMatchObject({
      symbol: 'ETERNAL',
      status: 'TARGET_HIT',
      hitDate: '2025-07-08',
      gapFlag: true,
    });
    expect(results[4].notes).toContain('Mapped ZOMATO -> ETERNAL');
    expect(results[4].notes).toContain('Gap open');
    // MCDOWELL-N -> UNITDSPR on 08-07-2025 (close 1450) breaches both target & SL on 09-07-2025 -> AMBIGUOUS
    expect(results[14]).toMatchObject({
      symbol: 'UNITDSPR',
      status: 'AMBIGUOUS',
      hitDate: '2025-07-09',
    });
  });
});
