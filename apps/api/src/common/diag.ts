import { createHmac } from 'node:crypto';
import { normalizeEmail } from 'shared';

/**
 * Helpers for logging *about* a customer without logging their data.
 * These are pure (the key is passed in) so the email-hash CLI computes exactly the same value.
 */

/** "Tobi.B+x@Bücher.de" → "T***@bücher.de": enough to recognise the domain/typo class, not the person. */
export function maskEmail(raw: unknown): string {
  if (typeof raw !== 'string') return `[${typeof raw}]`;
  const v = raw.trim();
  const at = v.lastIndexOf('@');
  if (at < 0) return `[no @, ${v.length} chars]`;
  return `${v.slice(0, 1)}***@${v.slice(at + 1).toLowerCase()}`;
}

/**
 * Stable lookup key for one customer: HMAC of the *normalised* email, so every variant they might type
 * (case, +tags, Gmail dots) hashes the same. Keyed, so it can't be reversed with a dictionary of emails.
 * Find a customer's log lines with: node dist/cli/email-hash.js customer@example.com
 */
export function emailHash(raw: unknown, secret: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const normalized = normalizeEmail(raw) ?? raw.trim().toLowerCase();
  const key = createHmac('sha256', secret).update('log-email-hash').digest();
  return createHmac('sha256', key).update(normalized).digest('hex').slice(0, 16);
}

/** Safe-to-log details an exception can carry; the global filter puts them on the request log line. */
export type Diagnostics = Record<string, unknown>;
export const DIAG = Symbol('diagnostics');
export function withDiagnostics<E extends Error>(err: E, diag: Diagnostics): E {
  (err as E & { [DIAG]?: Diagnostics })[DIAG] = { ...(err as E & { [DIAG]?: Diagnostics })[DIAG], ...diag };
  return err;
}
export const diagnosticsOf = (err: unknown): Diagnostics | undefined =>
  err && typeof err === 'object' ? (err as { [DIAG]?: Diagnostics })[DIAG] : undefined;
