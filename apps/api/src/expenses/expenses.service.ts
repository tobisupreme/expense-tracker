import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { advance, nextDue, type ExpenseListQuery } from 'shared';
import type { z } from 'zod';
import { fromDbDate, fromDbDateOrNull, toDbDate } from '../common/dates';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { userToday } from '../users/users';
import { expenseInclude, paymentInclude, scheduleOf, toExpenseDto, toPaymentDto, type ExpenseRow } from './mappers';

// Shared exports the schemas and their *input* types; services work on the parsed (output) shapes.
type CreateInput = z.output<typeof import('shared').ExpenseCreate>;
type UpdateInput = z.output<typeof import('shared').ExpenseUpdate>;
type ListQuery = z.output<typeof ExpenseListQuery>;
type PayInput = z.output<typeof import('shared').PayRequest>;
type SkipInput = z.output<typeof import('shared').SkipRequest>;

const anchored = (unit: string) => unit === 'month' || unit === 'year';
const dayOf = (date: string) => Number(date.slice(8, 10));

function assertScheduleFits(e: ExpenseRow, kind: ExpenseRow['kind'], dto: UpdateInput) {
  if (dto.schedule && kind === 'one_off') {
    throw new BadRequestException([{ path: 'schedule', message: 'One-off expenses have no schedule' }]);
  }
  if (kind === 'recurring' && e.kind === 'one_off' && !dto.schedule) {
    throw new BadRequestException([{ path: 'schedule', message: 'Choose how often it repeats' }]);
  }
}

/** Whether it has moved past the bill due on `date`: paid or skipped, or finished on it. */
function movedPast(e: ExpenseRow, date: string) {
  const stored = fromDbDateOrNull(e.nextDueDate);
  return !!stored && (date < stored || (!!e.settledAt && date <= stored));
}

/** The plain fields a PATCH sets. */
/** The due date and month-end anchor an update writes: a new date re-anchors; a new schedule alone keeps the anchor. */
function dueDateChanges(e: ExpenseRow, dto: UpdateInput, unit: string): Prisma.ExpenseUncheckedUpdateInput {
  if (dto.nextDueDate !== undefined) {
    return {
      nextDueDate: dto.nextDueDate ? toDbDate(dto.nextDueDate) : null,
      anchorDay: anchored(unit) && dto.nextDueDate ? dayOf(dto.nextDueDate) : null,
    };
  }
  if (!dto.schedule) return {};
  const next = fromDbDateOrNull(e.nextDueDate);
  return { anchorDay: anchored(unit) && next ? (e.anchorDay ?? dayOf(next)) : null };
}

/** A new due date can't come after the end (the new one, if the schedule changes too, else the stored one). */
function assertDueBeforeEnd(e: ExpenseRow, dto: UpdateInput) {
  const endsOn = dto.schedule ? dto.schedule.endsOn : fromDbDateOrNull(e.endsOn);
  if (dto.nextDueDate && endsOn && dto.nextDueDate > endsOn) {
    throw new BadRequestException([{ path: 'nextDueDate', message: 'That’s after it ends' }]);
  }
}
function fieldChanges(dto: UpdateInput): Prisma.ExpenseUncheckedUpdateInput {
  const data: Prisma.ExpenseUncheckedUpdateInput = {
    name: dto.name,
    categoryId: dto.categoryId,
    provider: dto.provider,
    amountMinor: dto.amountMinor === undefined ? undefined : BigInt(dto.amountMinor),
    currency: dto.currency,
    paymentMethodId: dto.paymentMethodId,
    autoRenew: dto.autoRenew,
    status: dto.status,
    notes: dto.notes,
  };
  // Optional text fields arrive as null when cleared; only send what the client actually included.
  for (const key of ['provider', 'notes'] as const) if (!(key in dto)) delete data[key];
  return data;
}

/** Converting between one-off and recurring. Returns the request as the rest of the update should read it. */
function switchKind(e: ExpenseRow, kind: ExpenseRow['kind'], dto: UpdateInput, data: Prisma.ExpenseUncheckedUpdateInput): UpdateInput {
  data.kind = kind;
  if (kind === 'one_off') {
    // Past payments stay in its history; only the schedule goes.
    Object.assign(data, { intervalUnit: null, intervalCount: null, anchorDay: null, endsOn: null, autoRenew: false });
    return dto;
  }
  data.settledAt = null;
  // A paid one-off's old due date is spent; without a new one it lands in "Needs a date".
  return e.settledAt && dto.nextDueDate === undefined ? { ...dto, nextDueDate: null } : dto;
}

@Injectable()
export class ExpensesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, q: ListQuery) {
    const dir = q.order;
    const orderings: Record<ListQuery['sort'], Prisma.ExpenseOrderByWithRelationInput[]> = {
      amount: [{ amountMinor: dir }],
      name: [{ name: dir }],
      nextDueDate: [{ nextDueDate: { sort: dir, nulls: 'last' } }, { name: 'asc' }],
    };
    const orderBy = orderings[q.sort];
    const rows = await this.prisma.expense.findMany({
      where: {
        userId,
        status: q.status,
        kind: q.kind,
        categoryId: q.categoryId,
        ...(q.q && {
          OR: [
            { name: { contains: q.q, mode: 'insensitive' } },
            { provider: { contains: q.q, mode: 'insensitive' } },
          ],
        }),
      },
      include: expenseInclude,
      orderBy,
    }); // ponytail: no pagination; add a cursor when a user has hundreds of expenses.
    const today = await userToday(this.prisma, userId);
    return rows.map((r) => toExpenseDto(r, today));
  }

  async listPayments(userId: string, q: { expenseId?: string; from?: string; to?: string }) {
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

  async get(userId: string, id: string) {
    return toExpenseDto(await this.find(userId, id), await userToday(this.prisma, userId));
  }

  /** Idempotent when the client sends an id: a retry returns the row the first attempt created. */
  async create(userId: string, dto: CreateInput) {
    if (dto.id) {
      const existing = await this.findCreated(userId, dto.id);
      if (existing) return existing;
    }
    try {
      return await this.insert(userId, dto);
    } catch (err) {
      // Two retries of the same create raced each other: the loser returns the winner's row.
      if (dto.id && (err as { code?: string }).code === 'P2002') {
        const existing = await this.findCreated(userId, dto.id);
        if (existing) return existing;
      }
      throw err;
    }
  }

  private async findCreated(userId: string, id: string) {
    const row = await this.prisma.expense.findUnique({ where: { id }, include: expenseInclude });
    if (!row) return null;
    if (row.userId !== userId) throw new ConflictException('That expense id is already in use');
    return this.dto(userId, row);
  }

  private async insert(userId: string, dto: CreateInput) {
    await this.assertOwnedRefs(userId, dto.categoryId, dto.paymentMethodId);
    const base = {
      ...(dto.id && { id: dto.id }),
      userId,
      kind: dto.kind,
      name: dto.name,
      categoryId: dto.categoryId ?? null,
      provider: dto.provider,
      amountMinor: BigInt(dto.amountMinor),
      currency: dto.currency,
      paymentMethodId: dto.paymentMethodId ?? null,
      autoRenew: dto.autoRenew,
      status: dto.status,
      notes: dto.notes,
      nextDueDate: dto.nextDueDate ? toDbDate(dto.nextDueDate) : null,
    };

    if (dto.kind === 'recurring') {
      const { unit, count, endsOn } = dto.schedule;
      const row = await this.prisma.expense.create({
        data: {
          ...base,
          intervalUnit: unit,
          intervalCount: count,
          endsOn: endsOn ? toDbDate(endsOn) : null,
          anchorDay: anchored(unit) && dto.nextDueDate ? dayOf(dto.nextDueDate) : null,
        },
        include: expenseInclude,
      });
      return this.dto(userId, row);
    }

    // One-off logged as already paid: the expense is settled and its payment recorded together.
    if (dto.paidOn) {
      const paidOn = dto.paidOn;
      const row = await this.prisma.$transaction(async (tx) => {
        const e = await tx.expense.create({ data: { ...base, settledAt: new Date() } });
        await tx.payment.create({
          data: { userId, expenseId: e.id, paidOn: toDbDate(paidOn), amountMinor: e.amountMinor, currency: e.currency },
        });
        return tx.expense.findUniqueOrThrow({ where: { id: e.id }, include: expenseInclude });
      });
      return this.dto(userId, row);
    }
    return this.dto(userId, await this.prisma.expense.create({ data: base, include: expenseInclude }));
  }

  async update(userId: string, id: string, dto: UpdateInput) {
    const e = await this.find(userId, id);
    await this.assertOwnedRefs(userId, dto.categoryId, dto.paymentMethodId);
    const kind = dto.kind ?? e.kind;
    assertScheduleFits(e, kind, dto);

    const data = fieldChanges(dto);
    if (kind !== e.kind) dto = switchKind(e, kind, dto, data);

    if (kind === 'recurring') this.recurringChanges(e, dto, data);
    else if (dto.nextDueDate !== undefined) data.nextDueDate = dto.nextDueDate ? toDbDate(dto.nextDueDate) : null;

    return this.dto(userId, await this.prisma.expense.update({ where: { id }, data, include: expenseInclude }));
  }

  /** Schedule, end and due date for an expense that is (or is becoming) recurring. */
  private recurringChanges(e: ExpenseRow, dto: UpdateInput, data: Prisma.ExpenseUncheckedUpdateInput) {
    const unit = dto.schedule?.unit ?? e.intervalUnit!;
    if (dto.schedule) {
      data.intervalUnit = dto.schedule.unit;
      data.intervalCount = dto.schedule.count;
      data.endsOn = dto.schedule.endsOn ? toDbDate(dto.schedule.endsOn) : null;
      if (e.kind === 'recurring' && dto.nextDueDate === undefined) this.applyEnd(e, dto.schedule, data);
    }
    assertDueBeforeEnd(e, dto);
    Object.assign(data, dueDateChanges(e, dto, unit));
  }

  /**
   * A new end on a recurring expense whose due date isn't changing too. If it had finished (its last
   * payment made), a later end reopens it at the next date; otherwise the end can't come before the
   * date still owed.
   */
  private applyEnd(e: ExpenseRow, schedule: NonNullable<UpdateInput['schedule']>, data: Prisma.ExpenseUncheckedUpdateInput) {
    const stored = fromDbDateOrNull(e.nextDueDate);
    const endsOn = schedule.endsOn ?? null;
    if (!stored) return;
    if (e.settledAt) {
      const reopenOn = advance(stored, { ...schedule, anchorDay: e.anchorDay });
      if (!endsOn || reopenOn <= endsOn) Object.assign(data, { settledAt: null, nextDueDate: toDbDate(reopenOn) });
    } else if (endsOn && endsOn < stored) {
      throw new BadRequestException([{ path: 'schedule', message: 'It can’t end before its next due date' }]);
    }
  }

  async remove(userId: string, id: string) {
    await this.find(userId, id);
    await this.prisma.expense.delete({ where: { id } }); // payments cascade
  }

  /**
   * Mark paid: record a payment and (recurring) advance one period, or settle it (a one-off, or a
   * recurring one's last). Given the payment's id, a resend returns the payment the first made.
   */
  async pay(userId: string, id: string, dto: PayInput) {
    if (dto.id) {
      const done = await this.findPaid(userId, id, dto.id);
      if (done) return done;
    }
    try {
      return await this.recordPayment(userId, id, dto);
    } catch (err) {
      // Two sends of the same payment raced: the loser returns the winner's.
      const done = dto.id && (await this.findPaid(userId, id, dto.id));
      if (done) return done;
      throw err;
    }
  }

  private async findPaid(userId: string, expenseId: string, paymentId: string) {
    const p = await this.prisma.payment.findUnique({ where: { id: paymentId }, include: paymentInclude });
    if (!p) return null;
    if (p.userId !== userId || p.expenseId !== expenseId) throw new ConflictException('That payment id is already in use');
    return { expense: await this.get(userId, expenseId), payment: toPaymentDto(p) };
  }

  private async recordPayment(userId: string, id: string, dto: PayInput) {
    const e = await this.find(userId, id);
    const due = this.assertActionable(e, dto.forDueDate);
    const today = await userToday(this.prisma, userId);
    const schedule = scheduleOf(e);
    const after = schedule && nextDue(due, schedule);

    const [, payment] = await this.prisma.$transaction(async (tx) => {
      // Conditional update: if another request already moved this due date, fail instead of double-paying.
      const { count } = await tx.expense.updateMany({
        where: { id, nextDueDate: toDbDate(due), settledAt: null },
        data: after ? { nextDueDate: toDbDate(after) } : { settledAt: new Date() },
      });
      if (count === 0) throw new ConflictException('This expense changed in the meantime. Refresh and try again.');
      const p = await tx.payment.create({
        data: {
          ...(dto.id && { id: dto.id }),
          userId,
          expenseId: id,
          paidOn: toDbDate(dto.paidOn ?? today),
          amountMinor: BigInt(dto.amountMinor ?? Number(e.amountMinor)),
          currency: e.currency,
          forDueDate: toDbDate(due),
          note: dto.note,
        },
        include: paymentInclude,
      });
      return [null, p] as const;
    });
    return { expense: await this.get(userId, id), payment: toPaymentDto(payment) };
  }

  /**
   * Skip: advance a recurring expense one period without recording a payment. Skipping its last
   * settles it. Given the bill's date, a resend once it's past that bill is done, not skipped again.
   */
  async skip(userId: string, id: string, dto: SkipInput = {}) {
    const e = await this.find(userId, id);
    const schedule = scheduleOf(e);
    if (!schedule) throw new ConflictException('Only recurring expenses can be skipped');
    if (dto.forDueDate && movedPast(e, dto.forDueDate)) return this.dto(userId, e);
    const due = this.assertActionable(e, dto.forDueDate);
    const after = nextDue(due, schedule);
    const { count } = await this.prisma.expense.updateMany({
      where: { id, nextDueDate: toDbDate(due), settledAt: null },
      data: after ? { nextDueDate: toDbDate(after) } : { settledAt: new Date() },
    });
    if (count === 0) {
      // Two sends of the same skip raced: the loser finds it done.
      const now = await this.find(userId, id);
      if (dto.forDueDate && movedPast(now, dto.forDueDate)) return this.dto(userId, now);
      throw new ConflictException('This expense changed in the meantime. Refresh and try again.');
    }
    return this.get(userId, id);
  }

  async find(userId: string, id: string): Promise<ExpenseRow> {
    const e = await this.prisma.expense.findFirst({ where: { id, userId }, include: expenseInclude });
    if (!e) throw new NotFoundException('Expense not found'); // other users' rows are indistinguishable from missing
    return e;
  }

  /** The date due now. `forDueDate`: the bill the user meant, refused if that's no longer the one due. */
  private assertActionable(e: ExpenseRow, forDueDate?: string): string {
    if (e.status === 'cancelled') throw new ConflictException('This expense is cancelled');
    if (e.settledAt) throw new ConflictException('This expense is already paid');
    if (!e.nextDueDate) throw new ConflictException('Set a due date first');
    const due = fromDbDate(e.nextDueDate);
    if (forDueDate && forDueDate !== due) throw new ConflictException('That bill was already paid or skipped, or its date changed');
    return due;
  }

  private async assertOwnedRefs(userId: string, categoryId?: string | null, paymentMethodId?: string | null) {
    if (categoryId && !(await this.prisma.category.findFirst({ where: { id: categoryId, userId } }))) {
      throw new BadRequestException([{ path: 'categoryId', message: 'Unknown category' }]);
    }
    if (paymentMethodId && !(await this.prisma.paymentMethod.findFirst({ where: { id: paymentMethodId, userId } }))) {
      throw new BadRequestException([{ path: 'paymentMethodId', message: 'Unknown payment method' }]);
    }
  }

  private async dto(userId: string, row: ExpenseRow) {
    return toExpenseDto(row, await userToday(this.prisma, userId));
  }
}

