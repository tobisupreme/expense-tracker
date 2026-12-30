import { Link, useNavigate, useParams } from 'react-router';
import { nextDue, type Expense } from 'shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { editExpense } from '../outbox';
import { canPay, dayDate, daysBetween, PayActions, plural, scheduleLabel, StatusPill, sumByCurrency, useToday } from '../components/expense-bits';
import { Icon } from '../components/Icon';
import { PaymentRows } from '../components/PaymentRows';
import { Button, buttonClass } from '../components/ui';
import { longDate, money } from '../format';
import { useExpense, useInvalidateMoney, usePayments } from '../queries';

export function ExpenseDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const invalidate = useInvalidateMoney();
  const today = useToday();
  const expense = useExpense(id);
  const payments = usePayments({ expenseId: id });

  // Not in the saved list yet (e.g. added on another device): wait for the refetch before saying so.
  if (expense.isPending || (!expense.data && expense.isFetching)) return <p className="text-muted">Loading…</p>;
  if (!expense.data)
    return (
      <p className="text-text">
        Expense not found. <Link to="/expenses" className="font-semibold text-blue-text underline">Back to expenses</Link>
      </p>
    );
  const e = expense.data;

  const setStatus = (status: 'active' | 'cancelled') => editExpense(user!.id, e, { status });
  const remove = async () => {
    if (!window.confirm(`Delete ${e.name} and its payment history permanently? Cancelling keeps the history.`)) return;
    await api(`/expenses/${e.id}`, { method: 'DELETE' });
    await invalidate();
    navigate('/expenses');
  };

  const facts: [string, string | null, 'money' | 'text'][] = [
    ['Amount', money(e.amountMinor, e.currency), 'money'],
    ['Schedule', scheduleLabel(e), 'text'],
    ['Last due date', e.schedule?.endsOn ? longDate(e.schedule.endsOn) : null, 'text'],
    ['Monthly equivalent', e.monthlyEquivalentMinor !== null ? money(e.monthlyEquivalentMinor, e.currency) : null, 'money'],
    ['Annual cost', e.annualEquivalentMinor !== null ? money(e.annualEquivalentMinor, e.currency) : null, 'money'],
    ['Category', e.category?.name ?? 'Uncategorised', 'text'],
    ['Provider', e.provider, 'text'],
    ['Payment method', e.paymentMethod?.name ?? null, 'text'],
    ['Auto-renews', autoRenewText(e), 'text'],
  ];
  const history = payments.data ?? [];

  return (
    <>
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
        <div className="min-w-0">
          <Link to="/expenses" className="inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-ink">
            <Icon name="chevron-left" size={16} />
            Expenses
          </Link>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="display text-[34px] leading-tight tracking-[-0.03em] sm:text-[40px] lg:text-[48px]">{e.name}</h1>
            <StatusPill e={e} today={today} />
          </div>
          <StatusLine e={e} today={today} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/expenses/${e.id}/edit`} className={buttonClass('secondary', '', 'sm')}>Edit</Link>
          {e.status === 'cancelled' ? (
            <Button variant="secondary" size="sm" onClick={() => setStatus('active')}>Reactivate</Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => setStatus('cancelled')}>Cancel expense</Button>
          )}
          <Button variant="danger" size="sm" onClick={remove}>Delete</Button>
        </div>
      </header>

      {canPay(e) && (
        <section
          aria-label="Pay this bill"
          className="-mx-2 flex flex-col gap-5 rounded-[24px] bg-blue p-5 text-on-blue sm:mx-0 md:flex-row md:items-end md:justify-between md:rounded-[28px] md:px-8 md:py-7"
        >
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-on-blue-muted">Due {dayDate(e.nextDueDate!, today)}</p>
            <p className="display mt-1 text-[44px] leading-none tracking-[-0.02em] lg:text-[56px]">{money(e.amountMinor, e.currency)}</p>
            <p className="mt-2.5 text-sm text-on-blue-muted md:text-[15px]">
              {payHint(e, today)}
            </p>
          </div>
          <div className="md:shrink-0">
            <PayActions e={e} tone="blue" />
          </div>
        </section>
      )}

      <section aria-label="Details">
        <dl className="grid md:grid-cols-4 md:gap-x-8">
          {facts
            .filter(([, v]) => v)
            .map(([k, v, kind]) => (
              <div key={k} className="flex items-baseline justify-between gap-4 border-t border-line py-3.5 md:block md:pt-[18px] md:pb-[22px]">
                <dt className="text-sm text-muted">{k}</dt>
                <dd className={`text-right text-ink md:mt-1.5 md:text-left ${kind === 'money' ? 'display text-[19px] md:text-[22px] lg:text-[26px]' : 'text-[15px] font-semibold md:text-[19px]'}`}>
                  {v}
                </dd>
              </div>
            ))}
          {e.notes && (
            <div className="border-t border-line py-3.5 md:col-span-4 md:pt-[18px] md:pb-[22px]">
              <dt className="text-sm text-muted">Notes</dt>
              <dd className="mt-1.5 text-[15px] whitespace-pre-line text-text">{e.notes}</dd>
            </div>
          )}
        </dl>
      </section>

      <section aria-labelledby="history">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pb-4">
          <h2 id="history" className="display text-2xl md:text-[30px]">Payment history</h2>
          {history.length > 0 && (
            <p className="text-sm text-muted md:text-[15px]">
              {plural(history.length, 'payment')}, {sumByCurrency(history)} in total
            </p>
          )}
        </div>
        {payments.isPending ? <p className="text-muted">Loading…</p> : <PaymentRows payments={history} />}
      </section>
    </>
  );
}

/** Only recurring expenses renew. */
const autoRenewText = (e: Expense) => {
  if (e.kind !== 'recurring') return null;
  return e.autoRenew ? 'Yes' : 'No';
};

function payHint(e: Expense, today: string) {
  if (!e.schedule) return 'Paying it settles this one-off expense.';
  const next = nextDue(e.nextDueDate!, e.schedule);
  return next ? `Paying it moves the next due date to ${dayDate(next, today)}.` : 'This is its last payment. Paying it finishes it.';
}

/** "Overdue since Fri 20 Nov, 2 days ago." and friends. */
function StatusLine({ e, today }: Readonly<{ e: Expense; today: string }>) {
  const cls = 'mt-2 text-[15px] font-semibold sm:text-[17px]';
  if (e.status === 'cancelled') return <p className={`${cls} text-muted`}>Cancelled. Its payment history is kept.</p>;
  if (e.settledAt && e.schedule) return <p className={`${cls} text-mint-text`}>Finished. Its last payment was due {longDate(e.nextDueDate!)}.</p>;
  if (e.settledAt) return <p className={`${cls} text-mint-text`}>Paid on {longDate(e.settledAt.slice(0, 10))}. Nothing more to pay.</p>;
  if (!e.nextDueDate) return <p className={`${cls} text-text`}>Needs a date. No reminders until it has one.</p>;
  const n = daysBetween(today, e.nextDueDate);
  const paused = e.status === 'paused' ? 'Paused. ' : '';
  if (n < 0) {
    const missed = e.missedPeriods > 1 ? ` ${e.missedPeriods} periods missed.` : '';
    return (
      <p className={`${cls} ${paused ? 'text-text' : 'text-danger-text'}`}>
        {paused}Overdue since {dayDate(e.nextDueDate, today)}, {plural(-n, 'day')} ago.{missed}
      </p>
    );
  }
  if (n === 0) return <p className={`${cls} text-ink`}>{paused}Due today.</p>;
  return (
    <p className={`${cls} text-text`}>
      {paused}Next due {dayDate(e.nextDueDate, today)}, in {plural(n, 'day')}.
    </p>
  );
}
