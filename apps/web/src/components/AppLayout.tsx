import { useEffect, useRef, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth';
import { useOutboxSync } from '../outbox';
import { ColorSchemeSwitcher } from './ColorSchemeSwitcher';
import { QuickAddSheet, type QuickAddHandle } from './QuickAddSheet';
import { Icon, type IconName } from './Icon';
import { buttonClass } from './ui';
import { OfflineBanner } from './OfflineBanner';
import { UpdateBanner } from './UpdateBanner';
import { VerifyBanner } from './VerifyBanner';

const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined) ?? '/';

const primary = [
  { to: '/', label: 'Dashboard' },
  { to: '/expenses', label: 'Expenses' },
  { to: '/calendar', label: 'Calendar' },
  { to: '/payments', label: 'Payments' },
  { to: '/analytics', label: 'Analytics' },
];

/** Adding or editing an expense is a focused task: no tab bar on small screens. */
const isFocusPage = (path: string) => /^\/expenses\/(new|[^/]+\/edit)$/.test(path);

export function AppLayout() {
  const { user, signOut } = useAuth();
  useOutboxSync(user?.id);
  const { pathname } = useLocation();
  const secondary = [
    { to: '/import', label: 'Import', icon: 'file-spreadsheet' as IconName },
    { to: '/settings', label: 'Settings', icon: 'settings' as IconName },
    ...(user?.isAdmin ? [{ to: '/admin', label: 'Admin', icon: 'shield' as IconName }] : []),
  ];
  const initials = (user?.name ?? '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const focus = isFocusPage(pathname);
  const quickAdd = useRef<QuickAddHandle>(null);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line">
        <nav className="mx-auto flex w-full max-w-[1440px] items-center gap-3 px-5 py-3 sm:px-8 lg:gap-10 lg:px-12 lg:py-4" aria-label="Main">
          <Link to="/" className="display mr-auto text-xl tracking-[-0.02em] whitespace-nowrap lg:mr-0 lg:text-[22px]">
            Expense Tracker
          </Link>
          <div className="mr-auto hidden items-center gap-1 lg:flex">
            {primary.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.to === '/'}
                className={({ isActive }) =>
                  `rounded-full px-3.5 py-2 text-[15px] ${isActive ? 'bg-blue-soft font-semibold text-blue-text' : 'font-medium text-text hover:text-ink'}`
                }
              >
                {l.label}
              </NavLink>
            ))}
          </div>
          <div className="hidden lg:block">
            <Link to="/expenses/new" className={buttonClass('primary')}>
              <Icon name="plus" size={16} />
              Add expense
            </Link>
          </div>
          <Menu
            align="right"
            label="Account"
            trigger={<span className="grid size-9 place-items-center rounded-full bg-canvas text-sm font-semibold">{initials}</span>}
          >
            <div className="border-b border-line px-3 pt-2 pb-3">
              <p className="font-semibold">{user?.name}</p>
              <p className="truncate text-sm text-muted">{user?.email}</p>
            </div>
            {secondary.map((l) => (
              <MenuLink key={l.to} to={l.to} icon={l.icon}>{l.label}</MenuLink>
            ))}
            <div className="my-1 border-y border-line">
              <ColorSchemeSwitcher />
            </div>
            <MenuButton icon="log-out" onClick={signOut}>Sign out</MenuButton>
          </Menu>
        </nav>
      </header>

      <main className={`mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-8 px-5 pt-6 sm:px-8 lg:px-12 lg:pt-10 lg:pb-16 ${focus ? 'pb-10' : 'pb-32'}`}>
        <UpdateBanner />
        <OfflineBanner />
        <VerifyBanner />
        <Outlet />
      </main>

      <footer className="hidden border-t border-line lg:block">
        <div className="mx-auto flex max-w-[1440px] justify-between px-12 py-6 text-sm text-muted">
          <a href={SITE_URL} className="font-semibold hover:text-ink">Expense Tracker</a>
          <div className="flex gap-6">
            <Link to="/import" className="hover:text-ink">Import</Link>
            <Link to="/settings" className="hover:text-ink">Settings</Link>
            <a href={`${SITE_URL}/privacy`} className="hover:text-ink">Privacy</a>
            <a href={`${SITE_URL}/terms`} className="hover:text-ink">Terms</a>
          </div>
        </div>
      </footer>

      {!focus && (
        // Floating pill of tabs, with Add as its own circle on the thumb side (the iOS 26 tab bar pattern).
        <nav aria-label="Tabs" className="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] lg:hidden">
          <div className="pointer-events-auto mx-auto flex max-w-xl items-center gap-2.5">
            <div className="flex h-16 min-w-0 flex-1 items-center rounded-full bg-glass p-1.5 shadow-[inset_0_0_0_1px_var(--color-glass-edge),0_10px_30px_var(--color-float-shadow)] backdrop-blur-xl backdrop-saturate-150">
              <Tab to="/" end icon="house" label="Home" />
              <Tab to="/expenses" icon="list" label="Expenses" />
              <Tab to="/calendar" icon="calendar" label="Calendar" />
              <Menu
                align="up"
                label="More"
                className="relative min-w-0 flex-1"
                trigger={
                  <span className={tabClass(['/payments', '/analytics', ...secondary.map((s) => s.to)].includes(pathname))}>
                    <Icon name="menu" size={22} />
                    More
                  </span>
                }
              >
                <MenuLink to="/payments" icon="credit-card">Payments</MenuLink>
                <MenuLink to="/analytics" icon="chart-column">Analytics</MenuLink>
                {secondary.map((l) => (
                  <MenuLink key={l.to} to={l.to} icon={l.icon}>{l.label}</MenuLink>
                ))}
                <MenuButton icon="log-out" onClick={signOut}>Sign out</MenuButton>
              </Menu>
            </div>
            <button
              type="button"
              onClick={() => quickAdd.current?.open()}
              aria-label="Add expense"
              aria-haspopup="dialog"
              className="grid size-16 shrink-0 place-items-center rounded-full bg-blue text-on-blue shadow-[0_10px_30px_var(--color-float-shadow)]"
            >
              <Icon name="plus" size={26} />
            </button>
          </div>
        </nav>
      )}
      <QuickAddSheet ref={quickAdd} />
    </div>
  );
}

const tabClass = (active: boolean) =>
  `flex h-13 w-full flex-col items-center justify-center gap-0.5 rounded-full text-[11px] transition ${active ? 'bg-blue-soft font-semibold text-blue-text' : 'font-medium text-ink'}`;

function Tab({ to, icon, label, end }: { to: string; icon: IconName; label: string; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `min-w-0 flex-1 ${tabClass(isActive)}`}>
      <Icon name={icon} size={22} />
      {label}
    </NavLink>
  );
}

/** A small popover menu on <details>: closes on outside click, Escape and after choosing an item. */
function Menu({
  trigger,
  label,
  align,
  className = 'relative',
  children,
}: {
  trigger: ReactNode;
  label: string;
  align: 'right' | 'up';
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);
  useEffect(() => {
    const close = (e: Event) => {
      const el = ref.current;
      if (el?.open && (e instanceof KeyboardEvent ? e.key === 'Escape' : !el.contains(e.target as Node))) el.open = false;
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  return (
    <details ref={ref} className={className}>
      <summary aria-label={label} className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        {trigger}
      </summary>
      <div
        className={`absolute z-30 flex w-72 flex-col rounded-2xl border border-line bg-raised p-1.5 ${align === 'right' ? 'top-full right-0 mt-2' : 'right-0 bottom-full mb-4'}`}
      >
        {children}
      </div>
    </details>
  );
}

const menuItem = 'flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-ink hover:bg-canvas';

function MenuLink({ to, icon, children }: { to: string; icon: IconName; children: ReactNode }) {
  return (
    <Link to={to} className={menuItem}>
      <Icon name={icon} size={18} className="text-muted" />
      {children}
    </Link>
  );
}

function MenuButton({ icon, onClick, children }: { icon: IconName; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} className={`${menuItem} text-left`}>
      <Icon name={icon} size={18} className="text-muted" />
      {children}
    </button>
  );
}
