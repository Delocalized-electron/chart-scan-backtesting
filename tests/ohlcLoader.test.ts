import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataManifest, OhlcFilePayload } from '../src/engine/types';
import { OhlcIndexedDbCache } from '../src/services/ohlcCache';
import {
  clearManifestSessionCache,
  loadManifest,
  loadOhlcForSymbols,
  MAX_CONCURRENT_FETCHES,
  resolveDataBaseUrl,
  type OhlcLoadProgress,
} from '../src/services/ohlcLoader';

let dbSeq = 0;
function makeFreshCache(): OhlcIndexedDbCache {
  dbSeq += 1;
  return new OhlcIndexedDbCache(`loader-test-db-${Date.now()}-${dbSeq}`);
}

function makeManifest(overrides: Partial<DataManifest> = {}): DataManifest {
  const symbols = overrides.symbols ?? ['RELIANCE', 'M&M', 'TCS', 'ETERNAL'];
  return {
    schemaVersion: 1,
    dataVersion: '2025-07-25T11:15:00Z',
    updatedAtIst: '2025-07-25 16:45 IST',
    lastTradingDate: overrides.lastTradingDate ?? '2025-07-25',
    lookbackYears: 5,
    symbolCount: symbols.length,
    aliases: { ZOMATO: 'ETERNAL' },
    slugOverrides: { 'M&M': 'M_AND_M', ...(overrides.slugOverrides ?? {}) },
    symbols,
  };
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makePayload(symbol: string, lastDate = '2025-07-25'): OhlcFilePayload {
  return {
    s: symbol,
    y: `${symbol}.NS`,
    u: lastDate,
    c: [
      ['2025-07-24', 100, 104, 98, 102],
      [lastDate, 102, 106, 101, 105],
    ],
  };
}

describe('ohlcLoader', () => {
  beforeEach(() => {
    clearManifestSessionCache();
    vi.unstubAllEnvs();
  });

  it('respects VITE_DATA_BASE_URL, strips trailing slashes, and caches manifest once per session', async () => {
    vi.stubEnv('VITE_DATA_BASE_URL', 'https://cdn.example.com/nse/');
    expect(resolveDataBaseUrl()).toBe('https://cdn.example.com/nse');

    const manifest = makeManifest();
    const fetchMock = vi.fn<typeof fetch>(async () => makeJsonResponse(manifest));

    const first = await loadManifest({ fetchImpl: fetchMock });
    const second = await loadManifest({ fetchImpl: fetchMock });

    expect(first).toEqual(manifest);
    expect(second).toEqual(manifest);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://cdn.example.com/nse/data/manifest.json');
  });

  it('short-circuits symbols absent from manifest.symbols with 0 HTTP requests', async () => {
    const manifest = makeManifest({ symbols: ['RELIANCE', 'M&M'] });
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.endsWith('/data/manifest.json')) return makeJsonResponse(manifest);
      if (url.includes('/data/ohlc/RELIANCE.json')) return makeJsonResponse(makePayload('RELIANCE'));
      if (url.includes('/data/ohlc/M_AND_M.json')) return makeJsonResponse(makePayload('M&M'));
      return new Response('Not Found', { status: 404 });
    });

    const cache = makeFreshCache();
    const result = await loadOhlcForSymbols(
      ['RELIANCE', 'M&M', 'DELISTED1', 'BRANDNEWIPO'],
      { fetchImpl: fetchMock, cache, retryDelayMs: 0 },
    );

    expect(result.missingSymbols).toEqual(new Set(['DELISTED1', 'BRANDNEWIPO']));
    expect(result.failedSymbols.size).toBe(0);
    expect(result.ohlcBySymbol.has('RELIANCE')).toBe(true);
    expect(result.ohlcBySymbol.has('M&M')).toBe(true);
    expect(requestedUrls).toEqual([
      '/data/manifest.json',
      '/data/ohlc/RELIANCE.json?v=2025-07-25',
      '/data/ohlc/M_AND_M.json?v=2025-07-25',
    ]);

    await cache.close();
  });

  it('serves matching lastTradingDate from L1 IndexedDB with 0 HTTP fetches and re-fetches when stale', async () => {
    const manifestDay1 = makeManifest({ symbols: ['RELIANCE', 'TCS'], lastTradingDate: '2025-07-25' });
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes('/data/ohlc/RELIANCE.json')) return makeJsonResponse(makePayload('RELIANCE', '2025-07-25'));
      if (url.includes('/data/ohlc/TCS.json')) return makeJsonResponse(makePayload('TCS', '2025-07-25'));
      return new Response('Not Found', { status: 404 });
    });

    const cache = makeFreshCache();
    const cold = await loadOhlcForSymbols(['RELIANCE', 'TCS'], {
      manifest: manifestDay1,
      fetchImpl: fetchMock,
      cache,
      retryDelayMs: 0,
    });
    expect(cold.fromCacheCount).toBe(0);
    expect(cold.fetchedCount).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Warm repeat run with same lastTradingDate -> 0 network requests
    fetchMock.mockClear();
    const progressUpdates: OhlcLoadProgress[] = [];
    const warm = await loadOhlcForSymbols(['RELIANCE', 'TCS'], {
      manifest: manifestDay1,
      fetchImpl: fetchMock,
      cache,
      retryDelayMs: 0,
      onProgress: (p) => progressUpdates.push({ ...p }),
    });
    expect(fetchMock).toHaveBeenCalledTimes(0);
    expect(warm.fromCacheCount).toBe(2);
    expect(warm.fetchedCount).toBe(0);
    expect(warm.ohlcBySymbol.get('RELIANCE')).toHaveLength(2);
    expect(progressUpdates[progressUpdates.length - 1]).toEqual({
      loaded: 2,
      total: 2,
      fromCache: 2,
      failed: 0,
    });

    // Next trading day deploy invalidates L1 cache automatically
    const manifestDay2 = makeManifest({ symbols: ['RELIANCE', 'TCS'], lastTradingDate: '2025-07-28' });
    const staleRefresh = await loadOhlcForSymbols(['RELIANCE', 'TCS'], {
      manifest: manifestDay2,
      fetchImpl: fetchMock,
      cache,
      retryDelayMs: 0,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(staleRefresh.fromCacheCount).toBe(0);
    expect(staleRefresh.fetchedCount).toBe(2);

    await cache.close();
  });

  it('caps parallel downloads at MAX_CONCURRENT_FETCHES (<= 12)', async () => {
    const symbols = Array.from({ length: 30 }, (_, i) => `SYM${i}`);
    const manifest = makeManifest({ symbols });

    let active = 0;
    let peak = 0;

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;

      const url = String(input);
      const match = /\/data\/ohlc\/([^.]+)\.json/.exec(url);
      const sym = match?.[1] ?? 'UNKNOWN';
      return makeJsonResponse(makePayload(sym));
    });

    const cache = makeFreshCache();
    const result = await loadOhlcForSymbols(symbols, {
      manifest,
      fetchImpl: fetchMock,
      cache,
      retryDelayMs: 0,
    });

    expect(result.fetchedCount).toBe(30);
    expect(result.failedSymbols.size).toBe(0);
    expect(peak).toBeLessThanOrEqual(MAX_CONCURRENT_FETCHES);
    expect(peak).toBeGreaterThan(1);

    await cache.close();
  });

  it('auto-retries once on transient failure and isolates persistent failures to failedSymbols', async () => {
    const manifest = makeManifest({ symbols: ['FLAKY', 'BROKEN', 'HEALTHY'] });
    const attemptCount = new Map<string, number>();

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes('FLAKY')) {
        const count = (attemptCount.get('FLAKY') ?? 0) + 1;
        attemptCount.set('FLAKY', count);
        if (count === 1) throw new Error('Transient network reset');
        return makeJsonResponse(makePayload('FLAKY'));
      }
      if (url.includes('BROKEN')) {
        const count = (attemptCount.get('BROKEN') ?? 0) + 1;
        attemptCount.set('BROKEN', count);
        return new Response('Server Error', { status: 503 });
      }
      return makeJsonResponse(makePayload('HEALTHY'));
    });

    const cache = makeFreshCache();
    const progressEvents: OhlcLoadProgress[] = [];
    const result = await loadOhlcForSymbols(['FLAKY', 'BROKEN', 'HEALTHY'], {
      manifest,
      fetchImpl: fetchMock,
      cache,
      retryDelayMs: 0,
      onProgress: (p) => progressEvents.push({ ...p }),
    });

    expect(attemptCount.get('FLAKY')).toBe(2);
    expect(attemptCount.get('BROKEN')).toBe(2);
    expect(result.ohlcBySymbol.has('FLAKY')).toBe(true);
    expect(result.ohlcBySymbol.has('HEALTHY')).toBe(true);
    expect(result.failedSymbols).toEqual(new Set(['BROKEN']));
    expect(progressEvents[progressEvents.length - 1]).toEqual({
      loaded: 2,
      total: 3,
      fromCache: 0,
      failed: 1,
    });

    await cache.close();
  });

  it('aborts cleanly via AbortSignal without retrying or starting remaining symbols', async () => {
    const symbols = Array.from({ length: 20 }, (_, i) => `ABT${i}`);
    const manifest = makeManifest({ symbols });
    const controller = new AbortController();
    let started = 0;

    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      started += 1;
      if (started === 3) {
        controller.abort();
      }
      return new Promise<Response>((resolve, reject) => {
        const onAbort = () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        };
        if (init?.signal?.aborted) {
          onAbort();
          return;
        }
        init?.signal?.addEventListener('abort', onAbort, { once: true });
        setTimeout(() => resolve(makeJsonResponse(makePayload('ABT0'))), 50);
      });
    });

    const cache = makeFreshCache();
    await expect(
      loadOhlcForSymbols(symbols, {
        manifest,
        fetchImpl: fetchMock,
        cache,
        concurrency: 2,
        retryDelayMs: 0,
        signal: controller.signal,
      }),
    ).rejects.toThrow();

    expect(started).toBeLessThan(symbols.length);
    await cache.close();
  });
});
