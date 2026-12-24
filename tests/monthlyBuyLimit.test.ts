import { describe, expect, it } from 'vitest';
import { aggregateByStock, aggregateOverall } from '../src/engine/aggregator';
import { addOneMonth, applyMonthlyBuyLimit } from '../src/engine/monthlyBuyLimit';
import type { TradeResult, TradeStatus } from '../src/engine/types';

function trade(
  rowNumber: number,
  symbol: string,
  entryDate: string | null,
  status: TradeStatus = 'TARGET_HIT',
): TradeResult {
  return {
    rowNumber,
    entryDate,
    rawDate: entryDate ?? 'bad date',
    rawSymbol: symbol,
    symbol,
    yahooSymbol: `${symbol}.NS`,
    marketCap: 'Large Cap',
    sector: 'Energy',
    entryClose: 100,
    targetPrice: 105,
    stoplossPrice: 95,
    status,
    hitDate: null,
    tradingDaysHeld: 2,
    calendarDaysHeld: 2,
    exitOrCurrentPrice: 105,
    returnPct: 5,
    gapFlag: true,
    notes: '',
  };
}

const statuses = (trades: TradeResult[]) => applyMonthlyBuyLimit(trades).map((t) => t.status);

describe('addOneMonth', () => {
  it('keeps the day, clamps to shorter months, and rolls over the year', () => {
    expect(addOneMonth('2025-07-04')).toBe('2025-08-04');
    expect(addOneMonth('2025-07-31')).toBe('2025-08-31');
    expect(addOneMonth('2025-01-31')).toBe('2025-02-28');
    expect(addOneMonth('2024-01-31')).toBe('2024-02-29');
    expect(addOneMonth('2025-12-15')).toBe('2026-01-15');
  });
});

describe('applyMonthlyBuyLimit', () => {
  it('blocks signals until the same date next month', () => {
    expect(
      statuses([
        trade(2, 'TCS', '2025-07-04'),
        trade(3, 'TCS', '2025-08-03'),
        trade(4, 'TCS', '2025-08-04'),
      ]),
    ).toEqual(['TARGET_HIT', 'SKIPPED', 'TARGET_HIT']);
  });

  it('measures the gap from the last buy, not the last skipped signal', () => {
    expect(
      statuses([
        trade(2, 'TCS', '2025-07-04'),
        trade(3, 'TCS', '2025-08-01'),
        trade(4, 'TCS', '2025-08-05'),
        trade(5, 'TCS', '2025-09-04'),
        trade(6, 'TCS', '2025-09-05'),
      ]),
    ).toEqual(['TARGET_HIT', 'SKIPPED', 'TARGET_HIT', 'SKIPPED', 'TARGET_HIT']);
  });

  it('limits each stock separately', () => {
    expect(
      statuses([
        trade(2, 'TCS', '2025-07-04'),
        trade(3, 'INFY', '2025-07-04'),
        trade(4, 'INFY', '2025-07-07'),
      ]),
    ).toEqual(['TARGET_HIT', 'TARGET_HIT', 'SKIPPED']);
  });

  it('buys the earliest date in an unsorted file and keeps file order', () => {
    const result = applyMonthlyBuyLimit([
      trade(2, 'TCS', '2025-07-18'),
      trade(3, 'TCS', '2025-07-10'),
      trade(4, 'TCS', '2025-07-04'),
    ]);
    expect(result.map((t) => t.rowNumber)).toEqual([2, 3, 4]);
    expect(result.map((t) => t.status)).toEqual(['SKIPPED', 'SKIPPED', 'TARGET_HIT']);
  });

  it('buys the upper row when stock and date are duplicated', () => {
    expect(statuses([trade(2, 'TCS', '2025-07-04'), trade(3, 'TCS', '2025-07-04')])).toEqual([
      'TARGET_HIT',
      'SKIPPED',
    ]);
  });

  it('leaves error rows alone and does not let them use up the month', () => {
    expect(
      statuses([
        trade(2, 'TCS', '2025-07-05', 'NON_TRADING_DATE'),
        trade(3, 'TCS', '2025-07-07'),
        trade(4, 'TCS', '2025-07-12', 'NON_TRADING_DATE'),
        trade(5, 'TCS', null, 'INVALID_ROW'),
      ]),
    ).toEqual(['NON_TRADING_DATE', 'TARGET_HIT', 'NON_TRADING_DATE', 'INVALID_ROW']);
  });

  it('counts OPEN and AMBIGUOUS as buys, and rebuys after a month even if still open', () => {
    expect(
      statuses([
        trade(2, 'TCS', '2025-07-04', 'OPEN'),
        trade(3, 'TCS', '2025-07-10', 'OPEN'),
        trade(4, 'TCS', '2025-08-04', 'OPEN'),
        trade(5, 'INFY', '2025-07-04', 'AMBIGUOUS'),
        trade(6, 'INFY', '2025-07-10'),
      ]),
    ).toEqual(['OPEN', 'SKIPPED', 'OPEN', 'AMBIGUOUS', 'SKIPPED']);
  });

  it('clears trade figures on skipped rows, explains why, and does not mutate the input', () => {
    const input = [trade(2, 'TCS', '2025-07-04'), trade(3, 'TCS', '2025-07-10')];
    const before = structuredClone(input);
    const skipped = applyMonthlyBuyLimit(input)[1];

    expect(input).toEqual(before);
    expect(skipped).toMatchObject({
      entryClose: null,
      returnPct: null,
      tradingDaysHeld: null,
      gapFlag: false,
      notes: 'Already bought on 04 Jul 2025 (row 2); next buy allowed from 04 Aug 2025',
    });
  });

  it('keeps skipped rows in total signals but out of every trade metric', () => {
    const config = { targetPct: 5, stoplossPct: 5 };
    const limited = applyMonthlyBuyLimit([
      trade(2, 'TCS', '2025-07-04', 'TARGET_HIT'),
      trade(3, 'TCS', '2025-07-10', 'STOPLOSS_HIT'),
    ]);
    const expected = {
      totalSignals: 2,
      targetHit: 1,
      stoplossHit: 0,
      errors: 0,
      skipped: 1,
      winRatePct: 100,
    };
    expect(aggregateOverall(limited, config)).toMatchObject({ ...expected, validTrades: 1 });
    expect(aggregateByStock(limited, config)[0]).toMatchObject(expected);
  });
});
