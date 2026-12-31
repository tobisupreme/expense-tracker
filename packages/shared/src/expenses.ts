import { z } from 'zod';
import { isCurrency } from './money.js';
import { missedPeriods, type Schedule } from './recurrence.js';

export const IsoDate = z.iso.date(); // YYYY-MM-DD
export const Currency = z.string().trim().toUpperCase().refine(isCurrency, 'Unknown currency code');
export const AmountMinor = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const IntervalUnitSchema = z.enum(['day', 'week', 'month', 'year']);
export const ExpenseKind = z.enum(['recurring', 'one_off']);
export const ExpenseStatus = z.enum(['active', 'paused', 'cancelled']);
export type ExpenseStatus = z.infer<typeof ExpenseStatus>;

// endsOn: the last date it can fall due. Sending a schedule replaces it whole, so leaving it out means no end.
const ScheduleInput = z.object({ unit: IntervalUnitSchema, count: z.number().int().min(1).max(1000), endsOn: IsoDate.nullish() });
const endsBeforeStart = (e: { nextDueDate?: string | null; schedule?: { endsOn?: string | null } }) =>
  !!(e.schedule?.endsOn && e.nextDueDate && e.schedule.endsOn < e.nextDueDate);
const ENDS_BEFORE_START = { path: ['schedule'], message: 'It can’t end before its next due date' };
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

const ExpenseFields = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  categoryId: z.uuid().nullish(),
  provider: optionalText(120),
  amountMinor: AmountMinor,
  currency: Currency,
  paymentMethodId: z.uuid().nullish(),
  autoRenew: z.boolean(),
  status: ExpenseStatus,
  notes: optionalText(2000),
  nextDueDate: IsoDate.nullish(),
});

// Defaults apply on create only. (On ExpenseFields they would survive .partial() and silently
// overwrite autoRenew/status on every PATCH.)
const CreateFields = ExpenseFields.extend({
  // Chosen by the client when it adds an expense offline, so a retried create returns the same row.
  id: z.uuid().optional(),
  autoRenew: z.boolean().default(false),
  status: ExpenseStatus.default('active'),
});

export const ExpenseCreate = z.discriminatedUnion('kind', [
  CreateFields.extend({ kind: z.literal('recurring'), schedule: ScheduleInput }).refine((e) => !endsBeforeStart(e), ENDS_BEFORE_START),
  // One-off: either a future bill (nextDueDate) or a logged spend (paidOn), or neither yet ("needs a date").
  CreateFields.extend({ kind: z.literal('one_off'), paidOn: IsoDate.nullish() }).refine(
    (e) => !(e.paidOn && e.nextDueDate),
    { path: ['paidOn'], message: 'Choose either a due date or a paid date' },
  ),
]);
export type ExpenseCreate = z.input<typeof ExpenseCreate>;

// `kind` converts between repeating and one-off; switching to recurring needs a schedule (checked in the service).
// (Only checked when both arrive together; the service checks a new end against the stored date.)
export const ExpenseUpdate = ExpenseFields.partial()
  .extend({ kind: ExpenseKind.optional(), schedule: ScheduleInput.optional() })
  .refine((e) => !endsBeforeStart(e), ENDS_BEFORE_START);
export type ExpenseUpdate = z.input<typeof ExpenseUpdate>;

export const ExpenseListQuery = z.object({
  status: ExpenseStatus.optional(),
  kind: ExpenseKind.optional(),
  categoryId: z.uuid().optional(),
  q: z.string().trim().max(120).optional(),
  sort: z.enum(['nextDueDate', 'amount', 'name']).default('nextDueDate'),
  order: z.enum(['asc', 'desc']).default('asc'),
});

const Named = z.object({ id: z.string(), name: z.string() });

export const Expense = z.object({
  id: z.string(),
  kind: ExpenseKind,
  name: z.string(),
  category: Named.nullable(),
  provider: z.string().nullable(),
  amountMinor: z.number(),
  currency: z.string(),
  paymentMethod: Named.nullable(),
  autoRenew: z.boolean(),
  status: ExpenseStatus,
  notes: z.string().nullable(),
  schedule: z
    .object({ unit: IntervalUnitSchema, count: z.number(), anchorDay: z.number().nullable(), endsOn: z.string().nullable() })
    .nullable(),
  nextDueDate: z.string().nullable(),
  missedPeriods: z.number(),
  monthlyEquivalentMinor: z.number().nullable(),
  annualEquivalentMinor: z.number().nullable(),
  settledAt: z.string().nullable(),
  source: z.enum(['manual', 'import']),
  createdAt: z.string(),
});
export type Expense = z.infer<typeof Expense>;

/**
 * Periods owed beyond the next due date, as of `today` (the user's local date). A one-off past its
 * date counts as one. Worked out on read, so a list cached days ago is still right today.
 */
export function missedPeriodsOf(
  expense: { nextDueDate: string | null; settledAt: string | Date | null; schedule: Schedule | null },
  today: string,
): number {
  if (!expense.nextDueDate || expense.settledAt || expense.nextDueDate >= today) return 0;
  return expense.schedule ? missedPeriods(expense.nextDueDate, today, expense.schedule) : 1;
}

/** GET /expenses's filters and order, applied to a list already on the device. */
export function filterExpenses(expenses: Expense[], query: z.output<typeof ExpenseListQuery>): Expense[] {
  const needle = query.q?.toLowerCase();
  const direction = query.order === 'desc' ? -1 : 1;
  const byName = (left: Expense, right: Expense) => left.name.localeCompare(right.name);
  // Undated expenses go last in either direction, as Postgres's NULLS LAST does on the API.
  const byDueDate = (left: Expense, right: Expense) => {
    if (left.nextDueDate === right.nextDueDate) return byName(left, right);
    if (!left.nextDueDate) return 1;
    if (!right.nextDueDate) return -1;
    return direction * left.nextDueDate.localeCompare(right.nextDueDate);
  };
  const compare = {
    amount: (left: Expense, right: Expense) => direction * (left.amountMinor - right.amountMinor),
    name: (left: Expense, right: Expense) => direction * byName(left, right),
    nextDueDate: byDueDate,
  }[query.sort];
  return expenses
    .filter(
      (expense) =>
        (!query.status || expense.status === query.status) &&
        (!query.kind || expense.kind === query.kind) &&
        (!query.categoryId || expense.category?.id === query.categoryId) &&
        (!needle || expense.name.toLowerCase().includes(needle) || !!expense.provider?.toLowerCase().includes(needle)),
    )
    .sort(compare);
}

// Sent by a client that queues these offline, so a resend is safe. `forDueDate`: the bill the user
// saw; refused (409) once the expense has moved past it, so a stale screen never pays the next one.
export const PayRequest = z.object({
  // The payment's id: a resend returns the payment the first attempt made instead of paying again.
  id: z.uuid().optional(),
  paidOn: IsoDate.optional(),
  amountMinor: AmountMinor.optional(),
  note: optionalText(500),
  forDueDate: IsoDate.optional(),
});
export type PayRequest = z.input<typeof PayRequest>;

// `forDueDate`: the bill to skip. Once the expense is past it (this skip went through, or it was paid
// on another device) a resend is done, not skipped again.
export const SkipRequest = z.object({ forDueDate: IsoDate.optional() });
export type SkipRequest = z.input<typeof SkipRequest>;

export const Payment = z.object({
  id: z.string(),
  expenseId: z.string(),
  expenseName: z.string(),
  categoryName: z.string().nullable(),
  paidOn: z.string(),
  amountMinor: z.number(),
  currency: z.string(),
  forDueDate: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
});
export type Payment = z.infer<typeof Payment>;

export const PaymentUpdate = z.object({
  paidOn: IsoDate.optional(),
  amountMinor: AmountMinor.optional(),
  note: optionalText(500),
});
export type PaymentUpdate = z.input<typeof PaymentUpdate>;

export const PaymentListQuery = z.object({
  expenseId: z.uuid().optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
});

export const PayResponse = z.object({ expense: Expense, payment: Payment });
export type PayResponse = z.infer<typeof PayResponse>;

// Categories & payment methods share one shape.
export const NamedItem = Named;
export type NamedItem = z.infer<typeof Named>;
export const NamedItemRequest = z.object({ name: z.string().trim().min(1, 'Name is required').max(60) });
/** A create may carry the id the client gave it (offline adds), so a retried create isn't added twice. */
export const NamedItemCreate = NamedItemRequest.extend({ id: z.uuid().optional() });

export const DEFAULT_CATEGORIES = ['Housing', 'Utilities', 'Finance', 'Health', 'Subscriptions', 'Other'];
export const DEFAULT_PAYMENT_METHODS = ['Bank Transfer', 'Debit Card', 'Credit Card', 'Cash', 'Other'];
