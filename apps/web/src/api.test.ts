import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { refreshSession as RefreshSession } from './api';

let refreshSession: typeof RefreshSession;

beforeAll(async () => {
  vi.stubEnv('VITE_API_URL', 'http://api.test');
  ({ refreshSession } = await import('./api'));
});

afterEach(() => vi.unstubAllGlobals());

const respond = (status: number) => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status })));

describe('refreshSession', () => {
  it('is unreachable, not signed out, when no response arrives (offline)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    expect(await refreshSession()).toBe('unreachable');
  });

  it('is unreachable when the API is down behind a proxy', async () => {
    respond(502);
    expect(await refreshSession()).toBe('unreachable');
  });

  it('is signed out when the server rejects the session', async () => {
    respond(401);
    expect(await refreshSession()).toBeNull();
  });
});
