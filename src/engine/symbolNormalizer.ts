import defaultAliasesJson from '../data/nseAliases.json';
import type { NormalizedSymbol } from './types';

export const DEFAULT_NSE_ALIASES: Readonly<Record<string, string>> = defaultAliasesJson;

const EXCHANGE_OR_SERIES_SUFFIX_RE = /(?:\.NS|\.BO|-EQ|-BE|-BZ|-SM|-ST)$/;

/**
 * Deterministically converts a canonical NSE symbol to a static-hosting safe filename slug.
 * Must stay identical to the Python EOD pipeline slugger:
 * - '&' -> '_AND_'
 * - Preserve [A-Z0-9_-]; replace any other character with '_'
 */
export function symbolToFileSlug(symbol: string): string {
  const normalized = symbol.trim().toUpperCase();
  if (!normalized) return '';
  return normalized.replace(/&/g, '_AND_').replace(/[^A-Z0-9_-]/g, '_');
}

/**
 * Normalizes a raw Chartink/Excel stock symbol into its canonical NSE symbol, Yahoo ticker,
 * deterministic static file slug, and optional alias note.
 */
export function normalizeSymbol(
  rawSymbol: unknown,
  runtimeAliases?: Readonly<Record<string, string>>,
  slugOverrides?: Readonly<Record<string, string>>,
): NormalizedSymbol {
  const rawStr = rawSymbol === null || rawSymbol === undefined ? '' : String(rawSymbol);
  let cleaned = rawStr.trim().replace(/^["']+|["']+$/g, '').trim().toUpperCase();

  while (EXCHANGE_OR_SERIES_SUFFIX_RE.test(cleaned)) {
    cleaned = cleaned.replace(EXCHANGE_OR_SERIES_SUFFIX_RE, '');
  }

  cleaned = cleaned.trim();

  if (!cleaned || !/[A-Z0-9]/.test(cleaned)) {
    return {
      isValid: false,
      rawSymbol: rawStr.trim(),
      symbol: '',
      yahooSymbol: '',
      fileSlug: '',
    };
  }

  let canonical = cleaned;
  let aliasNote: string | undefined;

  const mapped = runtimeAliases?.[cleaned] ?? DEFAULT_NSE_ALIASES[cleaned];
  if (mapped && mapped.toUpperCase() !== cleaned) {
    canonical = mapped.toUpperCase();
    aliasNote = `Mapped ${cleaned} -> ${canonical}`;
  }

  const fileSlug = slugOverrides?.[canonical] ?? symbolToFileSlug(canonical);

  return {
    isValid: true,
    rawSymbol: rawStr.trim(),
    symbol: canonical,
    yahooSymbol: `${canonical}.NS`,
    fileSlug,
    aliasNote,
  };
}
