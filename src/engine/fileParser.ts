import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { detectSuspectedUsDateFormat, parseDateValue } from './dateParser';
import { normalizeSymbol } from './symbolNormalizer';
import type {
  ColumnMapping,
  DateFormatMode,
  FileParseOptions,
  FileParseResult,
  ParsedSignalRow,
} from './types';

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const LARGE_FILE_ROW_WARNING_THRESHOLD = 5_000;

const DATE_HEADER_ALIASES = new Set([
  'date',
  'scan date',
  'signal date',
  'trade date',
  'entry date',
]);

const SYMBOL_HEADER_ALIASES = new Set([
  'symbol',
  'nse code',
  'stock',
  'ticker',
  'scrip',
  'tradingsymbol',
  'trading symbol',
]);

const MARKETCAP_HEADER_ALIASES = new Set([
  'marketcapname',
  'market cap',
  'marketcap',
  'cap',
  'mcap',
]);

const SECTOR_HEADER_ALIASES = new Set(['sector', 'industry', 'sector name']);

export interface FileInputLike {
  name: string;
  size: number;
  text?: () => Promise<string>;
  arrayBuffer?: () => Promise<ArrayBuffer>;
  data?: string | ArrayBuffer | Uint8Array;
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function normalizeHeaderKey(rawHeader: string): string {
  return stripBom(rawHeader)
    .trim()
    .toLowerCase()
    .replace(/[_\-./:()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectColumnMapping(headers: readonly string[]): Partial<ColumnMapping> {
  const mapping: Partial<ColumnMapping> = {};

  for (const header of headers) {
    const normalized = normalizeHeaderKey(header);
    if (!normalized) continue;

    if (!mapping.date && DATE_HEADER_ALIASES.has(normalized)) {
      mapping.date = header;
    } else if (!mapping.symbol && SYMBOL_HEADER_ALIASES.has(normalized)) {
      mapping.symbol = header;
    } else if (!mapping.marketcapname && MARKETCAP_HEADER_ALIASES.has(normalized)) {
      mapping.marketcapname = header;
    } else if (!mapping.sector && SECTOR_HEADER_ALIASES.has(normalized)) {
      mapping.sector = header;
    }
  }

  return mapping;
}

function isRowEmpty(cells: readonly unknown[]): boolean {
  for (const cell of cells) {
    if (cell !== null && cell !== undefined && String(cell).trim() !== '') {
      return false;
    }
  }
  return true;
}

function decodeCsvBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

function parseTabularGrid(grid: readonly (readonly unknown[])[], options: FileParseOptions = {}): FileParseResult {
  const dateFormatMode: DateFormatMode = options.dateFormatMode ?? 'DMY';

  let headerRowIdx = -1;
  for (let i = 0; i < grid.length; i++) {
    if (!isRowEmpty(grid[i])) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx === -1) {
    return {
      rows: [],
      headers: [],
      detectedMapping: {},
      needsColumnMapping: true,
      suspectedUsDateFormat: false,
      dateFormatMode,
      hasDuplicateSignals: false,
      duplicateSignalCount: 0,
      largeFileWarning: false,
      fileError: 'The uploaded file is empty.',
    };
  }

  const rawHeaderRow = grid[headerRowIdx];
  const headers = rawHeaderRow.map((cell, idx) => {
    const cleaned = stripBom(cell === null || cell === undefined ? '' : String(cell)).trim();
    return cleaned || `Column ${idx + 1}`;
  });

  const detectedMapping = detectColumnMapping(headers);
  const activeMapping: Partial<ColumnMapping> = options.columnMappingOverride
    ? {
        date: options.columnMappingOverride.date,
        symbol: options.columnMappingOverride.symbol,
        marketcapname: options.columnMappingOverride.marketcapname,
        sector: options.columnMappingOverride.sector,
      }
    : detectedMapping;

  const headerIndexMap = new Map<string, number>();
  headers.forEach((h, idx) => {
    if (!headerIndexMap.has(h)) {
      headerIndexMap.set(h, idx);
    }
  });

  const dateColIdx = activeMapping.date !== undefined ? headerIndexMap.get(activeMapping.date) : undefined;
  const symbolColIdx = activeMapping.symbol !== undefined ? headerIndexMap.get(activeMapping.symbol) : undefined;
  const mcapColIdx =
    activeMapping.marketcapname !== undefined ? headerIndexMap.get(activeMapping.marketcapname) : undefined;
  const sectorColIdx =
    activeMapping.sector !== undefined ? headerIndexMap.get(activeMapping.sector) : undefined;

  if (dateColIdx === undefined || symbolColIdx === undefined) {
    return {
      rows: [],
      headers,
      detectedMapping,
      needsColumnMapping: true,
      suspectedUsDateFormat: false,
      dateFormatMode,
      hasDuplicateSignals: false,
      duplicateSignalCount: 0,
      largeFileWarning: false,
    };
  }

  const nonEmptyEntries: Array<{ rowNumber: number; cells: readonly unknown[] }> = [];
  const rawDateCells: unknown[] = [];

  for (let i = headerRowIdx + 1; i < grid.length; i++) {
    const cells = grid[i];
    if (isRowEmpty(cells)) continue;
    nonEmptyEntries.push({ rowNumber: i + 1, cells });
    rawDateCells.push(cells[dateColIdx]);
  }

  const suspectedUsDateFormat = detectSuspectedUsDateFormat(rawDateCells);

  const seenSignalKeys = new Set<string>();
  let duplicateSignalCount = 0;

  const rows: ParsedSignalRow[] = nonEmptyEntries.map(({ rowNumber, cells }) => {
    const rawDateCell = cells[dateColIdx];
    const rawSymbolCell = cells[symbolColIdx];
    const rawMcapCell = mcapColIdx !== undefined ? cells[mcapColIdx] : '';
    const rawSectorCell = sectorColIdx !== undefined ? cells[sectorColIdx] : '';

    const rawDateStr = rawDateCell === null || rawDateCell === undefined ? '' : String(rawDateCell).trim();
    const dateResult = parseDateValue(rawDateCell, dateFormatMode);
    const normalizedSym = normalizeSymbol(rawSymbolCell, options.aliases, options.slugOverrides);

    const errors: string[] = [];
    if (!dateResult.isoDate) {
      errors.push(dateResult.error ?? `Invalid date format: '${rawDateStr}'`);
    }
    if (!normalizedSym.isValid) {
      errors.push('Missing stock symbol');
    }

    if (dateResult.isoDate && normalizedSym.isValid) {
      const key = `${dateResult.isoDate}|${normalizedSym.symbol}`;
      if (seenSignalKeys.has(key)) {
        duplicateSignalCount++;
      } else {
        seenSignalKeys.add(key);
      }
    }

    return {
      rowNumber,
      rawDate: rawDateStr,
      date: dateResult.isoDate,
      rawSymbol: normalizedSym.rawSymbol,
      symbol: normalizedSym.symbol,
      yahooSymbol: normalizedSym.yahooSymbol,
      fileSlug: normalizedSym.fileSlug,
      marketCap: rawMcapCell === null || rawMcapCell === undefined ? '' : String(rawMcapCell).trim(),
      sector: rawSectorCell === null || rawSectorCell === undefined ? '' : String(rawSectorCell).trim(),
      aliasNote: normalizedSym.aliasNote,
      parseError: errors.length > 0 ? errors.join('; ') : undefined,
    };
  });

  return {
    rows,
    headers,
    detectedMapping,
    needsColumnMapping: false,
    suspectedUsDateFormat,
    dateFormatMode,
    hasDuplicateSignals: duplicateSignalCount > 0,
    duplicateSignalCount,
    largeFileWarning: rows.length > LARGE_FILE_ROW_WARNING_THRESHOLD,
  };
}

/**
 * Parses CSV text directly using PapaParse (with UTF-8 BOM handling).
 */
export function parseCsvText(csvText: string, options: FileParseOptions = {}): FileParseResult {
  const cleanedText = stripBom(csvText);
  const parsed = Papa.parse<string[]>(cleanedText, {
    header: false,
    skipEmptyLines: false,
    dynamicTyping: false,
  });

  return parseTabularGrid(parsed.data, options);
}

/**
 * Parses an Excel (.xlsx / .xls) workbook buffer using SheetJS (xlsx).
 * Reads raw numeric serial dates so Excel date values are never timezone-shifted.
 */
export function parseWorkbookBuffer(
  buffer: ArrayBuffer | Uint8Array,
  options: FileParseOptions = {},
): FileParseResult {
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellDates: false,
    raw: true,
  });

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return {
      rows: [],
      headers: [],
      detectedMapping: {},
      needsColumnMapping: true,
      suspectedUsDateFormat: false,
      dateFormatMode: options.dateFormatMode ?? 'DMY',
      hasDuplicateSignals: false,
      duplicateSignalCount: 0,
      largeFileWarning: false,
      fileError: 'The Excel workbook contains no sheets.',
    };
  }

  const sheet = workbook.Sheets[firstSheetName];
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
    blankrows: true,
  });

  return parseTabularGrid(grid, options);
}

/**
 * Unified entry point for parsing uploaded .csv, .xlsx, or .xls files with size & format guards.
 */
export async function parseBacktestFile(
  file: FileInputLike,
  options: FileParseOptions = {},
): Promise<FileParseResult> {
  const dateFormatMode: DateFormatMode = options.dateFormatMode ?? 'DMY';

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      rows: [],
      headers: [],
      detectedMapping: {},
      needsColumnMapping: false,
      suspectedUsDateFormat: false,
      dateFormatMode,
      hasDuplicateSignals: false,
      duplicateSignalCount: 0,
      largeFileWarning: false,
      fileError: `File exceeds the maximum allowed size of 10 MB.`,
    };
  }

  const lowerName = file.name.toLowerCase();
  const isCsv = lowerName.endsWith('.csv');
  const isExcel = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');

  if (!isCsv && !isExcel) {
    return {
      rows: [],
      headers: [],
      detectedMapping: {},
      needsColumnMapping: false,
      suspectedUsDateFormat: false,
      dateFormatMode,
      hasDuplicateSignals: false,
      duplicateSignalCount: 0,
      largeFileWarning: false,
      fileError: `Unsupported file format '${file.name}'. Please upload a .csv, .xlsx, or .xls file.`,
    };
  }

  if (isCsv) {
    if (typeof file.data === 'string') {
      return parseCsvText(file.data, options);
    }
    if (file.data instanceof ArrayBuffer) {
      return parseCsvText(decodeCsvBytes(new Uint8Array(file.data)), options);
    }
    if (file.data instanceof Uint8Array) {
      return parseCsvText(decodeCsvBytes(file.data), options);
    }
    if (file.arrayBuffer) {
      const buf = await file.arrayBuffer();
      return parseCsvText(decodeCsvBytes(new Uint8Array(buf)), options);
    }
    if (file.text) {
      const txt = await file.text();
      return parseCsvText(txt, options);
    }
    throw new Error('Unable to read CSV file content.');
  }

  if (file.data instanceof ArrayBuffer || file.data instanceof Uint8Array) {
    return parseWorkbookBuffer(file.data, options);
  }
  if (file.arrayBuffer) {
    const buf = await file.arrayBuffer();
    return parseWorkbookBuffer(buf, options);
  }
  throw new Error('Unable to read Excel file content.');
}
