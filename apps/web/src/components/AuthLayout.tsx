import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ColorSchemeSwitcher } from './ColorSchemeSwitcher';

const HEADLINE = 'Know what’s due before it’s overdue.';

/** Signed-out pages: the form beside a blue panel that shows what the product does. */
export function AuthLayout({ title, sub, children, footer }: { title: string; sub?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Small screens: a short blue band with the wordmark and the promise. */}
      <header className="bg-blue px-5 pt-5 pb-7 text-on-blue sm:px-8 sm:pb-10 lg:hidden">
        <Link to="/" className="display text-xl tracking-[-0.02em]">Expense Tracker</Link>
        <p className="display mt-6 max-w-md text-[28px] tracking-[-0.03em] sm:text-[40px]">{HEADLINE}</p>
      </header>

      <main className="flex flex-1 flex-col px-5 py-8 sm:px-8 lg:px-16 lg:py-10">
        <Link to="/" className="display hidden text-[22px] tracking-[-0.02em] lg:block">Expense Tracker</Link>
        <div className="mx-auto my-auto w-full max-w-[440px] lg:py-12">
          <h1 className="display text-[34px] tracking-[-0.03em] sm:text-[40px]">{title}</h1>
          {sub && <p className="mt-2 text-base text-text">{sub}</p>}
          <div className="mt-7">{children}</div>
          {footer && <div className="mt-6 text-[15px] text-text">{footer}</div>}
        </div>
        <div className="mx-auto mt-10 w-full max-w-[300px] [&_fieldset]:px-0">
          <ColorSchemeSwitcher />
        </div>
      </main>

      <aside className="hidden p-4 lg:block lg:w-[46%] lg:max-w-[720px]" aria-hidden="true">
        <div className="flex h-full flex-col justify-between rounded-[28px] bg-blue p-12 text-on-blue">
          <div>
            <p className="display max-w-[520px] text-[64px] tracking-[-0.035em]">{HEADLINE}</p>
            <p className="mt-5 max-w-[440px] text-lg text-on-blue-muted">
              Rent, subscriptions and one-off bills in one place, with an email reminder before each one is due.
            </p>
          </div>
          <BillPreview />
        </div>
      </aside>
    </div>
  );
}

/** A static example of the dashboard: what's overdue, then the week ahead. */
function BillPreview() {
  const rows = [
    ['Today', 'Window cleaner', '₦10,000'],
    ['Wed 25', 'Gym membership', '₦25,000'],
    ['Sat 28', 'Phone plan', '₦7,500'],
    ['Tue 1 Dec', 'Rent', '₦450,000'],
  ];
  return (
    <div className="mt-12">
      <div className="flex items-center justify-between rounded-2xl bg-on-blue-panel px-5 py-4">
        <div>
          <p className="font-semibold text-ink">Overdue</p>
          <p className="text-sm text-muted">Water, Service charge, Electricity</p>
        </div>
        <p className="display text-2xl text-danger-text">₦113,500</p>
      </div>
      <ul className="mt-3">
        {rows.map(([when, name, amount], i) => (
          <li key={name} className="flex items-center gap-4 border-t border-on-blue-line py-3.5 first:border-t-0">
            <span className={`w-24 text-sm font-semibold ${i === 0 ? '' : 'text-on-blue-muted'}`}>
              {i === 0 ? <span className="rounded-full bg-sun px-2.5 py-1 text-on-sun">{when}</span> : when}
            </span>
            <span className="flex-1 font-medium">{name}</span>
            <span className="font-semibold">{amount}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
