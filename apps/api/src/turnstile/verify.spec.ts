import { describe, expect, it } from 'vitest';
import { verifyTurnstile } from './verify';

const base = { secret: 's', token: 't', expectedAction: 'login', expectedHostname: 'app.example.com' };
const reply = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe('verifyTurnstile', () => {
  it('passes a valid token with matching action and hostname', async () => {
    const fetchFn = reply(200, { success: true, action: 'login', hostname: 'app.example.com' });
    expect((await verifyTurnstile({ ...base, fetchFn })).outcome).toBe('pass');
  });

  it('rejects success:false', async () => {
    const fetchFn = reply(200, { success: false, 'error-codes': ['invalid-input-response'] });
    expect((await verifyTurnstile({ ...base, fetchFn })).outcome).toBe('reject');
  });

  it('rejects an action mismatch', async () => {
    const fetchFn = reply(200, { success: true, action: 'register', hostname: 'app.example.com' });
    expect((await verifyTurnstile({ ...base, fetchFn })).outcome).toBe('reject');
  });

  it('rejects a hostname mismatch', async () => {
    const fetchFn = reply(200, { success: true, action: 'login', hostname: 'evil.test' });
    expect((await verifyTurnstile({ ...base, fetchFn })).outcome).toBe('reject');
  });

  it('skips action/hostname checks for Cloudflare test keys', async () => {
    const fetchFn = reply(200, { success: true, hostname: 'example.com', metadata: { result_with_testing_key: true } });
    expect((await verifyTurnstile({ ...base, fetchFn })).outcome).toBe('pass');
  });

  it('fails open on timeout', async () => {
    const fetchFn = ((_: unknown, init: RequestInit) =>
      new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)))) as typeof fetch;
    expect((await verifyTurnstile({ ...base, fetchFn, timeoutMs: 10 })).outcome).toBe('fail_open');
  });

  it('fails open on 5xx and internal-error', async () => {
    expect((await verifyTurnstile({ ...base, fetchFn: reply(502, {}) })).outcome).toBe('fail_open');
    const internal = reply(200, { success: false, 'error-codes': ['internal-error'] });
    expect((await verifyTurnstile({ ...base, fetchFn: internal })).outcome).toBe('fail_open');
  });
});
