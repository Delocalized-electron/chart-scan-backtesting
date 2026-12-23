import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { OhlcCandle } from '../engine/types';

export const DEFAULT_OHLC_DB_NAME = 'chartink-analyzer-db';
export const OHLC_STORE_NAME = 'ohlc_v1';
const OHLC_DB_VERSION = 1;

export interface CachedOhlcRecord {
  symbol: string;
  lastTradingDate: string;
  candles: OhlcCandle[];
}

export interface OhlcCacheLike {
  get(symbol: string): Promise<CachedOhlcRecord | null>;
  getMany(symbols: readonly string[]): Promise<Map<string, CachedOhlcRecord>>;
  put(record: CachedOhlcRecord): Promise<void>;
  putMany(records: readonly CachedOhlcRecord[]): Promise<void>;
  clear(): Promise<void>;
  close(): Promise<void>;
}

interface ChartinkAnalyzerDbSchema extends DBSchema {
  [OHLC_STORE_NAME]: {
    key: string;
    value: CachedOhlcRecord;
  };
}

function isIndexedDbAvailable(): boolean {
  try {
    return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined' && globalThis.indexedDB !== null;
  } catch {
    return false;
  }
}

/**
 * L1 browser IndexedDB cache for per-symbol OHLC candles, gated by manifest.lastTradingDate.
 * Gracefully degrades to a silent no-op if IndexedDB is blocked or unavailable.
 */
export class OhlcIndexedDbCache implements OhlcCacheLike {
  private readonly dbName: string;
  private dbPromise: Promise<IDBPDatabase<ChartinkAnalyzerDbSchema> | null> | null = null;
  private disabled = false;

  constructor(dbName: string = DEFAULT_OHLC_DB_NAME) {
    this.dbName = dbName;
  }

  private async getDb(): Promise<IDBPDatabase<ChartinkAnalyzerDbSchema> | null> {
    if (this.disabled || !isIndexedDbAvailable()) {
      return null;
    }

    if (!this.dbPromise) {
      this.dbPromise = openDB<ChartinkAnalyzerDbSchema>(this.dbName, OHLC_DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(OHLC_STORE_NAME)) {
            db.createObjectStore(OHLC_STORE_NAME, { keyPath: 'symbol' });
          }
        },
      }).catch(() => {
        this.disabled = true;
        return null;
      });
    }

    return this.dbPromise;
  }

  async get(symbol: string): Promise<CachedOhlcRecord | null> {
    const db = await this.getDb();
    if (!db) return null;
    try {
      const record = await db.get(OHLC_STORE_NAME, symbol);
      return record ?? null;
    } catch {
      return null;
    }
  }

  async getMany(symbols: readonly string[]): Promise<Map<string, CachedOhlcRecord>> {
    const result = new Map<string, CachedOhlcRecord>();
    if (symbols.length === 0) return result;

    const db = await this.getDb();
    if (!db) return result;

    try {
      const tx = db.transaction(OHLC_STORE_NAME, 'readonly');
      const store = tx.objectStore(OHLC_STORE_NAME);
      const reads = symbols.map((sym) => store.get(sym));
      const records = await Promise.all(reads);
      await tx.done;

      for (let i = 0; i < symbols.length; i++) {
        const rec = records[i];
        if (rec) {
          result.set(symbols[i], rec);
        }
      }
    } catch {
      return result;
    }

    return result;
  }

  async put(record: CachedOhlcRecord): Promise<void> {
    const db = await this.getDb();
    if (!db) return;
    try {
      await db.put(OHLC_STORE_NAME, record);
    } catch {
      // Ignore quota / private-browsing storage errors
    }
  }

  async putMany(records: readonly CachedOhlcRecord[]): Promise<void> {
    if (records.length === 0) return;
    const db = await this.getDb();
    if (!db) return;
    try {
      const tx = db.transaction(OHLC_STORE_NAME, 'readwrite');
      const store = tx.objectStore(OHLC_STORE_NAME);
      for (const record of records) {
        void store.put(record);
      }
      await tx.done;
    } catch {
      // Ignore quota / private-browsing storage errors
    }
  }

  async clear(): Promise<void> {
    const db = await this.getDb();
    if (!db) return;
    try {
      await db.clear(OHLC_STORE_NAME);
    } catch {
      // Ignore storage errors
    }
  }

  async close(): Promise<void> {
    if (!this.dbPromise) return;
    const db = await this.dbPromise;
    this.dbPromise = null;
    if (db) {
      db.close();
    }
  }
}

export const defaultOhlcCache = new OhlcIndexedDbCache();

export function getCachedOhlc(symbol: string): Promise<CachedOhlcRecord | null> {
  return defaultOhlcCache.get(symbol);
}

export function getCachedOhlcBatch(
  symbols: readonly string[],
): Promise<Map<string, CachedOhlcRecord>> {
  return defaultOhlcCache.getMany(symbols);
}

export function putCachedOhlc(record: CachedOhlcRecord): Promise<void> {
  return defaultOhlcCache.put(record);
}

export function putCachedOhlcBatch(records: readonly CachedOhlcRecord[]): Promise<void> {
  return defaultOhlcCache.putMany(records);
}

export function clearOhlcCache(): Promise<void> {
  return defaultOhlcCache.clear();
}
