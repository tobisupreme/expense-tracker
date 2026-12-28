import { AuthResponse } from 'shared';
import { API_URL } from './env';

/** Access token lives in memory only (never localStorage); the refresh token is an httpOnly cookie. */
let accessToken: string | null = null;
let onSessionLost: () => void = () => {};

export const setAccessToken = (t: string | null) => (accessToken = t);
export const setOnSessionLost = (fn: () => void) => (onSessionLost = fn);

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Field-level messages from the API's Zod validation: { email: "Invalid email address" } */
    public fields: Record<string, string> = {},
    /** The API's request id; support finds the exact log line with it. */
    public requestId?: string,
  ) {
    super(message);
  }
}

/** "Something went wrong (Ref: 6ae3aee5)": short enough to read out, unique enough to grep for. */
const withRef = (message: string, requestId?: string) => (requestId ? `${message} (Ref: ${requestId.slice(0, 8)})` : message);

/**
 * The new session; null when the server turned it down (signed out); 'unreachable' when there was
 * no answer to trust (offline, or the API is down), which must not sign anyone out.
 */
export type Refreshed = AuthResponse | null | 'unreachable';

let refreshing: Promise<Refreshed> | null = null;

/** POST /auth/refresh, de-duplicated so concurrent 401s share one rotation. */
export function refreshSession(): Promise<Refreshed> {
  refreshing ??= fetch(`${API_URL}/v1/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then(
      async (res): Promise<Refreshed> => {
        if (res.status >= 500) return 'unreachable';
        if (!res.ok) return null;
        const session = AuthResponse.parse(await res.json());
        accessToken = session.accessToken;
        return session;
      },
      // fetch rejects only when no response arrived at all.
      () => 'unreachable' as const,
    )
    .catch(() => null)
    .finally(() => (refreshing = null));
  return refreshing;
}

type Options = { method?: string; body?: unknown; raw?: boolean };

export async function api<T = unknown>(path: string, opts: Options = {}, retried = false): Promise<T> {
  const res = await fetch(`${API_URL}/v1${path}`, {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    credentials: 'include',
    headers: {
      ...(opts.body !== undefined && { 'content-type': 'application/json' }),
      ...(accessToken && { authorization: `Bearer ${accessToken}` }),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });

  if (res.status === 401 && !retried && !path.startsWith('/auth/')) {
    const session = await refreshSession();
    if (session === null) onSessionLost();
    else if (session !== 'unreachable') return api<T>(path, opts, true);
  }
  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  return (opts.raw ? res : res.json()) as Promise<T>;
}

async function toError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => ({}))) as { message?: unknown; requestId?: string };
  const requestId = body.requestId ?? res.headers.get('x-request-id') ?? undefined;
  if (Array.isArray(body.message)) {
    const fields = Object.fromEntries(
      (body.message as { path: string; message: string }[]).map((i) => [i.path, i.message]),
    );
    return new ApiError(res.status, withRef('Please fix the highlighted fields', requestId), fields, requestId);
  }
  const fallback = res.status === 429 ? 'Too many attempts. Wait a minute and try again.' : 'Something went wrong';
  return new ApiError(res.status, withRef(typeof body.message === 'string' ? body.message : fallback, requestId), {}, requestId);
}
