import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import type { AdminMetrics } from 'shared';
import { PrismaService } from '../prisma/prisma.service';
import { AdminGuard } from './admin.guard';

type DayRow = { day: Date; count: bigint };
const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Product-health aggregates (docs/spec/analytics.md §2). COUNT/GROUP BY only, never row-level user data.
 * ponytail: "days" are UTC days, and DAU/WAU/MAU use user_activity rows within the last 1/7/30 UTC days
 * (users' local dates, so ±1 day at the edges).
 */
@Controller('admin/metrics')
@UseGuards(AdminGuard)
export class MetricsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async get(@Query('days') daysParam?: string): Promise<AdminMetrics> {
    const days = [7, 30, 90].includes(Number(daysParam)) ? Number(daysParam) : 30;
    const since = new Date(Date.now() - (days - 1) * 86_400_000);
    since.setUTCHours(0, 0, 0, 0);
    const db = this.prisma;

    const series = (rows: DayRow[]) => {
      const m = new Map(rows.map((r) => [day(r.day), Number(r.count)]));
      return Array.from({ length: days }, (_, i) => {
        const d = day(new Date(since.getTime() + i * 86_400_000));
        return { day: d, count: m.get(d) ?? 0 };
      });
    };
    const activeWithin = async (n: number) =>
      Number((await db.$queryRaw<[{ c: bigint }]>`SELECT count(DISTINCT user_id) c FROM user_activity WHERE day > current_date - ${n}::int`)[0].c);

    const [totalUsers, verified, signupsInRange, signups, active, password, google, funnelRows, bySource, digestRows, security] = await Promise.all([
      db.user.count(),
      db.user.count({ where: { emailVerifiedAt: { not: null } } }),
      db.user.count({ where: { createdAt: { gte: since } } }),
      db.$queryRaw<DayRow[]>`SELECT date_trunc('day', created_at AT TIME ZONE 'UTC') AS day, count(*) FROM users WHERE created_at >= ${since} GROUP BY 1`,
      db.$queryRaw<DayRow[]>`SELECT day::timestamp AS day, count(DISTINCT user_id) FROM user_activity WHERE day >= ${since}::date GROUP BY 1`,
      db.user.count({ where: { passwordHash: { not: null } } }),
      db.user.count({ where: { googleSub: { not: null } } }),
      db.$queryRaw<[{ signed_up: bigint; added: bigint; paid: bigint }]>`
        SELECT count(*) signed_up,
               count(*) FILTER (WHERE EXISTS (SELECT 1 FROM expenses e WHERE e.user_id = u.id)) added,
               count(*) FILTER (WHERE EXISTS (SELECT 1 FROM payments p WHERE p.user_id = u.id)) paid
        FROM users u WHERE u.created_at >= ${since}`,
      db.$queryRaw<{ day: Date; source: string; count: bigint }[]>`
        SELECT date_trunc('day', created_at AT TIME ZONE 'UTC') AS day, source::text, count(*) FROM expenses WHERE created_at >= ${since} GROUP BY 1, 2`,
      db.$queryRaw<{ day: Date; status: string; count: bigint }[]>`
        SELECT digest_date::timestamp AS day, status::text, count(*) FROM reminder_log WHERE digest_date >= ${since}::date GROUP BY 1, 2`,
      db.securityEvent.groupBy({ by: ['kind'], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    ]);

    const pivot = <K extends string>(rows: { day: Date; count: bigint }[], keyOf: (r: never) => string, keys: K[]) => {
      const m = new Map<string, Record<K, number>>();
      for (const r of rows) {
        const rec = m.get(day(r.day)) ?? (Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>);
        rec[keyOf(r as never) as K] = Number(r.count);
        m.set(day(r.day), rec);
      }
      return series([]).map(({ day: d }) => ({ day: d, ...(m.get(d) ?? (Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>)) }));
    };
    const sec = (k: string) => security.find((s) => s.kind === k)?._count._all ?? 0;

    return {
      days,
      kpis: {
        totalUsers,
        verifiedPct: totalUsers ? verified / totalUsers : 0,
        dau: await activeWithin(1),
        wau: await activeWithin(7),
        mau: await activeWithin(30),
        signupsInRange,
      },
      signupsByDay: series(signups),
      activeByDay: series(active),
      signupMethod: { password, google },
      funnel: { signedUp: Number(funnelRows[0].signed_up), addedExpense: Number(funnelRows[0].added), markedPaid: Number(funnelRows[0].paid) },
      expensesBySource: pivot(bySource, (r: { source: string }) => r.source, ['manual', 'import']),
      digests: pivot(digestRows, (r: { status: string }) => r.status, ['sent', 'failed']),
      security: { turnstileReject: sec('turnstile_reject'), turnstileFailOpen: sec('turnstile_fail_open'), disposableReject: sec('disposable_reject') },
    };
  }
}
