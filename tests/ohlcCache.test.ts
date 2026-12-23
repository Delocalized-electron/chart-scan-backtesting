import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OhlcCandle } from '../src/engine/types';
import { OhlcIndexedDbCache } from '../src/services/ohlcCache';

const SAMPLE_CANDLES: OhlcCandle[] = [
  { date: '2025-07-04', open: 1512, high: 1532, low: 1506, close: 1520 },
  { date: '2025-07-07', open: 1525, high: 1550, low: 1518, close: 1545 },
];

let dbCounter = 0;
function nextDbName(): string {
  dbCounter += 1;
  return `chartink-test-db-${Date.now()}-${dbCounter}`;
}

describe('ohlcCache', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('stores, reads, updates, batch-reads, and clears OHLC records in IndexedDB', async () => {
    const cache = new OhlcIndexedDbCache(nextDbName());

    expect(await cache.get('RELIANCE')).toBeNull();

    await cache.put({
      symbol: 'RELIANCE',
      lastTradingDate: '2025-07-07',
      candles: SAMPLE_CANDLES,
    });

    const single = await cache.get('RELIANCE');
    expect(single).toEqual({
      symbol: 'RELIANCE',
      lastTradingDate: '2025-07-07',
      candles: SAMPLE_CANDLES,
    });

    await cache.putMany([
      {
        symbol: 'M&M',
        lastTradingDate: '2025-07-07',
        candles: [{ date: '2025-07-07', open: 3100, high: 3200, low: 3080, close: 3180 }],
      },
      {
        symbol: 'RELIANCE',
        lastTradingDate: '2025-07-08',
        candles: [
          ...SAMPLE_CANDLES,
          { date: '2025-07-08', open: 1548, high: 1580, low: 1540, close: 1572 },
        ],
      },
    ]);

    const batch = await cache.getMany(['RELIANCE', 'M&M', 'MISSING']);
    expect(batch.size).toBe(2);
    expect(batch.get('RELIANCE')?.lastTradingDate).toBe('2025-07-08');
    expect(batch.get('RELIANCE')?.candles).toHaveLength(3);
    expect(batch.get('M&M')?.candles).toHaveLength(1);
    expect(batch.has('MISSING')).toBe(false);

    await cache.clear();
    expect(await cache.get('RELIANCE')).toBeNull();
    expect(await cache.get('M&M')).toBeNull();

    await cache.close();
  });

  it('degrades to a safe no-op when IndexedDB is unavailable', async () => {
    const originalIdb = globalThis.indexedDB;
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    try {
      const cache = new OhlcIndexedDbCache(nextDbName());
      await expect(
        cache.put({
          symbol: 'TCS',
          lastTradingDate: '2025-07-07',
          candles: SAMPLE_CANDLES,
        }),
      ).resolves.toBeUndefined();
      expect(await cache.get('TCS')).toBeNull();
      expect((await cache.getMany(['TCS'])).size).toBe(0);
      await expect(cache.clear()).resolves.toBeUndefined();
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: originalIdb,
        configurable: true,
        writable: true,
      });
    }
  });
});
