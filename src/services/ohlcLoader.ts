import { decodeOhlcFile } from '../engine/backtestEngine';
import { symbolToFileSlug } from '../engine/symbolNormalizer';
import type { DataManifest, OhlcCandle, OhlcFilePayload } from '../engine/types';
import { defaultOhlcCache, type OhlcCacheLike } from './ohlcCache';

export const MAX_CONCURRENT_FETCHES = 12;
export const DEFAULT_RETRY_DELAY_MS = 500;

export interface OhlcLoadProgress {
  loaded: number;
  total: number;
  fromCache: number;
  failed: number;
}

export interface LoadManifestOptions {
  baseUrl?: string;
  forceRefresh?: boolean;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface LoadOhlcOptions {
  manifest?: DataManifest;
  baseUrl?: string;
  concurrency?: number;
  retryDelayMs?: number;
  onProgress?: (progress: OhlcLoadProgress) => void;
  signal?: AbortSignal;
  cache?: OhlcCacheLike;
  fetchImpl?: typeof fetch;
}

export interface OhlcLoadResult {
  manifest: DataManifest;
  ohlcBySymbol: Map<string, OhlcCandle[]>;
  missingSymbols: Set<string>;
  failedSymbols: Set<string>;
  fromCacheCount: number;
  fetchedCount: number;
}

const sessionManifestCache = new Map<string, DataManifest>();
const inFlightManifestRequests = new Map<string, Promise<DataManifest>>();

export function resolveDataBaseUrl(explicitBaseUrl?: string): string {
  const raw = explicitBaseUrl ?? import.meta.env.VITE_DATA_BASE_URL ?? '';
  return raw.trim().replace(/\/+$/, '');
}

export function clearManifestSessionCache(): void {
  sessionManifestCache.clear();
  inFlightManifestRequests.clear();
}

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function delayWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return signal?.aborted ? Promise.reject(createAbortError()) : Promise.resolve();
  }
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Fetches /data/manifest.json once per session (keyed by resolved base URL).
 */
export async function loadManifest(options: LoadManifestOptions = {}): Promise<DataManifest> {
  const baseUrl = resolveDataBaseUrl(options.baseUrl);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  if (!options.forceRefresh) {
    const cached = sessionManifestCache.get(baseUrl);
    if (cached) {
      return cached;
    }
    const existingInFlight = inFlightManifestRequests.get(baseUrl);
    if (existingInFlight && !options.signal) {
      return existingInFlight;
    }
  }

  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const url = `${baseUrl}/data/manifest.json`;
  const requestPromise = (async (): Promise<DataManifest> => {
    const response = await fetchImpl(url, { signal: options.signal });
    if (!response.ok) {
      throw new Error(`Failed to load market data manifest (${response.status} ${response.statusText})`);
    }
    const data = (await response.json()) as DataManifest;
    if (!data || !Array.isArray(data.symbols) || typeof data.lastTradingDate !== 'string') {
      throw new Error('Invalid market data manifest format');
    }
    sessionManifestCache.set(baseUrl, data);
    return data;
  })();

  if (!options.signal) {
    inFlightManifestRequests.set(baseUrl, requestPromise);
  }

  try {
    return await requestPromise;
  } finally {
    if (inFlightManifestRequests.get(baseUrl) === requestPromise) {
      inFlightManifestRequests.delete(baseUrl);
    }
  }
}

export function buildOhlcUrl(symbol: string, manifest: DataManifest, baseUrl: string): string {
  const slug = manifest.slugOverrides?.[symbol] ?? symbolToFileSlug(symbol);
  const version = encodeURIComponent(manifest.lastTradingDate);
  return `${baseUrl}/data/ohlc/${slug}.json?v=${version}`;
}

async function fetchSymbolWithRetry(
  symbol: string,
  manifest: DataManifest,
  baseUrl: string,
  fetchImpl: typeof fetch,
  retryDelayMs: number,
  signal?: AbortSignal,
): Promise<OhlcCandle[]> {
  const url = buildOhlcUrl(symbol, manifest, baseUrl);
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) {
      throw createAbortError();
    }

    try {
      const response = await fetchImpl(url, { signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} fetching ${symbol}`);
      }
      const payload = (await response.json()) as OhlcFilePayload;
      if (!payload || !Array.isArray(payload.c)) {
        throw new Error(`Malformed OHLC payload for ${symbol}`);
      }
      return decodeOhlcFile(payload);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) {
        throw createAbortError();
      }
      lastError = err;
      if (attempt === 0) {
        await delayWithSignal(retryDelayMs, signal);
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(`Failed to fetch OHLC for ${symbol}`);
}

/**
 * Loads daily OHLC candles for a list of canonical NSE symbols:
 * 1. Short-circuits symbols absent from manifest.symbols (0 HTTP calls -> SYMBOL_NOT_FOUND).
 * 2. Serves up-to-date symbols from L1 IndexedDB cache (0 bytes transferred).
 * 3. Downloads remaining symbols via HTTP/2 concurrency pool (max 12 concurrent) with 1 retry.
 */
export async function loadOhlcForSymbols(
  symbols: readonly string[],
  options: LoadOhlcOptions = {},
): Promise<OhlcLoadResult> {
  const baseUrl = resolveDataBaseUrl(options.baseUrl);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const cache = options.cache ?? defaultOhlcCache;
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const concurrency = Math.max(1, Math.min(options.concurrency ?? MAX_CONCURRENT_FETCHES, MAX_CONCURRENT_FETCHES));

  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const manifest =
    options.manifest ??
    (await loadManifest({
      baseUrl,
      signal: options.signal,
      fetchImpl,
    }));

  const uniqueSymbols: string[] = [];
  const seen = new Set<string>();
  for (const raw of symbols) {
    const clean = raw.trim().toUpperCase();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      uniqueSymbols.push(clean);
    }
  }

  const manifestSymbolSet = new Set(manifest.symbols);
  const ohlcBySymbol = new Map<string, OhlcCandle[]>();
  const missingSymbols = new Set<string>();
  const failedSymbols = new Set<string>();
  const availableSymbols: string[] = [];

  for (const sym of uniqueSymbols) {
    if (manifestSymbolSet.has(sym)) {
      availableSymbols.push(sym);
    } else {
      missingSymbols.add(sym);
    }
  }

  const total = availableSymbols.length;
  let loaded = 0;
  let fromCache = 0;
  let failed = 0;
  let fetchedCount = 0;

  const emitProgress = () => {
    options.onProgress?.({ loaded, total, fromCache, failed });
  };

  if (total === 0) {
    emitProgress();
    return {
      manifest,
      ohlcBySymbol,
      missingSymbols,
      failedSymbols,
      fromCacheCount: 0,
      fetchedCount: 0,
    };
  }

  const cachedMap = await cache.getMany(availableSymbols);
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const toFetch: string[] = [];
  for (const sym of availableSymbols) {
    const cached = cachedMap.get(sym);
    if (cached && cached.lastTradingDate === manifest.lastTradingDate && cached.candles.length > 0) {
      ohlcBySymbol.set(sym, cached.candles);
      fromCache++;
      loaded++;
    } else {
      toFetch.push(sym);
    }
  }

  emitProgress();

  if (toFetch.length > 0) {
    let nextIndex = 0;
    const workerCount = Math.min(concurrency, toFetch.length);

    const worker = async (): Promise<void> => {
      while (true) {
        if (options.signal?.aborted) {
          throw createAbortError();
        }
        const currentIndex = nextIndex++;
        if (currentIndex >= toFetch.length) {
          return;
        }

        const sym = toFetch[currentIndex];
        try {
          const candles = await fetchSymbolWithRetry(
            sym,
            manifest,
            baseUrl,
            fetchImpl,
            retryDelayMs,
            options.signal,
          );
          ohlcBySymbol.set(sym, candles);
          fetchedCount++;
          loaded++;
          await cache.put({
            symbol: sym,
            lastTradingDate: manifest.lastTradingDate,
            candles,
          });
          emitProgress();
        } catch (err) {
          if (isAbortError(err) || options.signal?.aborted) {
            throw createAbortError();
          }
          failedSymbols.add(sym);
          failed++;
          emitProgress();
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  }

  return {
    manifest,
    ohlcBySymbol,
    missingSymbols,
    failedSymbols,
    fromCacheCount: fromCache,
    fetchedCount,
  };
}
