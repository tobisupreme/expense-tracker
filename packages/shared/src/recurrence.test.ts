import { describe, expect, it } from 'vitest';
import { advance, annualEquivalent, describeSchedule, lastOfPayments, missedPeriods, monthlyEquivalent, nextDue, occurrences } from './recurrence.js';

const monthly = (anchorDay?: number) => ({ unit: 'month' as const, count: 1, anchorDay });

describe('advance', () => {
  it('adds days and weeks', () => {
    expect(advance('2026-12-30', { unit: 'day', count: 3 })).toBe('2027-01-02');
    expect(advance('2026-11-03', { unit: 'week', count: 2 })).toBe('2026-11-17');
  });

  it('clamps short months but keeps the anchor (D1: 31 Jan → 28 Feb → 31 Mar)', () => {
    const a = advance('2027-01-31', monthly(31));
    expect(a).toBe('2027-02-28');
    expect(advance(a, monthly(31))).toBe('2027-03-31');
    expect(advance('2027-03-31', monthly(31))).toBe('2027-04-30');
  });

  it('handles leap years', () => {
    expect(advance('2028-01-31', monthly(31))).toBe('2028-02-29');
    expect(advance('2028-02-29', { unit: 'year', count: 1, anchorDay: 29 })).toBe('2029-02-28');
    expect(advance('2029-02-28', { unit: 'year', count: 3, anchorDay: 29 })).toBe('2032-02-29');
  });

  it('crosses years for quarterly / biannual', () => {
    expect(advance('2026-11-15', { unit: 'month', count: 3 })).toBe('2027-02-15');
    expect(advance('2027-01-01', { unit: 'month', count: 6 })).toBe('2027-07-01');
  });
});

describe('missedPeriods', () => {
  it('counts every due date before today (Rent: due 1 Oct, today 3 Nov → 2)', () => {
    expect(missedPeriods('2026-10-01', '2026-11-03', monthly(1))).toBe(2);
  });
  it('is 0 when due today or later', () => {
    expect(missedPeriods('2026-11-03', '2026-11-03', monthly(3))).toBe(0);
    expect(missedPeriods('2026-11-07', '2026-11-03', monthly(7))).toBe(0);
  });
  it('a due date of yesterday is 1 missed', () => {
    expect(missedPeriods('2026-11-02', '2026-11-03', { unit: 'day', count: 1 })).toBe(1);
  });
});

it('occurrences lists dates in a window', () => {
  expect(occurrences('2026-10-01', monthly(1), '2027-01-15', '2026-11-01')).toEqual(['2026-11-01', '2026-12-01', '2027-01-01']);
});

describe('cost equivalents', () => {
  it('matches the CSV Annual Cost column', () => {
    expect(annualEquivalent(12_000_000, 'month', 1)).toBe(144_000_000); // Rent ₦1,440,000
    expect(annualEquivalent(1_800_000, 'month', 6)).toBe(3_600_000); // Water bill (biannual) ₦36,000
    expect(monthlyEquivalent(1_800_000, 'month', 6)).toBe(300_000); // ₦3,000 / month
  });
  it('weekly and yearly', () => {
    expect(annualEquivalent(1000, 'week', 1)).toBe(52_000);
    expect(monthlyEquivalent(12_000, 'year', 1)).toBe(1000);
  });
});

it('describes schedules', () => {
  expect(describeSchedule('month', 6)).toBe('Biannual');
  expect(describeSchedule('week', 2)).toBe('Every 2 weeks');
  expect(describeSchedule('day', 1)).toBe('Every day');
});

describe('an end date', () => {
  // Monthly for 3 months only: 31 Jan, 28 Feb, 31 Mar.
  const threeMonths = { ...monthly(31), endsOn: '2027-03-31' };

  it('ends after N payments on the Nth due date', () => {
    expect(lastOfPayments('2027-01-31', monthly(31), 3)).toBe('2027-03-31');
    expect(lastOfPayments('2027-01-31', monthly(31), 1)).toBe('2027-01-31');
  });

  it('has no next due date after the last', () => {
    expect(nextDue('2027-02-28', threeMonths)).toBe('2027-03-31');
    expect(nextDue('2027-03-31', threeMonths)).toBeNull();
    expect(nextDue('2027-03-31', monthly(31))).toBe('2027-04-30');
  });

  it('stops projecting and counting missed periods at the end', () => {
    expect(occurrences('2027-01-31', threeMonths, '2027-12-31')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
    expect(missedPeriods('2027-01-31', '2027-12-01', threeMonths)).toBe(3);
  });
});
