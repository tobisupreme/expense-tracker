import { describe, expect, it } from 'vitest';
import { emailHash, maskEmail } from './diag';

describe('maskEmail', () => {
  it('keeps the first character and the domain only', () => {
    expect(maskEmail(' Tobi.B+x@Bücher.de ')).toBe('T***@bücher.de');
    expect(maskEmail('no-at-sign')).toBe('[no @, 10 chars]');
    expect(maskEmail(undefined)).toBe('[undefined]');
  });
});

describe('emailHash', () => {
  it('is the same for every variant of one address, and differs per key', () => {
    const a = emailHash('test@example.com', 'k1');
    expect(emailHash('TesT+account1@Example.com', 'k1')).toBe(a);
    expect(emailHash('other@example.com', 'k1')).not.toBe(a);
    expect(emailHash('test@example.com', 'k2')).not.toBe(a);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('ZodPipe', async () => {
  process.env.JWT_SECRET ??= 'test-secret-0123456789abcdef0123456789';
  const { ZodPipe } = await import('./zod.pipe');
  const { LoginRequest } = await import('shared');
  const { diagnosticsOf } = await import('./diag');
  it('throws (never returns) a 400 carrying safe diagnostics', () => {
    let caught: unknown;
    try {
      new ZodPipe(LoginRequest).transform({ email: 'customer@bücher', password: 'secret', turnstileToken: 'x' });
    } catch (e) {
      caught = e;
    }
    expect((caught as { getStatus(): number }).getStatus()).toBe(400);
    const d = diagnosticsOf(caught)!;
    expect(d.email).toBe('c***@bücher');
    expect(JSON.stringify(d)).not.toContain('secret'); // submitted values never leak into diagnostics
  });
});
