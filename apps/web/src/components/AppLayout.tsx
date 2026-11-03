import { NavLink, Outlet } from 'react-router';
import { useAuth } from '../auth';
import { VerifyBanner } from './VerifyBanner';

const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined) ?? '/';

export function AppLayout() {
  const { user, signOut } = useAuth();
  const links = [
    { to: '/', label: 'Dashboard' },
    { to: '/expenses', label: 'Expenses' },
    { to: '/calendar', label: 'Calendar' },
    { to: '/payments', label: 'Payments' },
    { to: '/analytics', label: 'Analytics' },
    { to: '/import', label: 'Import' },
    { to: '/settings', label: 'Settings' },
    ...(user?.isAdmin ? [{ to: '/admin', label: 'Admin' }] : []),
  ];
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-stone-200 bg-white">
        <nav className="mx-auto flex max-w-5xl flex-wrap items-center gap-1 px-4 py-3" aria-label="Main">
          <span className="mr-4 font-semibold text-brand-900">Expense Tracker</span>
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.to === '/'}
              className={({ isActive }) =>
                `rounded-md px-3 py-1.5 text-sm ${isActive ? 'bg-brand-50 font-medium text-brand-900' : 'text-stone-600 hover:bg-stone-100'}`
              }
            >
              {l.label}
            </NavLink>
          ))}
          <button onClick={signOut} className="ml-auto rounded-md px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-100">
            Sign out
          </button>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 py-6">
        <VerifyBanner />
        <Outlet />
      </main>
      <footer className="border-t border-stone-200 py-4 text-center text-xs text-stone-500">
        <a href={SITE_URL} className="hover:underline">Expense Tracker</a> ·{' '}
        <a href={`${SITE_URL}/privacy`} className="hover:underline">Privacy</a> ·{' '}
        <a href={`${SITE_URL}/terms`} className="hover:underline">Terms</a>
      </footer>
    </div>
  );
}
