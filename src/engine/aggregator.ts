import type {
  BacktestConfig,
  OverallSummary,
  StockSummary,
  TradeResult,
  TradeStatus,
} from './types';

export const ERROR_TRADE_STATUSES: ReadonlySet<TradeStatus> = new Set<TradeStatus>([
  'NON_TRADING_DATE',
  'FUTURE_DATE',
  'SYMBOL_NOT_FOUND',
  'DATA_ERROR',
  'INVALID_ROW',
]);

interface GroupAccumulator {
  totalSignals: number;
  targetHit: number;
  stoplossHit: number;
  ambiguous: number;
  open: number;
  errors: number;
  skipped: number;
  targetDaysSum: number;
  stoplossDaysSum: number;
}

function createAccumulator(): GroupAccumulator {
  return {
    totalSignals: 0,
    targetHit: 0,
    stoplossHit: 0,
    ambiguous: 0,
    open: 0,
    errors: 0,
    skipped: 0,
    targetDaysSum: 0,
    stoplossDaysSum: 0,
  };
}

function recordTrade(acc: GroupAccumulator, trade: TradeResult): void {
  acc.totalSignals++;
  switch (trade.status) {
    case 'TARGET_HIT':
      acc.targetHit++;
      if (trade.tradingDaysHeld !== null) {
        acc.targetDaysSum += trade.tradingDaysHeld;
      }
      break;
    case 'STOPLOSS_HIT':
      acc.stoplossHit++;
      if (trade.tradingDaysHeld !== null) {
        acc.stoplossDaysSum += trade.tradingDaysHeld;
      }
      break;
    case 'AMBIGUOUS':
      acc.ambiguous++;
      break;
    case 'OPEN':
      acc.open++;
      break;
    case 'SKIPPED':
      acc.skipped++;
      break;
    default:
      if (ERROR_TRADE_STATUSES.has(trade.status)) {
        acc.errors++;
      }
      break;
  }
}

function finalizeMetrics(acc: GroupAccumulator, config: BacktestConfig) {
  const resolvedTrades = acc.targetHit + acc.stoplossHit;
  const winRatePct = resolvedTrades > 0 ? (acc.targetHit / resolvedTrades) * 100 : null;
  const avgDaysToTarget = acc.targetHit > 0 ? acc.targetDaysSum / acc.targetHit : null;
  const avgDaysToStoploss = acc.stoplossHit > 0 ? acc.stoplossDaysSum / acc.stoplossHit : null;
  const avgDaysToHit =
    resolvedTrades > 0 ? (acc.targetDaysSum + acc.stoplossDaysSum) / resolvedTrades : null;
  const theoreticalExpectancyPct =
    resolvedTrades > 0
      ? (acc.targetHit / resolvedTrades) * config.targetPct -
        (acc.stoplossHit / resolvedTrades) * config.stoplossPct
      : null;

  return {
    totalSignals: acc.totalSignals,
    targetHit: acc.targetHit,
    stoplossHit: acc.stoplossHit,
    ambiguous: acc.ambiguous,
    open: acc.open,
    errors: acc.errors,
    skipped: acc.skipped,
    resolvedTrades,
    winRatePct,
    avgDaysToTarget,
    avgDaysToStoploss,
    avgDaysToHit,
    theoreticalExpectancyPct,
  };
}

/**
 * Aggregates trade results per unique normalized stock symbol, preserving Sector & Market Cap.
 * Sorted by totalSignals descending, then symbol ascending.
 */
export function aggregateByStock(
  trades: readonly TradeResult[],
  config: BacktestConfig,
): StockSummary[] {
  const bySymbol = new Map<
    string,
    {
      symbol: string;
      yahooSymbol: string;
      sector: string;
      marketCap: string;
      acc: GroupAccumulator;
    }
  >();

  for (const trade of trades) {
    if (!trade.symbol) {
      continue;
    }

    let group = bySymbol.get(trade.symbol);
    if (!group) {
      group = {
        symbol: trade.symbol,
        yahooSymbol: trade.yahooSymbol,
        sector: trade.sector,
        marketCap: trade.marketCap,
        acc: createAccumulator(),
      };
      bySymbol.set(trade.symbol, group);
    } else {
      if (!group.sector && trade.sector) group.sector = trade.sector;
      if (!group.marketCap && trade.marketCap) group.marketCap = trade.marketCap;
    }

    recordTrade(group.acc, trade);
  }

  const summaries: StockSummary[] = [];
  for (const group of bySymbol.values()) {
    summaries.push({
      symbol: group.symbol,
      yahooSymbol: group.yahooSymbol,
      sector: group.sector,
      marketCap: group.marketCap,
      ...finalizeMetrics(group.acc, config),
    });
  }

  summaries.sort((a, b) => {
    if (b.totalSignals !== a.totalSignals) {
      return b.totalSignals - a.totalSignals;
    }
    return a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0;
  });

  return summaries;
}

/**
 * Aggregates overall backtest KPIs across all trade rows.
 */
export function aggregateOverall(
  trades: readonly TradeResult[],
  config: BacktestConfig,
): OverallSummary {
  const acc = createAccumulator();
  const uniqueSymbols = new Set<string>();

  for (const trade of trades) {
    recordTrade(acc, trade);
    if (trade.symbol) {
      uniqueSymbols.add(trade.symbol);
    }
  }

  const metrics = finalizeMetrics(acc, config);
  const validTrades = acc.targetHit + acc.stoplossHit + acc.ambiguous + acc.open;

  return {
    ...metrics,
    validTrades,
    uniqueStocks: uniqueSymbols.size,
  };
}
