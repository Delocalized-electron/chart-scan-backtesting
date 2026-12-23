import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NSE_ALIASES,
  normalizeSymbol,
  symbolToFileSlug,
} from '../src/engine/symbolNormalizer';

describe('symbolNormalizer', () => {
  it('trims whitespace, removes quotes, and uppercases symbols', () => {
    const result = normalizeSymbol('  reliance  ');
    expect(result).toEqual({
      isValid: true,
      rawSymbol: 'reliance',
      symbol: 'RELIANCE',
      yahooSymbol: 'RELIANCE.NS',
      fileSlug: 'RELIANCE',
      aliasNote: undefined,
    });

    expect(normalizeSymbol('"infy"').symbol).toBe('INFY');
  });

  it('strips exchange and series suffixes (.NS, .BO, -EQ, -BE, -BZ, -SM, -ST)', () => {
    expect(normalizeSymbol('TCS-EQ').symbol).toBe('TCS');
    expect(normalizeSymbol('INFY.NS').symbol).toBe('INFY');
    expect(normalizeSymbol('HDFCBANK.BO').symbol).toBe('HDFCBANK');
    expect(normalizeSymbol('SUZLON-BE').symbol).toBe('SUZLON');
    expect(normalizeSymbol('ABC-BZ').symbol).toBe('ABC');
    expect(normalizeSymbol('SMECO-SM').symbol).toBe('SMECO');
    expect(normalizeSymbol('TESTCO-ST').symbol).toBe('TESTCO');
    expect(normalizeSymbol('TCS-EQ.NS').symbol).toBe('TCS');
  });

  it('generates deterministic static file slugs for ampersand and hyphenated symbols', () => {
    expect(symbolToFileSlug('RELIANCE')).toBe('RELIANCE');
    expect(symbolToFileSlug('M&M')).toBe('M_AND_M');
    expect(symbolToFileSlug('M&MFIN')).toBe('M_AND_MFIN');
    expect(symbolToFileSlug('J&KBANK')).toBe('J_AND_KBANK');
    expect(symbolToFileSlug('BAJAJ-AUTO')).toBe('BAJAJ-AUTO');

    const mm = normalizeSymbol('M&M');
    expect(mm.symbol).toBe('M&M');
    expect(mm.yahooSymbol).toBe('M&M.NS');
    expect(mm.fileSlug).toBe('M_AND_M');

    const bajaj = normalizeSymbol('BAJAJ-AUTO');
    expect(bajaj.symbol).toBe('BAJAJ-AUTO');
    expect(bajaj.fileSlug).toBe('BAJAJ-AUTO');
  });

  it('maps curated NSE rename/merge aliases with transparent notes', () => {
    expect(Object.keys(DEFAULT_NSE_ALIASES).length).toBeGreaterThanOrEqual(12);

    const zomato = normalizeSymbol('ZOMATO');
    expect(zomato.symbol).toBe('ETERNAL');
    expect(zomato.yahooSymbol).toBe('ETERNAL.NS');
    expect(zomato.fileSlug).toBe('ETERNAL');
    expect(zomato.aliasNote).toBe('Mapped ZOMATO -> ETERNAL');

    const mcdowell = normalizeSymbol('MCDOWELL-N');
    expect(mcdowell.symbol).toBe('UNITDSPR');
    expect(mcdowell.aliasNote).toBe('Mapped MCDOWELL-N -> UNITDSPR');

    const ltfh = normalizeSymbol('L&TFH');
    expect(ltfh.symbol).toBe('LTF');
    expect(ltfh.fileSlug).toBe('LTF');
    expect(ltfh.aliasNote).toBe('Mapped L&TFH -> LTF');
  });

  it('respects runtime manifest aliases and slug overrides', () => {
    const custom = normalizeSymbol('OLDCO', { OLDCO: 'NEW&CO' }, { 'NEW&CO': 'CUSTOM_SLUG' });
    expect(custom.symbol).toBe('NEW&CO');
    expect(custom.fileSlug).toBe('CUSTOM_SLUG');
    expect(custom.aliasNote).toBe('Mapped OLDCO -> NEW&CO');
  });

  it('marks empty or punctuation-only symbols as invalid', () => {
    expect(normalizeSymbol('').isValid).toBe(false);
    expect(normalizeSymbol('   ').isValid).toBe(false);
    expect(normalizeSymbol('---').isValid).toBe(false);
    expect(normalizeSymbol(null).isValid).toBe(false);
  });
});
