import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { advance, PaymentListQuery, PaymentUpdate } from 'shared';
import type { z } from 'zod';
import { UserId } from '../common/auth.decorators';
import { fromDbDate, toDbDate } from '../common/dates';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { paymentInclude, scheduleOf, toPaymentDto } from './mappers';

const Id = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

@Controller('payments')
export class PaymentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@UserId() userId: string, @Query(new ZodPipe(PaymentListQuery)) q: z.output<typeof PaymentListQuery>) {
    const rows = await this.prisma.payment.findMany({
      where: {
        userId,
        expenseId: q.expenseId,
        paidOn: { gte: q.from ? toDbDate(q.from) : undefined, lte: q.to ? toDbDate(q.to) : undefined },
      },
      include: paymentInclude,
      orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(toPaymentDto);
  }

  @Patch(':id')
  async update(@UserId() userId: string, @Param('id', Id) id: string, @Body(new ZodPipe(PaymentUpdate)) body: z.output<typeof PaymentUpdate>) {
    await this.find(userId, id);
    const row = await this.prisma.payment.update({
      where: { id },
      data: {
        paidOn: body.paidOn ? toDbDate(body.paidOn) : undefined,
        amountMinor: body.amountMinor === undefined ? undefined : BigInt(body.amountMinor),
        ...('note' in body && { note: body.note }),
      },
      include: paymentInclude,
    });
    return toPaymentDto(row);
  }

  /**
   * Deleting a payment doesn't move the due date, unless `?undo=true` (the "Undo" toast right after
   * Mark paid): then, if nothing has moved since, the expense goes back to the occurrence this payment covered.
   * Restoring the date directly (not via PATCH) keeps the month-end anchor intact.
   */
  @Delete(':id')
  @HttpCode(204)
  async remove(@UserId() userId: string, @Param('id', Id) id: string, @Query('undo') undo?: string) {
    const p = await this.find(userId, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.payment.delete({ where: { id } });
      if (undo !== 'true' || !p.forDueDate) return;
      const e = await tx.expense.findUniqueOrThrow({ where: { id: p.expenseId } });
      const schedule = scheduleOf(e);
      const covered = fromDbDate(p.forDueDate);
      if (schedule && e.nextDueDate && fromDbDate(e.nextDueDate) === advance(covered, schedule)) {
        await tx.expense.update({ where: { id: e.id }, data: { nextDueDate: p.forDueDate } });
      } else if (!schedule && e.settledAt) {
        await tx.expense.update({ where: { id: e.id }, data: { settledAt: null } });
      }
    });
  }

  private async find(userId: string, id: string) {
    const p = await this.prisma.payment.findFirst({ where: { id, userId } });
    if (!p) throw new NotFoundException('Payment not found');
    return p;
  }
}
