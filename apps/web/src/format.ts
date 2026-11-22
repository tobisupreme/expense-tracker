import { formatMoney } from 'shared';

/** "₦450,000" for whole amounts, "$23.33" otherwise. */
export const money = (amountMinor: number, currency: string) =>
  formatMoney(amountMinor, currency, undefined, { trailingZeroDisplay: 'stripIfInteger' });

/** "2026-10-01" → "1 Oct 2026" (rendered as a calendar date, never shifted by timezone). */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export const COMMON_CURRENCIES = ['NGN', 'USD', 'EUR', 'GBP', 'GHS', 'KES', 'ZAR', 'CAD', 'AUD', 'INR', 'JPY'];

const LAST_CURRENCY = 'lastCurrency';
export const lastCurrency = () => localStorage.getItem(LAST_CURRENCY) ?? 'NGN';
export const rememberCurrency = (c: string) => localStorage.setItem(LAST_CURRENCY, c);

/** Axis ticks: "₦1.2M" */
export function compactMoney(amountMinor: number, currency: string): string {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', notation: 'compact', maximumFractionDigits: 1 }).format(amountMinor / 10 ** digits);
}

/** "2026-10" → "Oct 2026" */
export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
}
