import Papa from 'papaparse';
import { isCurrency, parseAmount, PRESETS, type ImportPreviewRow, type ImportRow, type IntervalUnit } from 'shared';

/** Header → field, matched case-insensitively, trimmed, trailing "?" ignored (docs/spec/csv-import.md). */
const HEADERS: Record<string, string> = {
  expense: 'name',
  name: 'name',
  category: 'category',
  provider: 'provider',
  amount: 'amount',
  currency: 'currency',
  frequency: 'frequency',
  'next due date': 'nextDueDate',
  'due date': 'nextDueDate',
  'auto-renew': 'autoRenew',
  'payment method': 'paymentMethod',
  status: 'status',
  notes: 'notes',
};
const normHeader = (h: string) => h.trim().toLowerCase().replace(/\?$/, '');

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "01-Oct-2026" | "1-Sept-2026" | "2026-10-01" → "2026-10-01"; null if not a real date. */
export function parseCsvDate(raw: string): string | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const dmy = /^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/](\d{4})$/.exec(s);
  if (iso) [y, m, d] = [+iso[1], +iso[2], +iso[3]];
  else if (dmy) [d, m, y] = [+dmy[1], MONTHS.indexOf(dmy[2].slice(0, 3).toLowerCase()) + 1, +dmy[3]];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null; // rejects 31-Feb etc.
  return date.toISOString().slice(0, 10);
}

/** Frequency cell → schedule (recurring), null (one-off), or undefined (unrecognised). */
export function parseFrequency(raw: string): { unit: IntervalUnit; count: number } | null | undefined {
  const s = raw.trim().toLowerCase();
  if (!s || s === 'one-off' || s === 'one off' || s === 'once') return null;
  const alias: Record<string, keyof typeof PRESETS> = {
    weekly: 'weekly', monthly: 'monthly', quarterly: 'quarterly',
    biannual: 'biannual', semiannual: 'biannual', 'semi-annual': 'biannual',
    yearly: 'yearly', annual: 'yearly', annually: 'yearly',
  };
  if (Object.hasOwn(alias, s)) return { unit: PRESETS[alias[s]].unit, count: PRESETS[alias[s]].count };
  const every = /^every\s+(?:(\d+)\s*)?(day|week|month|year)s?$/.exec(s);
  if (every) return { unit: every[2] as IntervalUnit, count: Number(every[1] ?? 1) };
  return undefined;
}

export type ParsedCsv = { rows: Omit<ImportPreviewRow, 'duplicateOf' | 'selected'>[]; skippedBlank: number; headerError?: string };

/** Pure: CSV text → per-row data + errors + warnings. Duplicates are flagged later (needs the DB). */
export function parseImportCsv(csv: string): ParsedCsv {
  const parsed = Papa.parse<Record<string, string>>(csv.replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => HEADERS[normHeader(h)] ?? `ignored:${h}`,
  });
  const fields = parsed.meta.fields ?? [];
  if (!fields.includes('name') || !fields.includes('amount')) {
    return { rows: [], skippedBlank: 0, headerError: 'The file needs at least "Expense" and "Amount" columns.' };
  }

  let skippedBlank = 0;
  const rows: ParsedCsv['rows'] = [];
  parsed.data.forEach((record, index) => {
    const cell = (key: string) => (record[key] ?? '').trim();
    if (!cell('name')) {
      skippedBlank++; // the sample export has ~190 of these
      return;
    }
    rows.push({ line: index + 2, ...parseRow(cell) }); // +2: header line + 1-based
  });
  return { rows, skippedBlank };
}

/** What one row's checks collect: the fields that parsed, and what's wrong or assumed. */
type RowResult = { data: Partial<ImportRow>; errors: string[]; warnings: string[] };
type Cell = (key: string) => string;

function parseRow(cell: Cell): RowResult {
  const row: RowResult = {
    data: {
      name: cell('name').slice(0, 120),
      categoryName: cell('category') || 'Other',
      provider: cell('provider') || null,
      paymentMethodName: cell('paymentMethod') || null,
      notes: cell('notes') || null,
      autoRenew: /^(yes|y|true)$/i.test(cell('autoRenew')),
    },
    errors: [],
    warnings: [],
  };
  readMoney(cell, row);
  readSchedule(cell, row);
  readDueDate(cell, row);
  readStatus(cell, row);
  return row;
}

function readMoney(cell: Cell, { data, errors, warnings }: RowResult) {
  let currency = cell('currency').toUpperCase();
  if (!currency) {
    currency = 'NGN';
    warnings.push('No currency, assumed NGN');
  }
  if (isCurrency(currency)) data.currency = currency;
  else errors.push(`Unknown currency "${currency}"`);

  if (data.currency) {
    const amount = parseAmount(cell('amount'), data.currency);
    if (amount && amount > 0) data.amountMinor = amount;
    else errors.push(`Invalid amount "${cell('amount')}"`);
  }
}

function readSchedule(cell: Cell, { data, errors }: RowResult) {
  const schedule = parseFrequency(cell('frequency'));
  if (schedule === undefined) {
    errors.push(`Unknown frequency "${cell('frequency')}"`);
    return;
  }
  data.kind = schedule ? 'recurring' : 'one_off';
  data.schedule = schedule;
}

function readDueDate(cell: Cell, { data, errors, warnings }: RowResult) {
  const rawDate = cell('nextDueDate');
  if (!rawDate) {
    data.nextDueDate = null;
    warnings.push('Needs a date (no reminders until set)');
    return;
  }
  const date = parseCsvDate(rawDate);
  if (date) data.nextDueDate = date;
  else errors.push(`Invalid date "${rawDate}"`);
}

const STATUSES: Record<string, ImportRow['status']> = { active: 'active', paused: 'paused', cancelled: 'cancelled', canceled: 'cancelled' };

function readStatus(cell: Cell, { data, errors, warnings }: RowResult) {
  const status = cell('status').toLowerCase();
  if (!status) {
    data.status = 'active';
    warnings.push('No status, imported as active');
  } else if (Object.hasOwn(STATUSES, status)) {
    data.status = STATUSES[status];
  } else {
    errors.push(`Unknown status "${cell('status')}"`);
  }
}
