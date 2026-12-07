import { Controller, Get, Query } from '@nestjs/common';
import {
  bucketize,
  committedTotals,
  DashboardQuery,
  daysBetween,
  periodOf,
  spentTotals,
  todayIn,
  type Dashboard,
} from 'shared';
import { UserId } from '../common/auth.decorators';
import { toDbDate } from '../common/dates';
import { ZodPipe } from '../common/zod.pipe';
import { ExpensesService } from '../expenses/expenses.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly expenses: ExpensesService,
  ) {}

  @Get()
  async get(@UserId() userId: string, @Query(new ZodPipe(DashboardQuery)) query: DashboardQuery): Promise<Dashboard> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const today = todayIn(user.timezone);
    const range = query.range ?? user.dashboardRange;
    const { start, end } = periodOf(range, today, query.weekStart);
    // Look to the end of the period, and never less far than the email digest (leadDays) does.
    const upcomingDays = Math.max(daysBetween(today, end), user.leadDays);

    const [active, payments] = await Promise.all([
      this.expenses.list(userId, { status: 'active', sort: 'nextDueDate', order: 'asc' }),
      this.prisma.payment.findMany({
        where: { userId, paidOn: { gte: toDbDate(start), lte: toDbDate(today) } },
        select: { amountMinor: true, currency: true, expense: { select: { kind: true } } },
      }),
    ]);
    const spent = spentTotals(
      payments.map((payment) => ({
        currency: payment.currency,
        amountMinor: Number(payment.amountMinor),
        kind: payment.expense.kind,
      })),
    );
    return {
      today,
      range,
      periodStart: start,
      periodEnd: end,
      upcomingDays,
      ...bucketize(active, today, upcomingDays),
      totals: committedTotals(active),
      spent,
    };
  }
}
