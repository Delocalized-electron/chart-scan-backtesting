import type { DateFormatMode } from './types';

export interface DateParseResult {
  isoDate: string | null;
  error?: string;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MS_PER_DAY = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;

const TIME_SUFFIX_RE =
  '(?:\\s+\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\.\\d+)?(?:\\s*[ap]\\.?m\\.?)?)?';

const ISO_DATE_RE =
  /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2}|\s*[ap]\.?m\.?)?)?$/i;

const NUMERIC_DMY_RE = new RegExp(
  `^(\\d{1,2})([-/.])(\\d{1,2})\\2(\\d{2}|\\d{4})${TIME_SUFFIX_RE}$`,
  'i',
);

const NAMED_MONTH_DMY_RE = new RegExp(
  `^(\\d{1,2})[\\s\\-,]+([A-Za-z]{3,9})[\\s\\-,]+(\\d{2}|\\d{4})${TIME_SUFFIX_RE}$`,
  'i',
);

const NAMED_MONTH_MDY_RE = new RegExp(
  `^([A-Za-z]{3,9})[\\s\\-]+(\\d{1,2}),?[\\s\\-]+(\\d{2}|\\d{4})${TIME_SUFFIX_RE}$`,
  'i',
);

const PURE_NUMBER_RE = /^\d+(?:\.\d+)?$/;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function expandTwoDigitYear(year: number): number {
  if (year >= 100) return year;
  return year >= 70 ? 1900 + year : 2000 + year;
}

function buildValidatedIsoDate(year: number, month: number, day: number): string | null {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1900 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }

  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Converts an Excel 1900-based serial date number to ISO YYYY-MM-DD.
 * Accounts for Excel's historical 1900 leap-year bug (serial 60 = non-existent 1900-02-29).
 */
export function parseExcelSerialDate(serial: number): string | null {
  if (!Number.isFinite(serial)) return null;
  const wholeDays = Math.floor(serial);
  if (wholeDays < 1 || wholeDays === 60 || wholeDays > 73050) {
    return null;
  }

  const epochMs = wholeDays < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
  const dt = new Date(epochMs + wholeDays * MS_PER_DAY);
  return buildValidatedIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/**
 * Parses a raw date cell from Chartink CSV or Excel workbook into ISO YYYY-MM-DD.
 */
export function parseDateValue(raw: unknown, mode: DateFormatMode = 'DMY'): DateParseResult {
  if (raw === null || raw === undefined) {
    return { isoDate: null, error: 'Missing date' };
  }

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      return { isoDate: null, error: "Invalid date format: 'Invalid Date'" };
    }
    const iso = buildValidatedIsoDate(
      raw.getUTCFullYear(),
      raw.getUTCMonth() + 1,
      raw.getUTCDate(),
    );
    return iso
      ? { isoDate: iso }
      : { isoDate: null, error: `Invalid date format: '${raw.toISOString()}'` };
  }

  if (typeof raw === 'number') {
    const iso = parseExcelSerialDate(raw);
    return iso
      ? { isoDate: iso }
      : { isoDate: null, error: `Invalid date format: '${raw}'` };
  }

  const trimmed = String(raw).trim().replace(/^["']+|["']+$/g, '').trim();
  if (!trimmed) {
    return { isoDate: null, error: 'Missing date' };
  }

  if (PURE_NUMBER_RE.test(trimmed)) {
    const serial = Number(trimmed);
    const iso = parseExcelSerialDate(serial);
    if (iso) {
      return { isoDate: iso };
    }
    return { isoDate: null, error: `Invalid date format: '${trimmed}'` };
  }

  const isoMatch = ISO_DATE_RE.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const iso = buildValidatedIsoDate(year, month, day);
    return iso
      ? { isoDate: iso }
      : { isoDate: null, error: `Invalid date format: '${trimmed}'` };
  }

  const numericMatch = NUMERIC_DMY_RE.exec(trimmed);
  if (numericMatch) {
    const part1 = Number(numericMatch[1]);
    const part2 = Number(numericMatch[3]);
    const year = expandTwoDigitYear(Number(numericMatch[4]));
    const day = mode === 'DMY' ? part1 : part2;
    const month = mode === 'DMY' ? part2 : part1;
    const iso = buildValidatedIsoDate(year, month, day);
    return iso
      ? { isoDate: iso }
      : { isoDate: null, error: `Invalid date format: '${trimmed}'` };
  }

  const namedDmyMatch = NAMED_MONTH_DMY_RE.exec(trimmed);
  if (namedDmyMatch) {
    const day = Number(namedDmyMatch[1]);
    const month = MONTH_NAME_MAP[namedDmyMatch[2].toLowerCase()];
    const year = expandTwoDigitYear(Number(namedDmyMatch[3]));
    if (month) {
      const iso = buildValidatedIsoDate(year, month, day);
      if (iso) return { isoDate: iso };
    }
    return { isoDate: null, error: `Invalid date format: '${trimmed}'` };
  }

  const namedMdyMatch = NAMED_MONTH_MDY_RE.exec(trimmed);
  if (namedMdyMatch) {
    const month = MONTH_NAME_MAP[namedMdyMatch[1].toLowerCase()];
    const day = Number(namedMdyMatch[2]);
    const year = expandTwoDigitYear(Number(namedMdyMatch[3]));
    if (month) {
      const iso = buildValidatedIsoDate(year, month, day);
      if (iso) return { isoDate: iso };
    }
    return { isoDate: null, error: `Invalid date format: '${trimmed}'` };
  }

  return { isoDate: null, error: `Invalid date format: '${trimmed}'` };
}

/**
 * Detects whether a list of raw date cells likely came from a US-locale Excel export (MM/DD/YYYY),
 * flagged when any numeric D/M/Y-style cell has firstPart <= 12 and secondPart > 12.
 */
export function detectSuspectedUsDateFormat(rawValues: readonly unknown[]): boolean {
  for (const raw of rawValues) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().replace(/^["']+|["']+$/g, '').trim();
    if (!trimmed || ISO_DATE_RE.test(trimmed)) continue;

    const match = NUMERIC_DMY_RE.exec(trimmed);
    if (!match) continue;

    const first = Number(match[1]);
    const second = Number(match[3]);
    if (first >= 1 && first <= 12 && second > 12 && second <= 31) {
      return true;
    }
  }
  return false;
}

/**
 * Formats an ISO YYYY-MM-DD date string to unambiguous human form, e.g. "04 Jul 2025".
 */
export function formatHumanDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = match[3];
  const monthLabel = SHORT_MONTH_NAMES[monthIdx];
  if (!monthLabel) return isoDate;
  return `${day} ${monthLabel} ${year}`;
}

export function isoDateToUtcMs(isoDate: string): number {
  const y =
    (isoDate.charCodeAt(0) - 48) * 1000 +
    (isoDate.charCodeAt(1) - 48) * 100 +
    (isoDate.charCodeAt(2) - 48) * 10 +
    (isoDate.charCodeAt(3) - 48);
  const m = (isoDate.charCodeAt(5) - 48) * 10 + (isoDate.charCodeAt(6) - 48);
  const d = (isoDate.charCodeAt(8) - 48) * 10 + (isoDate.charCodeAt(9) - 48);
  return Date.UTC(y, m - 1, d);
}

export function calendarDaysBetween(startIso: string, endIso: string): number {
  return Math.round((isoDateToUtcMs(endIso) - isoDateToUtcMs(startIso)) / MS_PER_DAY);
}

export function isWeekendIsoDate(isoDate: string): boolean {
  const day = new Date(isoDateToUtcMs(isoDate)).getUTCDay();
  return day === 0 || day === 6;
}

/**
 * Returns today's calendar date in IST (UTC+05:30) as ISO YYYY-MM-DD.
 */
export function getTodayIst(now: Date = new Date()): string {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return `${ist.getUTCFullYear()}-${pad2(ist.getUTCMonth() + 1)}-${pad2(ist.getUTCDate())}`;
}
