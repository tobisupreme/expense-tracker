import { Controller, Get, Header } from '@nestjs/common';
import Papa from 'papaparse';
import { annualEquivalent, describeSchedule, toDecimalString } from 'shared';
import { UserId } from '../common/auth.decorators';
import { fromDbDate, fromDbDateOrNull } from '../common/dates';
import { PrismaService } from '../prisma/prisma.service';

/** Spreadsheet apps execute cells starting with these as formulas (CSV injection). */
const safe = (v: string | null | undefined) => (v && /^[=+\-@\t\r]/.test(v) ? `'${v}` : (v ?? ''));
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

@Controller('export')
export class ExportController {
  constructor(private readonly prisma: PrismaService) {}

  /** Same columns as the import format, so an export can be re-imported. */
  @Get('expenses.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="expenses.csv"')
  async expenses(@UserId() userId: string) {
    const rows = await this.prisma.expense.findMany({
      where: { userId },
      include: { category: true, paymentMethod: true },
      orderBy: { name: 'asc' },
    });
    return Papa.unparse(
      rows.map((e) => {
        const amount = Number(e.amountMinor);
        const recurring = e.intervalUnit && e.intervalCount;
        return {
          Expense: safe(e.name),
          Category: safe(e.category?.name),
          Provider: safe(e.provider),
          Amount: toDecimalString(amount, e.currency),
          Currency: e.currency,
          Frequency: recurring ? describeSchedule(e.intervalUnit!, e.intervalCount!) : 'One-off',
          'Next Due Date': fromDbDateOrNull(e.nextDueDate) ?? '',
          'Auto-Renew?': e.autoRenew ? 'Yes' : 'No',
          'Payment Method': safe(e.paymentMethod?.name),
          Status: cap(e.status),
          Notes: safe(e.notes),
          'Annual Cost': recurring ? toDecimalString(annualEquivalent(amount, e.intervalUnit!, e.intervalCount!), e.currency) : '',
        };
      }),
    );
  }

  @Get('payments.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="payments.csv"')
  async payments(@UserId() userId: string) {
    const rows = await this.prisma.payment.findMany({
      where: { userId },
      include: { expense: { include: { category: true } } },
      orderBy: { paidOn: 'desc' },
    });
    return Papa.unparse(
      rows.map((p) => ({
        'Paid On': fromDbDate(p.paidOn),
        Expense: safe(p.expense.name),
        Category: safe(p.expense.category?.name),
        Amount: toDecimalString(Number(p.amountMinor), p.currency),
        Currency: p.currency,
        'For Due Date': fromDbDateOrNull(p.forDueDate) ?? '',
        Note: safe(p.note),
      })),
    );
  }
}
