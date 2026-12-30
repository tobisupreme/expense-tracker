import { z } from 'zod';
import type { Expense, Payment } from './expenses.js';
import { occurrences } from './recurrence.js';

export const CalendarEvent = z.object({
  id: z.string(), // stable: due:<expenseId>:<date> | pay:<paymentId>
  type: z.enum(['overdue', 'due', 'paid']),
  date: z.string(),
  expenseId: z.string(),
  name: z.string(),
  amountMinor: z.number(),
  currency: z.string(),
  categoryName: z.string().nullable(),
  actionable: z.boolean(), // only the expense's current next_due_date can be paid/skipped
});
export type CalendarEvent = z.infer<typeof CalendarEvent>;

/** The dates an active, unpaid expense falls due in [from, to]. */
function dueDatesIn(expense: Expense, from: string, to: string): string[] {
  const next = expense.nextDueDate;
  if (expense.status !== 'active' || expense.settledAt || !next) return [];
  if (expense.schedule) return occurrences(next, expense.schedule, to, from);
  return next >= from && next <= to ? [next] : [];
}

/** docs/spec/calendar.md#event-projection. Window is inclusive [from, to]. */
export function projectEvents(
  expenses: Expense[],
  payments: Payment[],
  today: string,
  from: string,
  to: string,
): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const e of expenses) {
    for (const date of dueDatesIn(e, from, to)) {
      out.push({
        id: `due:${e.id}:${date}`,
        type: date < today ? 'overdue' : 'due',
        date,
        expenseId: e.id,
        name: e.name,
        amountMinor: e.amountMinor,
        currency: e.currency,
        categoryName: e.category?.name ?? null,
        actionable: date === e.nextDueDate,
      });
    }
  }
  const categoryOf = new Map(expenses.map((e) => [e.id, e.category?.name ?? null]));
  for (const p of payments) {
    if (p.paidOn < from || p.paidOn > to) continue;
    out.push({
      id: `pay:${p.id}`,
      type: 'paid',
      date: p.paidOn,
      expenseId: p.expenseId,
      name: p.expenseName,
      amountMinor: p.amountMinor,
      currency: p.currency,
      categoryName: categoryOf.get(p.expenseId) ?? p.categoryName,
      actionable: false,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}
