import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { env } from '../config';

const SLOW_QUERY_MS = Number(process.env.SLOW_QUERY_MS ?? 500);

// Event-emitting log levels, typed so $on('query' | 'warn' | 'error') is checked.
type ClientOptions = {
  adapter: PrismaPg;
  log: [{ emit: 'event'; level: 'query' }, { emit: 'event'; level: 'warn' }, { emit: 'event'; level: 'error' }];
};

@Injectable()
export class PrismaService extends PrismaClient<ClientOptions> implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Prisma');

  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
      log: [
        { emit: 'event', level: 'query' },
        { emit: 'event', level: 'warn' },
        { emit: 'event', level: 'error' },
      ],
    });
  }

  onModuleInit() {
    // Every query at debug (LOG_LEVEL=debug), slow ones at warn. Params are never logged: they hold user data.
    this.$on('query', (e) => {
      const ms = Math.round(e.duration * 10) / 10;
      const entry = { durationMs: ms, query: e.query.slice(0, 500) };
      if (e.duration >= SLOW_QUERY_MS) this.log.warn(entry, `slow query (${ms}ms)`);
      else this.log.debug(entry, 'query');
    });
    this.$on('warn', (e) => this.log.warn({ target: e.target }, e.message));
    this.$on('error', (e) => this.log.error({ target: e.target }, e.message));
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
