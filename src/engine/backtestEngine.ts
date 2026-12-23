import { calendarDaysBetween, getTodayIst, isWeekendIsoDate } from './dateParser';
import type {
  BacktestConfig,
  BacktestOptions,
  OhlcCandle,
  OhlcFilePayload,
  ParsedSignalRow,
  TradeResult,
  TradeStatus,
} from './types';

export const EPS = 1e-9;

interface SanitizedCacheEntry {
  length: number;
  firstDate: string | undefined;
  lastDate: string | undefined;
  sanitized: readonly OhlcCandle[];
}

const sanitizedSeriesCache = new WeakMap<readonly OhlcCandle[], SanitizedCacheEntry>();

function isValidCandle(bar: OhlcCandle | undefined): bar is OhlcCandle {
  if (!bar) return false;
  const o = bar.open;
  const h = bar.high;
  const l = bar.low;
  const c = bar.close;
  return (
    typeof bar.date === 'string' &&
    bar.date.length === 10 &&
    typeof o === 'number' &&
    o > 0 &&
    o < Infinity &&
    typeof h === 'number' &&
    h > 0 &&
    h < Infinity &&
    typeof l === 'number' &&
    l > 0 &&
    l < Infinity &&
    typeof c === 'number' &&
    c > 0 &&
    c < Infinity
  );
}

/**
 * Decodes a compact static OHLC file payload into sanitized OhlcCandle objects.
 */
export function decodeOhlcFile(payload: OhlcFilePayload): OhlcCandle[] {
  const rawCandles: OhlcCandle[] = [];
  for (const tuple of payload.c) {
    if (!Array.isArray(tuple) || tuple.length < 5) continue;
    const [date, open, high, low, close] = tuple;
    rawCandles.push({ date, open, high, low, close });
  }
  const sanitized = sanitizeOhlcSeries(rawCandles);
  return sanitized === rawCandles ? rawCandles : [...sanitized];
}

/**
 * Removes candles containing null, NaN, or non-positive OHLC values and ensures
 * strictly ascending date order. Uses a WeakMap fast path for repeat parameter recalculations.
 */
export function sanitizeOhlcSeries(series: readonly OhlcCandle[]): readonly OhlcCandle[] {
  const len = series.length;
  if (len === 0) return series;

  const cached = sanitizedSeriesCache.get(series);
  if (
    cached &&
    cached.length === len &&
    cached.firstDate === series[0]?.date &&
    cached.lastDate === series[len - 1]?.date
  ) {
    return cached.sanitized;
  }

  let prevDate = '';
  let allValid = true;
  let isSorted = true;

  for (let i = 0; i < len; i++) {
    const bar = series[i];
    if (!isValidCandle(bar)) {
      allValid = false;
      break;
    }

    if (prevDate && bar.date < prevDate) {
      isSorted = false;
    }
    prevDate = bar.date;
  }

  let result: readonly OhlcCandle[];
  if (allValid && isSorted) {
    result = series;
  } else {
    const valid: OhlcCandle[] = [];
    prevDate = '';
    isSorted = true;

    for (let i = 0; i < len; i++) {
      const bar = series[i];
      if (!isValidCandle(bar)) {
        continue;
      }

      if (prevDate && bar.date < prevDate) {
        isSorted = false;
      }
      prevDate = bar.date;
      valid.push(bar);
    }

    if (!isSorted) {
      valid.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    }
    result = valid;
  }

  sanitizedSeriesCache.set(series, {
    length: len,
    firstDate: series[0]?.date,
    lastDate: series[len - 1]?.date,
    sanitized: result,
  });

  return result;
}

/**
 * Binary searches a date-ascending OHLC series for targetDate.
 * Returns exact index when found, or index = -1 along with insertionIndex for nearest-day notes.
 */
export function binarySearchDate(
  series: readonly OhlcCandle[],
  targetDate: string,
): { index: number; insertionIndex: number } {
  let lo = 0;
  let hi = series.length - 1;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const midDate = series[mid].date;
    if (midDate === targetDate) {
      return { index: mid, insertionIndex: mid };
    }
    if (midDate < targetDate) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return { index: -1, insertionIndex: lo };
}

function formatInr(price: number): string {
  const fixed = price.toFixed(2);
  const dotIdx = fixed.indexOf('.');
  const intPart = fixed.slice(0, dotIdx);
  const decPart = fixed.slice(dotIdx);
  if (intPart.length <= 3) {
    return `₹${fixed}`;
  }
  const lastThree = intPart.slice(-3);
  const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `₹${rest},${lastThree}${decPart}`;
}

function formatSignedPct(pct: number): string {
  const sign = pct >= 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

function joinNotes(a: string | undefined, b?: string | undefined): string {
  if (a && b) return `${a}; ${b}`;
  return a || b || '';
}

function makeErrorResult(
  row: ParsedSignalRow,
  status: TradeStatus,
  reason: string,
): TradeResult {
  return {
    rowNumber: row.rowNumber,
    entryDate: row.date,
    rawDate: row.rawDate,
    rawSymbol: row.rawSymbol,
    symbol: row.symbol,
    yahooSymbol: row.yahooSymbol,
    marketCap: row.marketCap,
    sector: row.sector,
    entryClose: null,
    targetPrice: null,
    stoplossPrice: null,
    status,
    hitDate: null,
    tradingDaysHeld: null,
    calendarDaysHeld: null,
    exitOrCurrentPrice: null,
    returnPct: null,
    gapFlag: false,
    notes: joinNotes(row.aliasNote, reason),
  };
}

function buildNonTradingDateNote(
  entryDate: string,
  series: readonly OhlcCandle[],
  insertionIndex: number,
): string {
  if (insertionIndex === 0) {
    return `Pre-listing date or before available history (first NSE bar: ${series[0].date})`;
  }
  const prior = series[insertionIndex - 1]?.date;
  const next = series[insertionIndex]?.date;
  if (prior && next) {
    return `Market closed (weekend/holiday) on ${entryDate}. Nearest NSE trading days: ${prior} (prior), ${next} (next)`;
  }
  return `Market closed (weekend/holiday) on ${entryDate}. Nearest prior NSE trading day: ${prior}`;
}

function evaluateTradeWithSanitizedSeries(
  row: ParsedSignalRow,
  sanitizedSeries: readonly OhlcCandle[] | undefined,
  config: BacktestConfig,
  todayIst: string,
  lastTradingDate?: string,
  failedSymbols?: ReadonlySet<string>,
): TradeResult {
  if (row.parseError || !row.date || !row.symbol) {
    return makeErrorResult(row, 'INVALID_ROW', row.parseError ?? 'Invalid input row');
  }

  if (row.date > todayIst) {
    return makeErrorResult(row, 'FUTURE_DATE', 'Entry date is in the future');
  }

  if (failedSymbols?.has(row.symbol)) {
    return makeErrorResult(
      row,
      'DATA_ERROR',
      `Failed to load NSE price history for ${row.symbol}`,
    );
  }

  if (!sanitizedSeries || sanitizedSeries.length === 0) {
    return makeErrorResult(
      row,
      'SYMBOL_NOT_FOUND',
      `No NSE price history found for ${row.symbol}`,
    );
  }

  const { index: entryIdx, insertionIndex } = binarySearchDate(sanitizedSeries, row.date);
  if (entryIdx === -1) {
    if (
      lastTradingDate &&
      row.date === todayIst &&
      row.date > lastTradingDate &&
      !isWeekendIsoDate(row.date)
    ) {
      return makeErrorResult(
        row,
        'DATA_ERROR',
        "Pending today's NSE EOD close (updates ~4:30 PM IST)",
      );
    }
    return makeErrorResult(
      row,
      'NON_TRADING_DATE',
      buildNonTradingDateNote(row.date, sanitizedSeries, insertionIndex),
    );
  }

  const entryClose = sanitizedSeries[entryIdx].close;
  const targetPrice = entryClose * (1 + config.targetPct / 100);
  const stoplossPrice = entryClose * (1 - config.stoplossPct / 100);

  for (let i = entryIdx + 1; i < sanitizedSeries.length; i++) {
    const bar = sanitizedSeries[i];
    const hitTarget = bar.high + EPS >= targetPrice;
    const hitStoploss = bar.low - EPS <= stoplossPrice;

    if (!hitTarget && !hitStoploss) {
      continue;
    }

    const tradingDaysHeld = i - entryIdx;
    const calendarDaysHeld = calendarDaysBetween(row.date, bar.date);
    const gapUp = bar.open + EPS >= targetPrice;
    const gapDown = bar.open - EPS <= stoplossPrice;
    const openReturnPct = ((bar.open - entryClose) / entryClose) * 100;

    if (hitTarget && hitStoploss) {
      const gapFlag = gapUp || gapDown;
      const ambigNote = gapFlag
        ? `Opened at ${formatInr(bar.open)} (gap ${formatSignedPct(openReturnPct)}) and breached both levels same day`
        : 'Target and stoploss both breached on same trading day';

      return {
        rowNumber: row.rowNumber,
        entryDate: row.date,
        rawDate: row.rawDate,
        rawSymbol: row.rawSymbol,
        symbol: row.symbol,
        yahooSymbol: row.yahooSymbol,
        marketCap: row.marketCap,
        sector: row.sector,
        entryClose,
        targetPrice,
        stoplossPrice,
        status: 'AMBIGUOUS',
        hitDate: bar.date,
        tradingDaysHeld,
        calendarDaysHeld,
        exitOrCurrentPrice: null,
        returnPct: null,
        gapFlag,
        notes: joinNotes(row.aliasNote, ambigNote),
      };
    }

    if (hitTarget) {
      const gapNote = gapUp
        ? `Gap open at ${formatInr(bar.open)} (${formatSignedPct(openReturnPct)})`
        : undefined;

      return {
        rowNumber: row.rowNumber,
        entryDate: row.date,
        rawDate: row.rawDate,
        rawSymbol: row.rawSymbol,
        symbol: row.symbol,
        yahooSymbol: row.yahooSymbol,
        marketCap: row.marketCap,
        sector: row.sector,
        entryClose,
        targetPrice,
        stoplossPrice,
        status: 'TARGET_HIT',
        hitDate: bar.date,
        tradingDaysHeld,
        calendarDaysHeld,
        exitOrCurrentPrice: targetPrice,
        returnPct: config.targetPct,
        gapFlag: gapUp,
        notes: joinNotes(row.aliasNote, gapNote),
      };
    }

    const gapNote = gapDown
      ? `Gap open at ${formatInr(bar.open)} (${formatSignedPct(openReturnPct)})`
      : undefined;

    return {
      rowNumber: row.rowNumber,
      entryDate: row.date,
      rawDate: row.rawDate,
      rawSymbol: row.rawSymbol,
      symbol: row.symbol,
      yahooSymbol: row.yahooSymbol,
      marketCap: row.marketCap,
      sector: row.sector,
      entryClose,
      targetPrice,
      stoplossPrice,
      status: 'STOPLOSS_HIT',
      hitDate: bar.date,
      tradingDaysHeld,
      calendarDaysHeld,
      exitOrCurrentPrice: stoplossPrice,
      returnPct: -config.stoplossPct,
      gapFlag: gapDown,
      notes: joinNotes(row.aliasNote, gapNote),
    };
  }

  const latestBar = sanitizedSeries[sanitizedSeries.length - 1];
  const tradingDaysHeld = sanitizedSeries.length - 1 - entryIdx;
  const calendarDaysHeld = calendarDaysBetween(row.date, latestBar.date);
  const returnPct = ((latestBar.close - entryClose) / entryClose) * 100;

  return {
    rowNumber: row.rowNumber,
    entryDate: row.date,
    rawDate: row.rawDate,
    rawSymbol: row.rawSymbol,
    symbol: row.symbol,
    yahooSymbol: row.yahooSymbol,
    marketCap: row.marketCap,
    sector: row.sector,
    entryClose,
    targetPrice,
    stoplossPrice,
    status: 'OPEN',
    hitDate: null,
    tradingDaysHeld,
    calendarDaysHeld,
    exitOrCurrentPrice: latestBar.close,
    returnPct,
    gapFlag: false,
    notes: joinNotes(row.aliasNote),
  };
}

/**
 * Evaluates a single signal row against its historical OHLC series.
 */
export function evaluateTrade(
  row: ParsedSignalRow,
  series: readonly OhlcCandle[] | undefined,
  config: BacktestConfig,
  options: BacktestOptions = {},
): TradeResult {
  const todayIst = options.todayIst ?? getTodayIst();
  const sanitized = series ? sanitizeOhlcSeries(series) : undefined;
  return evaluateTradeWithSanitizedSeries(
    row,
    sanitized,
    config,
    todayIst,
    options.lastTradingDate,
    options.failedSymbols,
  );
}

/**
 * Evaluates all signal rows independently against per-symbol OHLC series.
 * Sanitizes each unique symbol's OHLC series once for < 20ms execution on 1,000+ rows.
 */
export function runBacktest(
  rows: readonly ParsedSignalRow[],
  ohlcBySymbol: ReadonlyMap<string, readonly OhlcCandle[]> | Readonly<Record<string, readonly OhlcCandle[]>>,
  config: BacktestConfig,
  options: BacktestOptions = {},
): TradeResult[] {
  const todayIst = options.todayIst ?? getTodayIst();
  const sanitizedMap = new Map<string, readonly OhlcCandle[]>();

  const getSanitizedSeries = (symbol: string): readonly OhlcCandle[] | undefined => {
    if (!symbol) return undefined;
    if (sanitizedMap.has(symbol)) {
      return sanitizedMap.get(symbol);
    }
    const rawSeries =
      ohlcBySymbol instanceof Map
        ? ohlcBySymbol.get(symbol)
        : (ohlcBySymbol as Readonly<Record<string, readonly OhlcCandle[]>>)[symbol];
    if (!rawSeries) {
      return undefined;
    }
    const cleaned = sanitizeOhlcSeries(rawSeries);
    sanitizedMap.set(symbol, cleaned);
    return cleaned;
  };

  const results: TradeResult[] = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const series = getSanitizedSeries(row.symbol);
    results[i] = evaluateTradeWithSanitizedSeries(
      row,
      series,
      config,
      todayIst,
      options.lastTradingDate,
      options.failedSymbols,
    );
  }

  return results;
}
