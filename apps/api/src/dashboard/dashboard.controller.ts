import { Controller, Get, Query } from '@nestjs/common';
import { buildDashboard, DashboardQuery, periodOf, todayIn, type Dashboard } from 'shared';
import { UserId } from '../common/auth.decorators';
import { fromDbDate, toDbDate } from '../common/dates';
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
    const { start } = periodOf(range, today, query.weekStart);

    const [active, payments] = await Promise.all([
      this.expenses.list(userId, { status: 'active', sort: 'nextDueDate', order: 'asc' }),
      this.prisma.payment.findMany({
        where: { userId, paidOn: { gte: toDbDate(start), lte: toDbDate(today) } },
        select: { paidOn: true, amountMinor: true, currency: true, expense: { select: { kind: true } } },
      }),
    ]);
    return buildDashboard({
      expenses: active,
      payments: payments.map((payment) => ({
        paidOn: fromDbDate(payment.paidOn),
        currency: payment.currency,
        amountMinor: Number(payment.amountMinor),
        kind: payment.expense.kind,
      })),
      today,
      range,
      weekStart: query.weekStart,
      leadDays: user.leadDays,
    });
  }
}
