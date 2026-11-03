import 'reflect-metadata';
import cookieParser from 'cookie-parser';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { env } from './config';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix('v1');
  app.set('trust proxy', 1); // one proxy hop (Caddy / PaaS router) in front of the API
  app.useBodyParser('json', { limit: '1.5mb' }); // CSV import sends the file as JSON text (max 1 MB)
  app.use(cookieParser());
  // Only the marketing site is indexed (docs/spec/marketing-site.md); keep every API response out of search.
  app.use((_req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => {
    res.setHeader('X-Robots-Tag', 'noindex');
    next();
  });
  app.enableCors({ origin: env.WEB_ORIGIN, credentials: true });
  app.enableShutdownHooks();
  await app.listen(env.PORT);
}
bootstrap();
