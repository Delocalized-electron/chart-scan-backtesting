import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import {
  MAX_FILE_SIZE_BYTES,
  parseBacktestFile,
  parseCsvText,
  parseWorkbookBuffer,
} from '../src/engine/fileParser';

describe('fileParser', () => {
  it('parses standard Chartink CSV with UTF-8 BOM and preserves 1-based row numbers', () => {
    const csv = [
      '\uFEFFdate,symbol,marketcapname,sector',
      '04-07-2025,RELIANCE,Large Cap,Oil Gas & Consumable Fuels',
      '',
      '04-07-2025,M&M,Large Cap,Automobile and Auto Components',
      '07-07-2025,ZOMATO,Large Cap,Consumer Services',
      '',
    ].join('\n');

    const result = parseCsvText(csv);
    expect(result.fileError).toBeUndefined();
    expect(result.needsColumnMapping).toBe(false);
    expect(result.suspectedUsDateFormat).toBe(false);
    expect(result.rows).toHaveLength(3);

    expect(result.rows[0]).toMatchObject({
      rowNumber: 2,
      date: '2025-07-04',
      symbol: 'RELIANCE',
      fileSlug: 'RELIANCE',
      marketCap: 'Large Cap',
      sector: 'Oil Gas & Consumable Fuels',
    });

    // Row 3 was blank, so M&M stays at spreadsheet row 4
    expect(result.rows[1]).toMatchObject({
      rowNumber: 4,
      date: '2025-07-04',
      symbol: 'M&M',
      fileSlug: 'M_AND_M',
    });

    expect(result.rows[2]).toMatchObject({
      rowNumber: 5,
      date: '2025-07-07',
      rawSymbol: 'ZOMATO',
      symbol: 'ETERNAL',
      aliasNote: 'Mapped ZOMATO -> ETERNAL',
    });
  });

  it('matches case-insensitive header aliases', () => {
    const csv = [
      'Signal Date,NSE Code,Market Cap,Industry',
      '04/07/2025,tcs-eq,Large Cap,IT Services',
    ].join('\n');

    const result = parseCsvText(csv);
    expect(result.needsColumnMapping).toBe(false);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      date: '2025-07-04',
      symbol: 'TCS',
      marketCap: 'Large Cap',
      sector: 'IT Services',
    });
  });

  it('flags needsColumnMapping when required columns are not auto-detected and supports override', () => {
    const csv = ['col_a,col_b,col_c', '04-07-2025,INFY,IT'].join('\n');

    const initial = parseCsvText(csv);
    expect(initial.needsColumnMapping).toBe(true);
    expect(initial.headers).toEqual(['col_a', 'col_b', 'col_c']);

    const remapped = parseCsvText(csv, {
      columnMappingOverride: {
        date: 'col_a',
        symbol: 'col_b',
        sector: 'col_c',
      },
    });
    expect(remapped.needsColumnMapping).toBe(false);
    expect(remapped.rows[0]).toMatchObject({
      date: '2025-07-04',
      symbol: 'INFY',
      sector: 'IT',
    });
  });

  it('isolates malformed rows as parseError without aborting valid rows', () => {
    const csv = [
      'date,symbol,marketcapname,sector',
      '04-07-2025,RELIANCE,Large Cap,Energy',
      'invalid-date,TCS,Large Cap,IT',
      '07-07-2025,,Large Cap,IT',
      '08-07-2025,INFY,Large Cap,IT',
    ].join('\n');

    const result = parseCsvText(csv);
    expect(result.rows).toHaveLength(4);
    expect(result.rows[0].parseError).toBeUndefined();
    expect(result.rows[1].parseError).toContain('Invalid date format');
    expect(result.rows[1].symbol).toBe('TCS');
    expect(result.rows[2].parseError).toContain('Missing stock symbol');
    expect(result.rows[2].date).toBe('2025-07-07');
    expect(result.rows[3].parseError).toBeUndefined();
  });

  it('preserves duplicate (date, symbol) rows independently and sets duplicate count badge', () => {
    const csv = [
      'date,symbol',
      '04-07-2025,RELIANCE',
      '04-07-2025,RELIANCE',
      '07-07-2025,RELIANCE',
    ].join('\n');

    const result = parseCsvText(csv);
    expect(result.rows).toHaveLength(3);
    expect(result.hasDuplicateSignals).toBe(true);
    expect(result.duplicateSignalCount).toBe(1);
  });

  it('flags suspected US date format and allows MDY re-parse', () => {
    const csv = ['date,symbol', '07/25/2025,RELIANCE', '07/04/2025,TCS'].join('\n');

    const dmy = parseCsvText(csv, { dateFormatMode: 'DMY' });
    expect(dmy.suspectedUsDateFormat).toBe(true);
    expect(dmy.rows[0].parseError).toContain('Invalid date format');

    const mdy = parseCsvText(csv, { dateFormatMode: 'MDY' });
    expect(mdy.suspectedUsDateFormat).toBe(true);
    expect(mdy.rows[0].date).toBe('2025-07-25');
    expect(mdy.rows[1].date).toBe('2025-07-04');
  });

  it('parses .xlsx workbook with Excel numeric serial dates accurately', async () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['date', 'symbol', 'marketcapname', 'sector'],
      [45842, 'RELIANCE', 'Large Cap', 'Energy'], // 2025-07-04
      ['07-07-2025', 'M&M', 'Large Cap', 'Auto'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Backtest');
    const arrayBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const direct = parseWorkbookBuffer(arrayBuf);
    expect(direct.rows).toHaveLength(2);
    expect(direct.rows[0]).toMatchObject({
      rowNumber: 2,
      date: '2025-07-04',
      symbol: 'RELIANCE',
    });
    expect(direct.rows[1]).toMatchObject({
      rowNumber: 3,
      date: '2025-07-07',
      symbol: 'M&M',
      fileSlug: 'M_AND_M',
    });

    const viaUnified = await parseBacktestFile({
      name: 'chartink_export.xlsx',
      size: arrayBuf.byteLength,
      data: arrayBuf,
    });
    expect(viaUnified.rows).toHaveLength(2);
    expect(viaUnified.rows[0].date).toBe('2025-07-04');
  });

  it('rejects files larger than 10 MB and unsupported extensions', async () => {
    const tooLarge = await parseBacktestFile({
      name: 'huge.csv',
      size: MAX_FILE_SIZE_BYTES + 1,
      data: '',
    });
    expect(tooLarge.fileError).toContain('10 MB');

    const badExt = await parseBacktestFile({
      name: 'notes.pdf',
      size: 1024,
      data: '',
    });
    expect(badExt.fileError).toContain('Unsupported file format');
  });

  it('parses the bundled 50-row sampleChartink.csv cleanly with zero errors', () => {
    const samplePath = resolve(process.cwd(), 'src/data/sampleChartink.csv');
    const csvText = readFileSync(samplePath, 'utf-8');
    const result = parseCsvText(csvText);

    expect(result.fileError).toBeUndefined();
    expect(result.needsColumnMapping).toBe(false);
    expect(result.rows).toHaveLength(50);
    expect(result.rows.every((r) => !r.parseError && r.date !== null && r.symbol !== '')).toBe(
      true,
    );
  });
});
