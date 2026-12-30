/**
 * Due-date math on calendar dates ("YYYY-MM-DD"); no times, no timezones.
 * docs/spec/recurrence-and-reminders.md
 */
export type IntervalUnit = 'day' | 'week' | 'month' | 'year'; // Zod schema of the same name lives in expenses.ts
/** `endsOn`: the last date it can fall due (inclusive); none: it repeats until stopped. */
export type Schedule = { unit: IntervalUnit; count: number; anchorDay?: number | null; endsOn?: string | null };

export const PRESETS = {
  weekly: { unit: 'week', count: 1, label: 'Weekly' },
  monthly: { unit: 'month', count: 1, label: 'Monthly' },
  quarterly: { unit: 'month', count: 3, label: 'Quarterly' },
  biannual: { unit: 'month', count: 6, label: 'Biannual' },
  yearly: { unit: 'year', count: 1, label: 'Yearly' },
} as const satisfies Record<string, { unit: IntervalUnit; count: number; label: string }>;

export type PresetKey = keyof typeof PRESETS;

export function presetOf(unit: IntervalUnit, count: number): PresetKey | null {
  for (const [k, p] of Object.entries(PRESETS)) if (p.unit === unit && p.count === count) return k as PresetKey;
  return null;
}

/** "Monthly", "Every 2 weeks", "Every day" */
export function describeSchedule(unit: IntervalUnit, count: number): string {
  const preset = presetOf(unit, count);
  if (preset) return PRESETS[preset].label;
  return count === 1 ? `Every ${unit}` : `Every ${count} ${unit}s`;
}

const parse = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return { y, m, day };
};
const fmt = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function addDays(date: string, n: number): string {
  const { y, m, day } = parse(date);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
}

/**
 * Next occurrence after `date`. Month/year steps re-anchor to `anchorDay` and clamp to the
 * month's length, so 31 Jan → 28 Feb → 31 Mar (D1). Without an anchor, the date's own day is used.
 */
export function advance(date: string, s: Schedule): string {
  switch (s.unit) {
    case 'day':
      return addDays(date, s.count);
    case 'week':
      return addDays(date, 7 * s.count);
    case 'month':
    case 'year': {
      const { y, m, day } = parse(date);
      const months = s.unit === 'month' ? s.count : 12 * s.count;
      const total = y * 12 + (m - 1) + months;
      const ny = Math.floor(total / 12);
      const nm = (total % 12) + 1;
      return fmt(ny, nm, Math.min(s.anchorDay ?? day, daysInMonth(ny, nm)));
    }
  }
}

/** The due date after `date`, or null when that would be past the schedule's end: `date` was the last. */
export function nextDue(date: string, s: Schedule): string | null {
  const next = advance(date, s);
  return s.endsOn && next > s.endsOn ? null : next;
}

/** The date of the `payments`-th due date counting `first` as the 1st: what "ends after N payments" ends on. */
export function lastOfPayments(first: string, s: Schedule, payments: number): string {
  let date = first;
  for (let i = 1; i < Math.min(payments, MAX_STEPS); i++) date = advance(date, s);
  return date;
}

const MAX_STEPS = 1000;

/**
 * Due dates in [from, to] for a schedule whose next unpaid occurrence is `next`.
 * ponytail: steps one period at a time, capped at 1000 (a daily schedule ~3 years out);
 * closed-form math if that ceiling is ever hit.
 */
export function occurrences(next: string, s: Schedule, to: string, from = next): string[] {
  if (s.endsOn && s.endsOn < to) to = s.endsOn;
  const out: string[] = [];
  let d = next;
  for (let i = 0; i < MAX_STEPS && d <= to; i++, d = advance(d, s)) if (d >= from) out.push(d);
  return out;
}

/** How many due dates from `next` are strictly before `today` (D2: "N periods missed"). */
export function missedPeriods(next: string, today: string, s: Schedule): number {
  return next < today ? occurrences(next, s, addDays(today, -1)).length : 0;
}

const PER_YEAR: Record<IntervalUnit, number> = { day: 365, week: 52, month: 12, year: 1 };

export const annualEquivalent = (amountMinor: number, unit: IntervalUnit, count: number) =>
  Math.round((amountMinor * PER_YEAR[unit]) / count);

export const monthlyEquivalent = (amountMinor: number, unit: IntervalUnit, count: number) =>
  Math.round((amountMinor * PER_YEAR[unit]) / count / 12);
