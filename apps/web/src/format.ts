import { formatMoney } from 'shared';

export const money = (amountMinor: number, currency: string) => formatMoney(amountMinor, currency);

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
