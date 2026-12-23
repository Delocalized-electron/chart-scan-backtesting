import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { aggregateByStock, aggregateOverall } from '../src/engine/aggregator';
import { runBacktest } from '../src/engine/backtestEngine';
import type {
  BacktestConfig,
  OhlcCandle,
  ParsedSignalRow,
  TradeResult,
} from '../src/engine/types';

function makeTradeResult(overrides: Partial<TradeResult>): TradeResult {
  const symbol = overrides.symbol ?? 'RELIANCE';
  return {
    rowNumber: overrides.rowNumber ?? 2,
    entryDate: overrides.entryDate ?? '2025-07-04',
    rawDate: overrides.rawDate ?? '04-07-2025',
    rawSymbol: overrides.rawSymbol ?? symbol,
    symbol,
    yahooSymbol: overrides.yahooSymbol ?? (symbol ? `${symbol}.NS` : ''),
    marketCap: overrides.marketCap ?? 'Large Cap',
    sector: overrides.sector ?? 'Energy',
    entryClose: overrides.entryClose ?? 100,
    targetPrice: overrides.targetPrice ?? 105,
    stoplossPrice: overrides.stoplossPrice ?? 95,
    status: overrides.status ?? 'TARGET_HIT',
    hitDate: overrides.hitDate ?? '2025-07-08',
    tradingDaysHeld: overrides.tradingDaysHeld ?? 2,
    calendarDaysHeld: overrides.calendarDaysHeld ?? 4,
    exitOrCurrentPrice: overrides.exitOrCurrentPrice ?? 105,
    returnPct: overrides.returnPct ?? 5,
    gapFlag: overrides.gapFlag ?? false,
    notes: overrides.notes ?? '',
  };
}

describe('aggregator', () => {
  it('excludes AMBIGUOUS, OPEN, and error rows from winRatePct denominator and computes exact averages', () => {
    const config: BacktestConfig = { targetPct: 10, stoplossPct: 5 };
    const trades: TradeResult[] = [
      makeTradeResult({ symbol: 'RELIANCE', status: 'TARGET_HIT', tradingDaysHeld: 2 }),
      makeTradeResult({ symbol: 'RELIANCE', status: 'TARGET_HIT', tradingDaysHeld: 6 }),
      makeTradeResult({ symbol: 'RELIANCE', status: 'STOPLOSS_HIT', tradingDaysHeld: 3 }),
      makeTradeResult({ symbol: 'RELIANCE', status: 'AMBIGUOUS', tradingDaysHeld: 1 }),
      makeTradeResult({ symbol: 'TCS', status: 'TARGET_HIT', tradingDaysHeld: 4, sector: 'IT' }),
      makeTradeResult({ symbol: 'TCS', status: 'OPEN', tradingDaysHeld: 10, sector: 'IT' }),
      makeTradeResult({ symbol: 'MISSING', status: 'SYMBOL_NOT_FOUND', tradingDaysHeld: null }),
      makeTradeResult({ symbol: '', status: 'INVALID_ROW', tradingDaysHeld: null }),
    ];

    const overall = aggregateOverall(trades, config);
    expect(overall.totalSignals).toBe(8);
    expect(overall.validTrades).toBe(6); // 3 target + 1 SL + 1 ambiguous + 1 open
    expect(overall.uniqueStocks).toBe(3); // RELIANCE, TCS, MISSING
    expect(overall.targetHit).toBe(3);
    expect(overall.stoplossHit).toBe(1);
    expect(overall.ambiguous).toBe(1);
    expect(overall.open).toBe(1);
    expect(overall.errors).toBe(2);
    expect(overall.resolvedTrades).toBe(4);
    expect(overall.winRatePct).toBeCloseTo(75, 8); // 3 / (3 + 1) * 100
    expect(overall.avgDaysToTarget).toBeCloseTo(4, 8); // (2 + 6 + 4) / 3
    expect(overall.avgDaysToStoploss).toBeCloseTo(3, 8);
    expect(overall.avgDaysToHit).toBeCloseTo(3.75, 8); // (2 + 6 + 4 + 3) / 4
    // Expectancy: (0.75 * 10) - (0.25 * 5) = 7.5 - 1.25 = 6.25
    expect(overall.theoreticalExpectancyPct).toBeCloseTo(6.25, 8);

    const perStock = aggregateByStock(trades, config);
    expect(perStock).toHaveLength(3); // empty-symbol invalid row excluded from per-stock table
    expect(perStock[0].symbol).toBe('RELIANCE');
    expect(perStock[0].totalSignals).toBe(4);
    expect(perStock[0].winRatePct).toBeCloseTo((2 / 3) * 100, 8);
    expect(perStock[0].avgDaysToTarget).toBeCloseTo(4, 8);
    expect(perStock[0].avgDaysToStoploss).toBeCloseTo(3, 8);
    expect(perStock[0].avgDaysToHit).toBeCloseTo(11 / 3, 8);
    expect(perStock[0].sector).toBe('Energy');
    expect(perStock[0].marketCap).toBe('Large Cap');

    expect(perStock[1].symbol).toBe('TCS');
    expect(perStock[1].sector).toBe('IT');
    expect(perStock[1].winRatePct).toBe(100);
  });

  it('yields null winRatePct, averages, and expectancy when there are zero resolved trades', () => {
    const config: BacktestConfig = { targetPct: 5, stoplossPct: 5 };
    const trades: TradeResult[] = [
      makeTradeResult({ status: 'AMBIGUOUS', tradingDaysHeld: 1 }),
      makeTradeResult({ status: 'OPEN', tradingDaysHeld: 5 }),
      makeTradeResult({ status: 'NON_TRADING_DATE', tradingDaysHeld: null }),
    ];

    const overall = aggregateOverall(trades, config);
    expect(overall.resolvedTrades).toBe(0);
    expect(overall.winRatePct).toBeNull();
    expect(overall.avgDaysToTarget).toBeNull();
    expect(overall.avgDaysToStoploss).toBeNull();
    expect(overall.avgDaysToHit).toBeNull();
    expect(overall.theoreticalExpectancyPct).toBeNull();
  });

  it('evaluates and aggregates 1,000 trades across 200 stocks (5-year history each) in < 20 ms', () => {
    const NUM_STOCKS = 200;
    const DAYS_PER_STOCK = 1250; // ~5 years of NSE trading days
    const NUM_TRADES = 1000;

    // Build shared synthetic trading calendar (1,250 ascending ISO dates)
    const dates: string[] = [];
    const startMs = Date.UTC(2020, 0, 1);
    for (let d = 0; dates.length < DAYS_PER_STOCK; d++) {
      const dt = new Date(startMs + d * 86_400_000);
      const dow = dt.getUTCDay();
      if (dow === 0 || dow === 6) continue;
      dates.push(dt.toISOString().slice(0, 10));
    }

    const ohlcBySymbol = new Map<string, OhlcCandle[]>();
    for (let s = 0; s < NUM_STOCKS; s++) {
      const sym = `STOCK${s}`;
      const candles: OhlcCandle[] = new Array(DAYS_PER_STOCK);
      let price = 100 + (s % 50) * 10;
      for (let i = 0; i < DAYS_PER_STOCK; i++) {
        // Realistic percentage-scaled daily volatility (~2.5% swings)
        const pctMove = Math.sin((i + s) * 0.25) * 0.025;
        const open = Math.max(10, price);
        const close = Math.max(10, open * (1 + pctMove));
        const high = Math.max(open, close) * 1.012;
        const low = Math.max(1, Math.min(open, close) * 0.988);
        candles[i] = { date: dates[i], open, high, low, close };
        price = close;
      }
      ohlcBySymbol.set(sym, candles);
    }

    const rows: ParsedSignalRow[] = new Array(NUM_TRADES);
    for (let r = 0; r < NUM_TRADES; r++) {
      const sym = `STOCK${r % NUM_STOCKS}`;
      const dateIdx = (r * 7) % (DAYS_PER_STOCK - 30);
      const isoDate = dates[dateIdx];
      rows[r] = {
        rowNumber: r + 2,
        rawDate: isoDate,
        date: isoDate,
        rawSymbol: sym,
        symbol: sym,
        yahooSymbol: `${sym}.NS`,
        fileSlug: sym,
        marketCap: 'Large Cap',
        sector: 'Financial Services',
      };
    }

    const config: BacktestConfig = { targetPct: 5, stoplossPct: 5 };
    const todayIst = dates[DAYS_PER_STOCK - 1];

    // Cold run (includes initial OHLC series sanitization)
    const coldResults = runBacktest(rows, ohlcBySymbol, config, { todayIst });
    expect(coldResults).toHaveLength(NUM_TRADES);

    // Steady-state recalculation when user changes Target % / Stoploss %
    // Take median of 3 runs to prevent false positives from parallel Vitest worker GC/CPU spikes
    const recalcConfig: BacktestConfig = { targetPct: 8, stoplossPct: 4 };
    const timings: number[] = [];
    let results = coldResults;
    let perStock = aggregateByStock(results, recalcConfig);
    let overall = aggregateOverall(results, recalcConfig);

    for (let run = 0; run < 3; run++) {
      const start = performance.now();
      results = runBacktest(rows, ohlcBySymbol, recalcConfig, { todayIst });
      perStock = aggregateByStock(results, recalcConfig);
      overall = aggregateOverall(results, recalcConfig);
      timings.push(performance.now() - start);
    }

    timings.sort((a, b) => a - b);
    const medianMs = timings[1];

    expect(results).toHaveLength(NUM_TRADES);
    expect(perStock).toHaveLength(NUM_STOCKS);
    expect(overall.totalSignals).toBe(NUM_TRADES);
    expect(overall.errors).toBe(0);
    expect(medianMs).toBeLessThan(20);
  });
});
