import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  buildDashboard,
  ExpenseListQuery,
  filterExpenses,
  missedPeriodsOf,
  PaymentListQuery,
  projectEvents,
  todayIn,
  type CalendarEvent,
  type Dashboard,
  type DashboardRange,
  type Expense,
  type NamedItem,
  type PayRequest,
  type PayResponse,
  type Payment,
} from 'shared';
import { api } from './api';
import { useAuth } from './auth';
import { byName, pendingRows, useOutbox } from './outbox';

export type Taxonomy = 'categories' | 'payment-methods';

/** The API's list plus any added on this device that haven't synced yet, by name. */
export function useTaxonomy(kind: Taxonomy) {
  const query = useQuery({ queryKey: [kind], queryFn: () => api<NamedItem[]>(`/${kind}`), staleTime: 60_000 });
  const pending = useOutbox(useAuth().user?.id).flatMap((entry) => (entry.kind === kind ? [{ id: entry.id, name: entry.body.name }] : []));
  if (!pending.length) return query;
  return { ...query, data: byName(withPending(query.data ?? [], pending, byId)) };
}

/*
 * Every expense and every payment is fetched whole and kept on the device; each screen is worked out
 * from those two lists with the API's own shared functions. A filter, a range or a page change never
 * waits on the network, and a background refetch never blanks what's on screen.
 * ponytail: whole lists; fetch payments for a recent window if a user's history gets large.
 */
const allExpenses = {
  queryKey: ['expenses'],
  queryFn: () => api<Expense[]>('/expenses'),
  staleTime: 30_000,
};
const allPayments = {
  queryKey: ['payments'],
  queryFn: () => api<Payment[]>('/payments'),
  staleTime: 30_000,
};

// Not expense-bits' useToday: that module imports this one.
const useToday = () => todayIn(useAuth().user!.timezone);

/** What's queued on this device (outbox.ts), as the rows it will become once the API confirms it. */
function usePending() {
  const queued = useOutbox(useAuth().user?.id);
  const categories = useTaxonomy('categories').data;
  const paymentMethods = useTaxonomy('payment-methods').data;
  return pendingRows(queued, categories, paymentMethods);
}

/** The API's rows plus the pending ones it doesn't have yet (`key` matches a pending row to its confirmed one). */
const withPending = <Row,>(rows: Row[], pending: Row[], key: (row: Row) => string) => {
  const confirmed = new Set(rows.map(key));
  return [...rows, ...pending.filter((row) => !confirmed.has(key(row)))];
};
const byId = (row: { id: string }) => row.id;
// A pending payment's id is made up; the expense it pays is what the API's copy shares with it.
const byExpense = (payment: Payment) => payment.expenseId;

/** The cached list may be days old: missed periods are counted again for today. */
const asOf = (expenses: Expense[], today: string) =>
  expenses.map((expense) => ({ ...expense, missedPeriods: missedPeriodsOf(expense, today) }));

/** Query-string filters as the Expenses page keeps them; anything invalid falls back to the defaults. */
export const useExpenses = (params: Record<string, string | undefined> = {}) => {
  const today = useToday();
  const pending = usePending();
  const parsed = ExpenseListQuery.safeParse(params);
  const query = parsed.success ? parsed.data : ExpenseListQuery.parse({});
  return useQuery({
    ...allExpenses,
    select: (expenses) => filterExpenses(asOf(withPending(expenses, pending.expenses, byId), today), query),
  });
};

export const useExpense = (id: string | undefined) => {
  const today = useToday();
  const pending = usePending();
  return useQuery({
    ...allExpenses,
    select: (expenses) =>
      asOf(withPending(expenses, pending.expenses, byId).filter((expense) => expense.id === id), today)[0],
  });
};

const newestFirst = (left: Payment, right: Payment) =>
  right.paidOn.localeCompare(left.paidOn) || right.createdAt.localeCompare(left.createdAt);

export const usePayments = (params: Record<string, string | undefined> = {}, enabled = true) => {
  const parsed = PaymentListQuery.safeParse(params);
  // A malformed id or date (e.g. a hand-edited URL) matches nothing rather than crashing the page.
  const { expenseId, from, to } = parsed.success ? parsed.data : { expenseId: 'none', from: undefined, to: undefined };
  const pending = usePending();
  return useQuery({
    ...allPayments,
    enabled,
    select: (payments) =>
      withPending(payments, pending.payments, byExpense)
        .filter(
          (payment) =>
            (!expenseId || payment.expenseId === expenseId) &&
            (!from || payment.paidOn >= from) &&
            (!to || payment.paidOn <= to),
        )
        .sort(newestFirst),
  });
};

/** Both lists, for views that need expenses and payments together. */
function useMoney() {
  const expenses = useQuery(allExpenses);
  const payments = useQuery(allPayments);
  const pending = usePending();
  return {
    expenses: expenses.data && withPending(expenses.data, pending.expenses, byId),
    payments: payments.data && withPending(payments.data, pending.payments, byExpense),
    isPending: expenses.isPending || payments.isPending,
  };
}

/** No range: the user's Settings default. */
export function useDashboard(range: DashboardRange | undefined, weekStart: number) {
  const { user } = useAuth();
  const today = useToday();
  const { expenses, payments, isPending } = useMoney();
  let data: Dashboard | undefined;
  if (expenses && payments) {
    const kindOf = new Map(expenses.map((expense) => [expense.id, expense.kind]));
    data = buildDashboard({
      expenses: asOf(expenses, today),
      payments: payments.map((payment) => ({ ...payment, kind: kindOf.get(payment.expenseId) ?? 'recurring' })),
      today,
      range: range ?? user!.dashboardRange,
      weekStart,
      leadDays: user!.leadDays,
    });
  }
  return { data, isPending };
}

/** Due dates and payments between two dates (inclusive), as the calendar shows them. */
export function useCalendarEvents(window: { from: string; to: string } | null) {
  const today = useToday();
  const { expenses, payments, isPending } = useMoney();
  const data: CalendarEvent[] | undefined =
    expenses && payments && window ? projectEvents(asOf(expenses, today), payments, today, window.from, window.to) : undefined;
  return { data, isPending };
}

/** Anything that changes an expense or payment refreshes every view of them. */
export function useInvalidateMoney() {
  const qc = useQueryClient();
  return () => Promise.all(['expenses', 'payments', 'analytics'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
}

export function usePay() {
  const invalidate = useInvalidateMoney();
  return useMutation({
    mutationFn: ({ id, body = {} }: { id: string; body?: PayRequest }) =>
      api<PayResponse>(`/expenses/${id}/pay`, { body }),
    onSuccess: invalidate,
  });
}

export function useSkip() {
  const invalidate = useInvalidateMoney();
  return useMutation({
    mutationFn: (id: string) => api<Expense>(`/expenses/${id}/skip`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

/** Undo a Mark paid: deletes the payment and (if nothing moved since) restores the due date. */
export function useUndoPayment() {
  const invalidate = useInvalidateMoney();
  return useMutation({
    mutationFn: (paymentId: string) => api(`/payments/${paymentId}?undo=true`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}
