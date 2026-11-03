import { Injectable } from '@nestjs/common';
import { addDays, formatMoney, projectEvents, todayIn, type CalendarEvent } from 'shared';
import { env } from '../config';
import { ExpensesService } from '../expenses/expenses.service';
import { PrismaService } from '../prisma/prisma.service';
import { toICS } from './ics';

const apiHost = new URL(env.API_URL).host;

@Injectable()
export class CalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly expenses: ExpensesService,
  ) {}

  async events(userId: string, from: string, to: string): Promise<CalendarEvent[]> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { timezone: true } });
    const [active, payments] = await Promise.all([
      this.expenses.list(userId, { status: 'active', sort: 'nextDueDate', order: 'asc' }),
      this.expenses.listPayments(userId, { from, to }),
    ]);
    return projectEvents(active, payments, todayIn(user.timezone), from, to);
  }

  /** Subscription feed: payments from the last 90 days + due dates for the next 12 months, one VEVENT each (D12). */
  async feed(userId: string, timezone: string): Promise<string> {
    const today = todayIn(timezone);
    const events = await this.events(userId, addDays(today, -90), addDays(today, 365));
    const prefix = { overdue: '⚠ Overdue: ', due: '', paid: '✓ Paid: ' };
    return toICS(
      events.map((e) => ({
        uid: `${e.id}@${apiHost}`,
        date: e.date,
        summary: `${prefix[e.type]}${e.name} · ${formatMoney(e.amountMinor, e.currency, 'en')}`,
        description: [
          e.categoryName && `Category: ${e.categoryName}`,
          `Open: ${env.WEB_ORIGIN}/expenses/${e.expenseId}`,
          '',
          `Expense Tracker — ${env.SITE_URL}`,
        ]
          .filter((l) => l !== null)
          .join('\n'),
      })),
      'Expenses',
    );
  }
}
