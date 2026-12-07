import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import pino, { type Logger } from 'pino';
import type { Options as PinoHttpOptions } from 'pino-http';

/**
 * The one process-wide logger. It must not import ./config: it has to exist before config
 * validation runs, so startup failures (bad env, port in use, DI errors) can still be logged.
 *
 * LOG_LEVEL   trace | debug | info (default) | warn | error | fatal
 * LOG_PRETTY  "true" for human-readable lines (default outside production; needs the pino-pretty devDependency)
 */
const isProd = process.env.NODE_ENV === 'production';
const pretty = (process.env.LOG_PRETTY ?? String(!isProd)) === 'true';

function prettyStream() {
  try {
    // Synchronous stream (not a worker transport) so the last lines before a crash are never lost.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pinoPretty = require('pino-pretty') as typeof import('pino-pretty');
    return pinoPretty({
      sync: true,
      colorize: true,
      singleLine: true,
      errorLikeObjectKeys: ['err'], // our `error` summary is plain data: keep it on the line
      translateTime: 'SYS:HH:MM:ss.l',
      // The message already says "GET /v1/x 200 12ms"; keep only the ids. Production JSON keeps everything.
      ignore: 'pid,hostname,service,res,responseTime,req.method,req.url,req.userAgent',
    });
  } catch {
    return undefined; // pino-pretty not installed (production image): fall back to JSON
  }
}

export const rootLogger: Logger = pino(
  {
    level: process.env.LOG_LEVEL ?? 'info',
    base: { service: 'api' },
    timestamp: pino.stdTimeFunctions.isoTime,
    // Secrets never reach the logs, even at trace level.
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.password',
        '*.newPassword',
        '*.currentPassword',
        '*.token',
        '*.turnstileToken',
      ],
      censor: '[redacted]',
    },
  },
  pretty ? prettyStream() : undefined,
);

/**
 * Secrets that travel in URLs: the ICS feed token (path) and OAuth/email-link params (query).
 * ponytail: a fixed list; add here whenever a new route puts a credential in its URL.
 */
export function redactUrl(url: string): string {
  const [path, query] = url.split('?', 2);
  const safePath = path.replace(/(\/calendar\/feed\/)[^/]+(\.ics)$/, '$1[redacted]$2');
  if (!query) return safePath;
  const params = new URLSearchParams(query);
  for (const key of ['code', 'state', 'token']) if (params.has(key)) params.set(key, '[redacted]');
  return `${safePath}?${decodeURIComponent(params.toString())}`;
}

type Req = IncomingMessage & { id?: string; userId?: string; originalUrl?: string; ip?: string };

const REQUEST_ID = /^[\w.-]{1,128}$/;

/** HTTP request logging (pino-http): one line per request, with level by status. */
export const httpLogging: PinoHttpOptions<Req, ServerResponse> = {
  logger: rootLogger,
  // Reuse an upstream id (nginx / PaaS router) when it looks sane, else mint one; echo it back so a
  // user-reported error can be matched to its log line.
  genReqId: (req, res) => {
    const incoming = req.headers['x-request-id'];
    const id = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', id);
    return id;
  },
  customLogLevel: (req, res, err) => {
    if (err || res.statusCode >= 500) return 'error';
    if (req.url?.startsWith('/v1/health')) return 'silent'; // container health probes every 30s
    // Every page load of a signed-out visitor asks "am I signed in?": an expected 401, not a warning.
    if (res.statusCode === 401 && req.url?.startsWith('/v1/auth/refresh') && !/(^|;\s*)rt=/.test(req.headers.cookie ?? '')) {
      return 'info';
    }
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  customSuccessMessage: (req, res, ms) => `${req.method} ${redactUrl(req.originalUrl ?? req.url ?? '')} ${res.statusCode} ${Math.round(ms)}ms`,
  customErrorMessage: (req, res, err) => `${req.method} ${redactUrl(req.originalUrl ?? req.url ?? '')} ${res.statusCode} ${err.message}`,
  // Who made the request (set by the JWT guard, which runs before the response is logged).
  customProps: (req) => (req.userId ? { userId: req.userId } : {}),
  serializers: {
    req: (req: { id: string; method: string; url: string; remoteAddress?: string; headers: Record<string, string> }) => ({
      id: req.id,
      method: req.method,
      url: redactUrl(req.url),
      ip: req.headers['cf-connecting-ip'] ?? req.headers['x-forwarded-for']?.split(',')[0] ?? req.remoteAddress,
      userAgent: req.headers['user-agent'],
    }),
    res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
  },
};
