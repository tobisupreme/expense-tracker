import { annualEquivalent, missedPeriods, monthlyEquivalent, type Expense, type Payment } from 'shared';
import { fromDbDate, fromDbDateOrNull } from '../common/dates';
import type { Prisma } from '../generated/prisma/client';

export const expenseInclude = { category: true, paymentMethod: true } satisfies Prisma.ExpenseInclude;
export type ExpenseRow = Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>;

export function scheduleOf(e: Pick<ExpenseRow, 'intervalUnit' | 'intervalCount' | 'anchorDay'>) {
  return e.intervalUnit && e.intervalCount
    ? { unit: e.intervalUnit, count: e.intervalCount, anchorDay: e.anchorDay }
    : null;
}

/** `today` is the user's local date; missed periods are relative to it. */
export function toExpenseDto(e: ExpenseRow, today: string): Expense {
  const schedule = scheduleOf(e);
  const next = fromDbDateOrNull(e.nextDueDate);
  const amount = Number(e.amountMinor);
  let missed = 0;
  if (next && !e.settledAt && next < today) missed = schedule ? missedPeriods(next, today, schedule) : 1;
  return {
    id: e.id,
    kind: e.kind,
    name: e.name,
    category: e.category && { id: e.category.id, name: e.category.name },
    provider: e.provider,
    amountMinor: amount,
    currency: e.currency,
    paymentMethod: e.paymentMethod && { id: e.paymentMethod.id, name: e.paymentMethod.name },
    autoRenew: e.autoRenew,
    status: e.status,
    notes: e.notes,
    schedule,
    nextDueDate: next,
    missedPeriods: missed,
    monthlyEquivalentMinor: schedule ? monthlyEquivalent(amount, schedule.unit, schedule.count) : null,
    annualEquivalentMinor: schedule ? annualEquivalent(amount, schedule.unit, schedule.count) : null,
    settledAt: e.settledAt?.toISOString() ?? null,
    source: e.source,
    createdAt: e.createdAt.toISOString(),
  };
}

export const paymentInclude = {
  expense: { select: { name: true, category: { select: { name: true } } } },
} satisfies Prisma.PaymentInclude;
export type PaymentRow = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

export function toPaymentDto(p: PaymentRow): Payment {
  return {
    id: p.id,
    expenseId: p.expenseId,
    expenseName: p.expense.name,
    categoryName: p.expense.category?.name ?? null,
    paidOn: fromDbDate(p.paidOn),
    amountMinor: Number(p.amountMinor),
    currency: p.currency,
    forDueDate: fromDbDateOrNull(p.forDueDate),
    note: p.note,
    createdAt: p.createdAt.toISOString(),
  };
}
