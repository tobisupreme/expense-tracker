/** Minor-unit exponent from ISO 4217 via Intl (NGN → 2, JPY → 0); no currency table needed. */
export function minorDigits(currency: string): number {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

export function isCurrency(code: string): boolean {
  if (!/^[A-Z]{3}$/.test(code)) return false;
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: code });
    return Intl.supportedValuesOf('currency').includes(code);
  } catch {
    return false;
  }
}

/**
 * "120,000.00" → 12000000 for NGN. String math (no floats). Returns null if invalid
 * or if it has more decimals than the currency allows.
 */
export function parseAmount(input: string, currency: string): number | null {
  const s = input.replace(/[,\s_]/g, '');
  const m = /^(\d+)(?:\.(\d*))?$/.exec(s);
  if (!m) return null;
  const digits = minorDigits(currency);
  const frac = m[2] ?? '';
  if (frac.length > digits && !/^0*$/.test(frac.slice(digits))) return null;
  const minor = Number(m[1] + frac.slice(0, digits).padEnd(digits, '0'));
  return Number.isSafeInteger(minor) ? minor : null;
}

/** 12000000 NGN → "120000.00" (for inputs and CSV; no grouping). */
export function toDecimalString(amountMinor: number, currency: string): string {
  const digits = minorDigits(currency);
  if (!digits) return String(amountMinor);
  const s = String(amountMinor).padStart(digits + 1, '0');
  return `${s.slice(0, -digits)}.${s.slice(-digits)}`;
}

/** 12000000 NGN → "₦120,000.00" */
export function formatMoney(amountMinor: number, currency: string, locale?: string, options?: Intl.NumberFormatOptions): string {
  const digits = minorDigits(currency);
  // narrowSymbol: ₦ instead of "NGN" in locales that don't use the naira.
  return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', ...options }).format(
    amountMinor / 10 ** digits,
  );
}
