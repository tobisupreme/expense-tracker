import { describe, expect, it } from 'vitest';
import { normalizeEmail } from './email.js';

// The table from docs/spec/email-policy.md, row for row.
describe('normalizeEmail', () => {
  it.each([
    ['test@example.com', 'test@example.com'],
    ['TesT@example.com', 'test@example.com'],
    ['TesT+account1@example.com', 'test@example.com'],
    ['T.e.st+x@GoogleMail.com', 'test@gmail.com'],
    ['t.est@example.com', 't.est@example.com'],
    ['  Test@Example.COM. ', 'test@example.com'],
    ['user@bücher.de', 'user@xn--bcher-kva.de'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeEmail(input)).toBe(expected);
  });

  it.each(['+tag@example.com', 'no-at-sign', '@example.com', 'a@'])('%s is invalid', (input) => {
    expect(normalizeEmail(input)).toBeNull();
  });
});
