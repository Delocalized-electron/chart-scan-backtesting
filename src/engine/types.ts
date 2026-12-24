export type DateFormatMode = 'DMY' | 'MDY';

export interface OhlcCandle {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type RawOhlcTuple = [
  date: string,
  open: number,
  high: number,
  low: number,
  close: number,
];

export interface OhlcFilePayload {
  s: string;
  y: string;
  u: string;
  c: RawOhlcTuple[];
}

export interface DataManifest {
  schemaVersion: number;
  dataVersion: string;
  updatedAtIst: string;
  lastTradingDate: string;
  lookbackYears: number;
  symbolCount: number;
  aliases: Record<string, string>;
  slugOverrides: Record<string, string>;
  symbols: string[];
}

export interface ColumnMapping {
  date: string;
  symbol: string;
  marketcapname?: string;
  sector?: string;
}

export interface NormalizedSymbol {
  isValid: boolean;
  rawSymbol: string;
  symbol: string;
  yahooSymbol: string;
  fileSlug: string;
  aliasNote?: string;
}

export interface ParsedSignalRow {
  rowNumber: number;
  rawDate: string;
  date: string | null;
  rawSymbol: string;
  symbol: string;
  yahooSymbol: string;
  fileSlug: string;
  marketCap: string;
  sector: string;
  aliasNote?: string;
  parseError?: string;
}

export interface FileParseOptions {
  dateFormatMode?: DateFormatMode;
  columnMappingOverride?: ColumnMapping;
  aliases?: Record<string, string>;
  slugOverrides?: Record<string, string>;
}

export interface FileParseResult {
  rows: ParsedSignalRow[];
  headers: string[];
  detectedMapping: Partial<ColumnMapping>;
  needsColumnMapping: boolean;
  suspectedUsDateFormat: boolean;
  dateFormatMode: DateFormatMode;
  hasDuplicateSignals: boolean;
  duplicateSignalCount: number;
  largeFileWarning: boolean;
  fileError?: string;
}

export type TradeStatus =
  | 'TARGET_HIT'
  | 'STOPLOSS_HIT'
  | 'AMBIGUOUS'
  | 'OPEN'
  | 'NON_TRADING_DATE'
  | 'FUTURE_DATE'
  | 'SYMBOL_NOT_FOUND'
  | 'DATA_ERROR'
  | 'INVALID_ROW'
  | 'SKIPPED';

export interface BacktestConfig {
  targetPct: number;
  stoplossPct: number;
}

export interface BacktestOptions {
  todayIst?: string;
  lastTradingDate?: string;
  failedSymbols?: ReadonlySet<string>;
}

export interface TradeResult {
  rowNumber: number;
  entryDate: string | null;
  rawDate: string;
  rawSymbol: string;
  symbol: string;
  yahooSymbol: string;
  marketCap: string;
  sector: string;
  entryClose: number | null;
  targetPrice: number | null;
  stoplossPrice: number | null;
  status: TradeStatus;
  hitDate: string | null;
  tradingDaysHeld: number | null;
  calendarDaysHeld: number | null;
  exitOrCurrentPrice: number | null;
  returnPct: number | null;
  gapFlag: boolean;
  notes: string;
}

export interface StockSummary {
  symbol: string;
  yahooSymbol: string;
  sector: string;
  marketCap: string;
  totalSignals: number;
  targetHit: number;
  stoplossHit: number;
  ambiguous: number;
  open: number;
  errors: number;
  skipped: number;
  resolvedTrades: number;
  winRatePct: number | null;
  avgDaysToTarget: number | null;
  avgDaysToStoploss: number | null;
  avgDaysToHit: number | null;
  theoreticalExpectancyPct: number | null;
}

export interface OverallSummary {
  totalSignals: number;
  validTrades: number;
  uniqueStocks: number;
  targetHit: number;
  stoplossHit: number;
  ambiguous: number;
  open: number;
  errors: number;
  skipped: number;
  resolvedTrades: number;
  winRatePct: number | null;
  avgDaysToTarget: number | null;
  avgDaysToStoploss: number | null;
  avgDaysToHit: number | null;
  theoreticalExpectancyPct: number | null;
}
