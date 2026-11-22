import { expect, it } from 'vitest';
import { formatMoney, isCurrency, minorDigits, parseAmount, toDecimalString } from './money.js';

it('minor digits come from Intl', () => {
  expect(minorDigits('NGN')).toBe(2);
  expect(minorDigits('JPY')).toBe(0);
  expect(minorDigits('KWD')).toBe(3);
});

it('parses amounts with separators, without floats', () => {
  expect(parseAmount('120,000.00', 'NGN')).toBe(12_000_000);
  expect(parseAmount('22575', 'NGN')).toBe(2_257_500);
  expect(parseAmount('0.1', 'NGN')).toBe(10);
  expect(parseAmount('1.005', 'NGN')).toBeNull(); // too many decimals
  expect(parseAmount('1.500', 'NGN')).toBe(150); // trailing zeros are fine
  expect(parseAmount('1500', 'JPY')).toBe(1500);
  expect(parseAmount('-5', 'NGN')).toBeNull();
  expect(parseAmount('abc', 'NGN')).toBeNull();
});

it('round-trips to a decimal string', () => {
  expect(toDecimalString(12_000_000, 'NGN')).toBe('120000.00');
  expect(toDecimalString(5, 'NGN')).toBe('0.05');
  expect(toDecimalString(1500, 'JPY')).toBe('1500');
});

it('formats and validates currencies', () => {
  expect(formatMoney(12_000_000, 'NGN', 'en-NG')).toBe('₦120,000.00');
  expect(formatMoney(12_000_000, 'NGN', 'en-US')).toBe('₦120,000.00');
  // Screens drop the kobo/cents on whole amounts; partial amounts keep them.
  expect(formatMoney(12_000_000, 'NGN', 'en-US', { trailingZeroDisplay: 'stripIfInteger' })).toBe('₦120,000');
  expect(formatMoney(2333, 'USD', 'en-US', { trailingZeroDisplay: 'stripIfInteger' })).toBe('$23.33');
  expect(isCurrency('NGN')).toBe(true);
  expect(isCurrency('XYZ')).toBe(false);
  expect(isCurrency('ngn')).toBe(false);
});
