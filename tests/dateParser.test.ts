import { describe, expect, it } from 'vitest';
import {
  calendarDaysBetween,
  detectSuspectedUsDateFormat,
  formatHumanDate,
  getTodayIst,
  isWeekendIsoDate,
  parseDateValue,
  parseExcelSerialDate,
} from '../src/engine/dateParser';

describe('dateParser', () => {
  it('parses Chartink default DD-MM-YYYY format', () => {
    expect(parseDateValue('04-07-2025')).toEqual({ isoDate: '2025-07-04' });
    expect(parseDateValue('4-7-2025')).toEqual({ isoDate: '2025-07-04' });
  });

  it('parses Chartink timestamps (12h am/pm and 24h) and discards time component', () => {
    expect(parseDateValue('04-07-2025 03:15 pm')).toEqual({ isoDate: '2025-07-04' });
    expect(parseDateValue('04-07-2025 09:30 AM')).toEqual({ isoDate: '2025-07-04' });
    expect(parseDateValue('04-07-2025 15:15')).toEqual({ isoDate: '2025-07-04' });
    expect(parseDateValue('04-07-2025 15:15:45')).toEqual({ isoDate: '2025-07-04' });
  });

  it('parses Excel slash format DD/MM/YYYY by default', () => {
    expect(parseDateValue('04/07/2025')).toEqual({ isoDate: '2025-07-04' });
    expect(parseDateValue('4/7/2025')).toEqual({ isoDate: '2025-07-04' });
  });

  it('parses ISO 8601 dates and ISO timestamps', () => {
    expect(parseDateValue('2025-07-04')).toEqual({ isoDate: '2025-07-04' });
    expect(parseDateValue('2025-07-04T15:30:00+05:30')).toEqual({ isoDate: '2025-07-04' });
  });

  it('parses named-month formats (DD-MMM-YYYY, DD MMM YYYY, 2-digit year)', () => {
    expect(parseDateValue('04-Jul-2025')).toEqual({ isoDate: '2025-07-04' });
    expect(parseDateValue('4 Jul 2025')).toEqual({ isoDate: '2025-07-04' });
    expect(parseDateValue('04-Jul-25')).toEqual({ isoDate: '2025-07-04' });
    expect(parseDateValue('Jul 04, 2025')).toEqual({ isoDate: '2025-07-04' });
  });

  it('parses Excel numeric serial dates with 1900 leap-year adjustment', () => {
    expect(parseDateValue(45842)).toEqual({ isoDate: '2025-07-04' });
    expect(parseDateValue('45842')).toEqual({ isoDate: '2025-07-04' });
    expect(parseDateValue(45842.635416)).toEqual({ isoDate: '2025-07-04' });
    expect(parseExcelSerialDate(1)).toBe('1900-01-01');
    expect(parseExcelSerialDate(59)).toBe('1900-02-28');
    expect(parseExcelSerialDate(60)).toBeNull(); // Excel's fake 1900-02-29
    expect(parseExcelSerialDate(61)).toBe('1900-03-01');
  });

  it('supports explicit MDY override for US-locale dates', () => {
    expect(parseDateValue('07/25/2025', 'MDY')).toEqual({ isoDate: '2025-07-25' });
    expect(parseDateValue('07/04/2025', 'MDY')).toEqual({ isoDate: '2025-07-04' });
    expect(parseDateValue('07/25/2025', 'DMY').isoDate).toBeNull();
  });

  it('detects suspected US date format when firstPart <= 12 and secondPart > 12', () => {
    expect(detectSuspectedUsDateFormat(['04/07/2025', '07/25/2025'])).toBe(true);
    expect(detectSuspectedUsDateFormat(['07-25-2025'])).toBe(true);
    expect(detectSuspectedUsDateFormat(['04-07-2025', '25-07-2025'])).toBe(false);
    expect(detectSuspectedUsDateFormat(['2025-07-25'])).toBe(false);
  });

  it('returns parse error for invalid or non-existent calendar dates', () => {
    expect(parseDateValue('not-a-date').isoDate).toBeNull();
    expect(parseDateValue('not-a-date').error).toContain('Invalid date format');
    expect(parseDateValue('31-02-2025').isoDate).toBeNull();
    expect(parseDateValue('29-02-2025').isoDate).toBeNull(); // 2025 is not a leap year
    expect(parseDateValue('29-02-2024')).toEqual({ isoDate: '2024-02-29' }); // leap year
    expect(parseDateValue('').error).toBe('Missing date');
    expect(parseDateValue(null).error).toBe('Missing date');
  });

  it('formats human dates, computes calendar days, weekend flags, and IST today', () => {
    expect(formatHumanDate('2025-07-04')).toBe('04 Jul 2025');
    expect(calendarDaysBetween('2025-07-04', '2025-07-11')).toBe(7);
    expect(isWeekendIsoDate('2025-07-05')).toBe(true); // Saturday
    expect(isWeekendIsoDate('2025-07-06')).toBe(true); // Sunday
    expect(isWeekendIsoDate('2025-07-07')).toBe(false); // Monday
    // 2025-07-04 20:00 UTC is 2025-07-05 01:30 IST
    expect(getTodayIst(new Date('2025-07-04T20:00:00Z'))).toBe('2025-07-05');
  });
});
