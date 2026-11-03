import type { ReactNode } from 'react';
import { Link } from 'react-router';

export function AuthLayout({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <Link to="/" className="mb-8 block text-center text-lg font-semibold text-brand-900">
          Expense Tracker
        </Link>
        <div className="rounded-lg border border-stone-200 bg-white p-6 shadow-xs">
          <h1 className="mb-5 text-xl font-semibold">{title}</h1>
          {children}
        </div>
        {footer && <div className="mt-4 text-center text-sm text-stone-600">{footer}</div>}
      </div>
    </main>
  );
}
