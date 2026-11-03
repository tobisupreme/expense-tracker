import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCsvDate, parseFrequency, parseImportCsv } from './parse';

const fixture = readFileSync(join(__dirname, '../../test/fixtures/sample-expenses.csv'), 'utf8');

describe('sample spreadsheet export (docs/spec/csv-import.md#expected-result)', () => {
  const { rows, skippedBlank, headerError } = parseImportCsv(fixture);
  const byName = Object.fromEntries(rows.map((r) => [r.data.name, r]));

  it('imports 13 rows and skips the blank ones', () => {
    expect(headerError).toBeUndefined();
    expect(rows).toHaveLength(13);
    expect(skippedBlank).toBe(190);
    expect(rows.every((r) => r.errors.length === 0)).toBe(true);
  });

  it('maps fields', () => {
    expect(byName.Rent.data).toMatchObject({
      kind: 'recurring', amountMinor: 12_000_000, currency: 'NGN', nextDueDate: '2026-10-01',
      schedule: { unit: 'month', count: 1 }, autoRenew: true, categoryName: 'Housing', paymentMethodName: 'Bank Transfer', status: 'active',
    });
    expect(byName['Water bill'].data).toMatchObject({ schedule: { unit: 'month', count: 6 }, autoRenew: false, nextDueDate: '2027-01-01' });
  });

  it('warns on missing dates and status', () => {
    expect(byName.Toiletries.warnings).toContain('Needs a date (no reminders until set)');
    expect(byName['Spotify Premium'].data.nextDueDate).toBeNull();
    expect(byName.Netflix.warnings).toContain('No status, imported as active');
    expect(byName.Netflix.data.status).toBe('active');
  });
});

describe('cells', () => {
  it('dates', () => {
    expect(parseCsvDate('01-Oct-2026')).toBe('2026-10-01');
    expect(parseCsvDate('5-Sept-2026')).toBe('2026-09-05');
    expect(parseCsvDate('2026-02-28')).toBe('2026-02-28');
    expect(parseCsvDate('31-Feb-2026')).toBeNull();
    expect(parseCsvDate('10/01/2026')).toBeNull(); // ambiguous US/UK: rejected, not guessed
  });

  it('frequencies, including the export format for custom intervals', () => {
    expect(parseFrequency('Biannual')).toEqual({ unit: 'month', count: 6 });
    expect(parseFrequency('Every 2 weeks')).toEqual({ unit: 'week', count: 2 });
    expect(parseFrequency('every day')).toEqual({ unit: 'day', count: 1 });
    expect(parseFrequency('')).toBeNull();
    expect(parseFrequency('fortnightly')).toBeUndefined();
  });

  it('reports bad rows instead of throwing', () => {
    const { rows } = parseImportCsv('Expense,Amount,Currency,Frequency,Next Due Date\nX,abc,ZZZ,Hourly,31-Feb-2026\n');
    expect(rows[0].errors).toEqual(['Unknown currency "ZZZ"', 'Unknown frequency "Hourly"', 'Invalid date "31-Feb-2026"']);
  });

  it('rejects files without the required columns', () => {
    expect(parseImportCsv('Foo,Bar\n1,2\n').headerError).toMatch(/Expense/);
  });
});
