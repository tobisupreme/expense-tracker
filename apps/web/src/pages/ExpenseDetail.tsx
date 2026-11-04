import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../api';
import { DueText, PayActions, scheduleLabel, StatusBadge } from '../components/expense-bits';
import { PaymentRows } from '../components/PaymentRows';
import { Button, buttonClass, Card } from '../components/ui';
import { money } from '../format';
import { useExpense, useInvalidateMoney, usePayments } from '../queries';

export function ExpenseDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const invalidate = useInvalidateMoney();
  const expense = useExpense(id);
  const payments = usePayments({ expenseId: id });

  if (expense.isPending) return <p className="text-stone-500">Loading…</p>;
  if (!expense.data) return <p>Expense not found. <Link to="/expenses" className="underline">Back to expenses</Link></p>;
  const e = expense.data;

  const setStatus = async (status: 'active' | 'cancelled') => {
    await api(`/expenses/${e.id}`, { method: 'PATCH', body: { status } });
    await invalidate();
  };
  const remove = async () => {
    if (!window.confirm(`Delete ${e.name} and its payment history permanently? Cancelling keeps the history.`)) return;
    await api(`/expenses/${e.id}`, { method: 'DELETE' });
    await invalidate();
    navigate('/expenses');
  };

  const facts: [string, string | null][] = [
    ['Amount', money(e.amountMinor, e.currency)],
    ['Schedule', scheduleLabel(e)],
    ['Monthly equivalent', e.monthlyEquivalentMinor !== null ? money(e.monthlyEquivalentMinor, e.currency) : null],
    ['Annual cost', e.annualEquivalentMinor !== null ? money(e.annualEquivalentMinor, e.currency) : null],
    ['Category', e.category?.name ?? 'Uncategorised'],
    ['Provider', e.provider],
    ['Payment method', e.paymentMethod?.name ?? null],
    ['Auto-renews', e.kind === 'recurring' ? (e.autoRenew ? 'Yes' : 'No') : null],
    ['Notes', e.notes],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/expenses" className="text-sm text-stone-500 hover:underline">← Expenses</Link>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold">{e.name} <StatusBadge status={e.status} /></h1>
          <p className="mt-1 text-sm"><DueText e={e} /></p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/expenses/${e.id}/edit`} className={buttonClass('secondary')}>Edit</Link>
          {e.status === 'cancelled' ? (
            <Button variant="secondary" onClick={() => setStatus('active')}>Reactivate</Button>
          ) : (
            <Button variant="secondary" onClick={() => setStatus('cancelled')}>Cancel expense</Button>
          )}
          <Button variant="ghost" onClick={remove}>Delete</Button>
        </div>
      </div>

      <PayActions e={e} />

      <Card>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
          {facts.filter(([, v]) => v).map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs uppercase tracking-wide text-stone-500">{k}</dt>
              <dd className="mt-0.5">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title="Payment history">
        {payments.isPending ? <p className="text-stone-500">Loading…</p> : <PaymentRows payments={payments.data ?? []} />}
      </Card>
    </div>
  );
}
