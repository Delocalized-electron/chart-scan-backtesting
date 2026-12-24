import { ERROR_TRADE_STATUSES } from './aggregator';
import { formatHumanDate } from './dateParser';
import type { TradeResult } from './types';

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/**
 * Returns the same day in the next month, or that month's last day when it is shorter
 * (e.g. 31 Jan -> 28 Feb).
 */
export function addOneMonth(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const lastDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  return `${nextYear}-${pad2(nextMonth)}-${pad2(Math.min(day, lastDay))}`;
}

/**
 * Applies the optional "buy each stock only once a month" rule to finished backtest results.
 *
 * Per stock, in date order, a buy blocks later signals until the same date next month. Blocked
 * signals become SKIPPED and do not extend the gap. Error rows were never bought, so they neither
 * start a gap nor get skipped. Input order is preserved and the input is not mutated.
 */
export function applyMonthlyBuyLimit(trades: readonly TradeResult[]): TradeResult[] {
  const results = [...trades];

  const buyableIndexes: number[] = [];
  for (let i = 0; i < trades.length; i++) {
    if (trades[i].entryDate && !ERROR_TRADE_STATUSES.has(trades[i].status)) {
      buyableIndexes.push(i);
    }
  }
  // Stable sort: rows sharing a date keep file order, so the upper row is bought.
  buyableIndexes.sort((a, b) => {
    const dateA = trades[a].entryDate!;
    const dateB = trades[b].entryDate!;
    return dateA < dateB ? -1 : dateA > dateB ? 1 : 0;
  });

  const lastBuyBySymbol = new Map<string, { date: string; rowNumber: number; nextBuy: string }>();
  for (const i of buyableIndexes) {
    const trade = trades[i];
    const date = trade.entryDate!;
    const lastBuy = lastBuyBySymbol.get(trade.symbol);

    if (!lastBuy || date >= lastBuy.nextBuy) {
      lastBuyBySymbol.set(trade.symbol, {
        date,
        rowNumber: trade.rowNumber,
        nextBuy: addOneMonth(date),
      });
      continue;
    }

    results[i] = {
      ...trade,
      entryClose: null,
      targetPrice: null,
      stoplossPrice: null,
      status: 'SKIPPED',
      hitDate: null,
      tradingDaysHeld: null,
      calendarDaysHeld: null,
      exitOrCurrentPrice: null,
      returnPct: null,
      gapFlag: false,
      notes: `Already bought on ${formatHumanDate(lastBuy.date)} (row ${lastBuy.rowNumber}); next buy allowed from ${formatHumanDate(lastBuy.nextBuy)}`,
    };
  }

  return results;
}
