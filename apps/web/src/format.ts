import { formatMoney, isCurrency } from 'shared';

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

/** "2026-12-03" → "Thu 3 Dec" */
export function dayDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** "NGN" → "₦"; empty when the currency has no symbol of its own. */
export function currencySymbol(code: string): string {
  if (!isCurrency(code)) return '';
  const sym = new Intl.NumberFormat(undefined, { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value;
  return sym && sym !== code ? sym : '';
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
