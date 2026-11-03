import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { bucketize, formatMoney, todayIn } from 'shared';
import { toDbDate } from '../common/dates';
import { ExpensesService } from '../expenses/expenses.service';
import type { User } from '../generated/prisma/client';
import { MailService } from '../mail/mail.service';
import { digest } from '../mail/templates';
import { PrismaService } from '../prisma/prisma.service';

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * Hourly job (docs/spec/recurrence-and-reminders.md#daily-digest-job). Runs in-process; a unique
 * (user_id, digest_date) row makes it safe across retries and multiple instances.
 */
@Injectable()
export class RemindersService {
  private readonly log = new Logger(RemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly expenses: ExpensesService,
    private readonly mail: MailService,
  ) {}

  @Cron('0 * * * *')
  async hourly(): Promise<void> {
    await this.sendDueDigests();
    await this.cleanupTokens();
  }

  /** Users whose local time is 08:xx right now. ponytail: half-hour timezones get theirs at 08:30. */
  async sendDueDigests(): Promise<number> {
    // Raw SQL only for the timezone filter (Prisma can't express it); rows come back via Prisma for camelCase fields.
    const due = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM users
      WHERE digest_enabled AND email_verified_at IS NOT NULL
        AND extract(hour FROM now() AT TIME ZONE timezone) = 8`;
    const users = await this.prisma.user.findMany({ where: { id: { in: due.map((u) => u.id) } } });
    let sent = 0;
    for (const u of users) if (await this.sendDigest(u, { dedupe: true })) sent++;
    if (users.length) this.log.log(`digest: ${sent} sent of ${users.length} candidates`);
    return sent;
  }

  /** Returns true if an email went out. `dedupe: false` is only for the dev trigger. */
  async sendDigest(user: User, { dedupe }: { dedupe: boolean }): Promise<boolean> {
    const today = todayIn(user.timezone);
    const active = await this.expenses.list(user.id, { status: 'active', sort: 'nextDueDate', order: 'asc' });
    const { pastDue, dueToday, upcoming } = bucketize(active, today, user.leadDays);
    if (!pastDue.length && !dueToday.length && !upcoming.length) return false;

    const key = { userId: user.id, digestDate: toDbDate(today) };
    if (dedupe) {
      const { count } = await this.prisma.reminderLog.createMany({ data: [{ ...key, status: 'sent' }], skipDuplicates: true });
      if (count === 0) return false; // another instance / earlier run already handled today
    } else {
      await this.prisma.reminderLog.upsert({ where: { userId_digestDate: key }, create: { ...key, status: 'sent' }, update: { status: 'sent' } });
    }

    try {
      await this.mail.send(
        digest(user.email, user.name, { pastDue, dueToday, upcoming }, { money: (m, c) => formatMoney(m, c, 'en'), date: longDate }),
      );
      return true;
    } catch (err) {
      // ponytail: a failed digest is dropped for the day (the row stays as `failed` for admin analytics); queue + retries if delivery matters more.
      this.log.error(`digest to ${user.id} failed: ${(err as Error).message}`);
      await this.prisma.reminderLog.update({ where: { userId_digestDate: key }, data: { status: 'failed' } });
      return false;
    }
  }

  private async cleanupTokens(): Promise<void> {
    const cutoff = new Date(Date.now() - 24 * 3600 * 1000);
    await this.prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: cutoff } } });
    await this.prisma.emailToken.deleteMany({ where: { expiresAt: { lt: cutoff } } });
  }
}
