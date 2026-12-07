import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Logger } from 'nestjs-pino';
import { rootLogger } from './logger';

// Load .env before anything reads process.env (LOG_LEVEL included). Real env vars win.
try {
  process.loadEnvFile();
} catch {
  // no .env file: CI / production
}

// Last-resort handlers: log the reason synchronously (pino's fatal flushes), then exit non-zero
// so the container/PaaS restarts us instead of leaving a half-dead process.
process.on('uncaughtException', (err) => {
  rootLogger.fatal({ err }, 'uncaught exception');
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  rootLogger.fatal({ err: reason }, 'unhandled promise rejection');
  process.exit(1);
});
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => rootLogger.info({ signal }, 'shutdown requested'));
}

async function bootstrap() {
  const startedAt = Date.now();
  // Imported here, not at the top: config validates env vars at import time, and a bad .env
  // must land in the catch below instead of crashing before any logger exists.
  // (.js extensions: under nodenext these stay real ESM imports, which need them.)
  const { AppModule } = await import('./app.module.js');
  const { env, adminEmails } = await import('./config.js');

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true, // hold Nest's boot logs until the pino logger below takes over
    abortOnError: false, // DI/init errors throw to our catch instead of process.abort()
  });
  app.useLogger(app.get(Logger)); // flushes the buffered boot logs through pino

  app.setGlobalPrefix('v1');
  app.set('trust proxy', 1); // one proxy hop (nginx / PaaS router) in front of the API
  app.useBodyParser('json', { limit: '1.5mb' }); // CSV import sends the file as JSON text (max 1 MB)
  app.use(cookieParser());
  // Only the marketing site is indexed (docs/spec/marketing-site.md); keep every API response out of search.
  app.use((_req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => {
    res.setHeader('X-Robots-Tag', 'noindex');
    next();
  });
  app.enableCors({ origin: env.WEB_ORIGIN, credentials: true, exposedHeaders: ['X-Request-Id'] });
  app.enableShutdownHooks();

  await app.listen(env.PORT);

  // Startup diagnostics: what this instance is configured to do (never secret values).
  const { PrismaService } = await import('./prisma/prisma.service.js');
  const dbStart = Date.now();
  const db = await app
    .get(PrismaService)
    .$queryRaw`SELECT 1`.then(() => ({ ok: true, ms: Date.now() - dbStart }))
    .catch((err: Error) => ({ ok: false, error: err.message }));
  if (!db.ok) rootLogger.warn({ db }, 'database unreachable at startup; /v1/health will report it');

  rootLogger.info(
    {
      port: env.PORT,
      nodeEnv: env.NODE_ENV,
      node: process.version,
      webOrigin: env.WEB_ORIGIN,
      apiUrl: env.API_URL,
      logLevel: rootLogger.level,
      db,
      features: {
        turnstile: !!env.TURNSTILE_SECRET_KEY,
        googleSignIn: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
        smtp: `${env.SMTP_HOST}:${env.SMTP_PORT}`,
        admins: adminEmails.size,
      },
      bootMs: Date.now() - startedAt,
    },
    `API listening on :${env.PORT}`,
  );
}

bootstrap().catch((err: unknown) => {
  rootLogger.fatal({ err }, 'API failed to start');
  process.exit(1);
});
