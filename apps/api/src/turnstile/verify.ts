import { randomUUID } from 'node:crypto';

export type TurnstileOutcome = 'pass' | 'reject' | 'fail_open';

type SiteverifyResponse = {
  success: boolean;
  action?: string;
  hostname?: string;
  'error-codes'?: string[];
  metadata?: { result_with_testing_key?: boolean };
};

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * Server-side Turnstile check (docs/spec/turnstile.md).
 * Fails OPEN on timeout / network error / 5xx / internal-error; rejects a genuinely bad token.
 * The client's "unavailable" fallback needs no special case: it's just a bogus token,
 * so it's rejected while Cloudflare is up and only passes when siteverify itself is down.
 */
export async function verifyTurnstile(opts: {
  secret: string;
  token: string;
  expectedAction: string;
  expectedHostname: string;
  remoteip?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<{ outcome: TurnstileOutcome; reason?: string }> {
  const { fetchFn = fetch, timeoutMs = 3000 } = opts;
  const form = new URLSearchParams({
    secret: opts.secret,
    response: opts.token,
    idempotency_key: randomUUID(),
  });
  if (opts.remoteip) form.set('remoteip', opts.remoteip);

  let res: Response;
  try {
    res = await fetchFn(SITEVERIFY, { method: 'POST', body: form, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    return { outcome: 'fail_open', reason: `network: ${(err as Error).name}` };
  }
  if (res.status >= 500) return { outcome: 'fail_open', reason: `http ${res.status}` };

  const body = (await res.json()) as SiteverifyResponse;
  const codes = body['error-codes'] ?? [];
  if (codes.includes('internal-error')) return { outcome: 'fail_open', reason: 'internal-error' };
  if (!body.success) return { outcome: 'reject', reason: codes.join(',') || 'unsuccessful' };

  // Cloudflare test keys report hostname "example.com" and no action; only enforce with real keys.
  if (!body.metadata?.result_with_testing_key) {
    if (body.action !== opts.expectedAction) return { outcome: 'reject', reason: `action ${body.action}` };
    if (body.hostname !== opts.expectedHostname) return { outcome: 'reject', reason: `hostname ${body.hostname}` };
  }
  return { outcome: 'pass' };
}
