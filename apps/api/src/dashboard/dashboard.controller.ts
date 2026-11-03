import { Controller, Get } from '@nestjs/common';
import { bucketize, committedTotals, todayIn, type Dashboard } from 'shared';
import { UserId } from '../common/auth.decorators';
import { ExpensesService } from '../expenses/expenses.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly expenses: ExpensesService,
  ) {}

  @Get()
  async get(@UserId() userId: string): Promise<Dashboard> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const today = todayIn(user.timezone);
    const active = await this.expenses.list(userId, { status: 'active', sort: 'nextDueDate', order: 'asc' });
    // The screen always looks at least a week ahead; the email uses leadDays exactly.
    const upcomingDays = Math.max(user.leadDays, 7);
    return { today, upcomingDays, ...bucketize(active, today, upcomingDays), totals: committedTotals(active) };
  }
}
