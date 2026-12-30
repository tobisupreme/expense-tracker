import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { DashboardRange, User } from 'shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { CalendarFeed } from '../components/CalendarFeed';
import { DataExport } from '../components/DataExport';
import { Icon } from '../components/Icon';
import { TaxonomyManager } from '../components/TaxonomyManager';
import { Alert, Button, Field, PageHeader, Segmented, SelectField } from '../components/ui';
import { useSubmit } from '../useSubmit';

const TIMEZONES = Intl.supportedValuesOf('timeZone');

/** Lucide paths for the section index that Icon.tsx doesn't have (yet). */
const localIcons = {
  'user-round': '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
  tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
  'key-round': '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
};
function LocalIcon({ name }: Readonly<{ name: keyof typeof localIcons }>) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0" dangerouslySetInnerHTML={{ __html: localIcons[name] }} />
  );
}

const SECTIONS = [
  { id: 'profile', label: 'Profile & reminders', icon: <LocalIcon name="user-round" /> },
  { id: 'dashboard', label: 'Dashboard', icon: <Icon name="house" size={18} /> },
  { id: 'categories', label: 'Categories', icon: <LocalIcon name="tag" /> },
  { id: 'payment-methods', label: 'Payment methods', icon: <Icon name="credit-card" size={18} /> },
  { id: 'calendar-feed', label: 'Calendar feed', icon: <Icon name="calendar" size={18} /> },
  { id: 'export', label: 'Export your data', icon: <Icon name="download" size={18} /> },
  { id: 'password', label: 'Password', icon: <LocalIcon name="key-round" /> },
  { id: 'delete-account', label: 'Delete account', icon: <Icon name="trash" size={18} />, danger: true },
];

export function Settings() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader title="Settings" sub="Your profile, reminders, lists and account." />
      <div className="lg:grid lg:grid-cols-[220px_minmax(0,800px)] lg:gap-12 xl:grid-cols-[260px_minmax(0,800px)] xl:gap-20">
        <SectionIndex />
        <div>
          <Section id="profile" title="Profile & reminders" sub="How we address you and when we remind you.">
            <Profile />
          </Section>
          <Section id="dashboard" title="Dashboard" sub="What the dashboard shows when it opens. The toggle there changes it for one visit.">
            <DashboardDefault />
          </Section>
          <Section id="categories" title="Categories" sub="Group expenses so totals and filters make sense.">
            <TaxonomyManager kind="categories" singular="category" deleteHint='Its expenses move to "Other".' note="Deleting a category moves its expenses to Other." />
          </Section>
          <Section id="payment-methods" title="Payment methods" sub="How each bill gets paid.">
            <TaxonomyManager kind="payment-methods" singular="payment method" deleteHint="Expenses using it keep everything except the method." note="Deleting a payment method keeps its expenses, just without the method." />
          </Section>
          <Section id="calendar-feed" title="Calendar feed" sub="Subscribe from Google Calendar, Apple Calendar or Outlook to see due dates and payments next to your other plans.">
            <CalendarFeed />
          </Section>
          <Section id="export" title="Export your data" sub="CSV files you can open in any spreadsheet. The expenses file uses the import format, so you can re-import it.">
            <DataExport />
          </Section>
          <Section
            id="password"
            title="Password"
            sub={user!.hasPassword ? 'Change the password you sign in with.' : 'You sign in with Google. Set a password to also sign in with email.'}
          >
            <Password />
          </Section>
          <Section id="delete-account" title="Delete account" sub="This permanently deletes your account, expenses and payment history. It can't be undone." danger>
            <DeleteAccount />
          </Section>
        </div>
      </div>
    </>
  );
}

/** Desktop only: anchor links to each section, highlighting the one in view. */
function SectionIndex() {
  const [active, setActive] = useState(SECTIONS[0].id);
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setActive(e.target.id)),
      { rootMargin: '-20% 0px -70% 0px' },
    );
    SECTIONS.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, []);

  return (
    <nav aria-label="Settings sections" className="hidden lg:block">
      <ul className="sticky top-24 space-y-0.5 pt-6">
        {SECTIONS.map((s) => {
          const on = active === s.id;
          return (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                onClick={() => setActive(s.id)}
                aria-current={on ? 'location' : undefined}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] transition ${
                  navItemClass(on, s.danger)
                }`}
              >
                <span className={on || s.danger ? '' : 'text-muted'}>{s.icon}</span>
                {s.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Section({ id, title, sub, danger, children }: Readonly<{ id: string; title: string; sub: ReactNode; danger?: boolean; children: ReactNode }>) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 space-y-6 border-t border-line pt-8 pb-11 first:border-t-0 first:pt-2 lg:first:pt-8">
      <div>
        <h2 id={`${id}-title`} className={`display text-2xl sm:text-[26px] ${danger ? 'text-danger-text' : ''}`}>{title}</h2>
        <p className="mt-1.5 text-[15px] text-muted sm:text-base">{sub}</p>
      </div>
      {children}
    </section>
  );
}

const statusOk = 'text-sm font-medium text-mint-text';
const statusErr = 'text-sm text-danger-text';

function Profile() {
  const { user, setUser } = useAuth();
  const [form, setForm] = useState({
    name: user!.name,
    timezone: user!.timezone,
    leadDays: String(user!.leadDays),
    digestEnabled: user!.digestEnabled,
  });
  const [saved, setSaved] = useState(false);
  const { pending, error, run, fields } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    run(async () => {
      setUser(await api<User>('/me', { method: 'PATCH', body: { ...form, leadDays: Number(form.leadDays) } }));
      setSaved(true);
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-5 sm:grid-cols-2">
      <Field label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={fields.name} />
      <Field
        label="Email"
        value={user!.email}
        disabled
        style={{ background: 'var(--color-canvas)', color: 'var(--color-muted)' }}
        hint={user!.emailVerified ? <span className="text-mint-text">Verified</span> : 'Not verified yet'}
      />
      <SelectField label="Timezone" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} error={fields.timezone} hint="Due dates and the 08:00 digest use this timezone.">
        {TIMEZONES.map((tz) => (
          <option key={tz}>{tz}</option>
        ))}
      </SelectField>
      <Field label="Remind me this many days ahead" type="number" min={0} max={30} value={form.leadDays} onChange={(e) => setForm({ ...form, leadDays: e.target.value })} error={fields.leadDays} hint="Between 0 and 30 days." />
      <label className="flex cursor-pointer items-center gap-5 rounded-2xl bg-canvas px-4.5 py-4 sm:col-span-2">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-ink">Daily email digest</span>
          <span className="mt-0.5 block text-sm text-muted">Upcoming and past-due expenses, every morning at 08:00.</span>
        </span>
        <Switch checked={form.digestEnabled} onChange={(v) => setForm({ ...form, digestEnabled: v })} />
      </label>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save changes'}</Button>
        {import.meta.env.DEV && <DevDigestButton />}
        {saved && <output className={statusOk}>Saved</output>}
        {error && !Object.keys(fields).length && <span className={statusErr}>{error.message}</span>}
      </div>
    </form>
  );
}

/** Saves as soon as it changes: a single choice needs no Save button. */
function DashboardDefault() {
  const { user, setUser } = useAuth();
  const [saved, setSaved] = useState(false);
  const { error, run } = useSubmit();
  const choose = (dashboardRange: DashboardRange) => {
    setSaved(false);
    void run(async () => { // run() catches and shows errors itself
      setUser(await api<User>('/me', { method: 'PATCH', body: { dashboardRange } }));
      setSaved(true);
    });
  };
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div>
        <p className="text-sm font-semibold text-ink">Dashboard opens on</p>
        <Segmented
          label="Dashboard opens on"
          className="mt-2"
          value={user!.dashboardRange}
          onChange={choose}
          options={[
            { value: 'week', label: 'This week' },
            { value: 'two_weeks', label: 'Two weeks' },
            { value: 'month', label: 'This month' },
          ]}
        />
      </div>
      {saved && <output className={`${statusOk} self-end pb-2`}>Saved</output>}
      {error && <span className={`${statusErr} self-end pb-2`}>{error.message}</span>}
    </div>
  );
}

/** A checkbox drawn as a switch (role="switch", so it's announced as on/off). The label around it names it. */
function Switch({ checked, onChange }: Readonly<{ checked: boolean; onChange: (v: boolean) => void }>) {
  return (
    <span className="relative inline-flex h-6 w-10 shrink-0">
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="absolute inset-0 rounded-full bg-line transition peer-checked:bg-blue peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue" />
      <span className="absolute top-0.5 left-0.5 size-5 rounded-full bg-on-blue shadow-sm transition peer-checked:translate-x-4" />
    </span>
  );
}

function Password() {
  const { user, setUser } = useAuth();
  const passwordAction = user!.hasPassword ? 'Update password' : 'Set password';
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saved, setSaved] = useState(false);
  const { pending, error, run, fields } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    run(async () => {
      await api('/me/password', { body: { currentPassword: currentPassword || undefined, newPassword } });
      setCurrentPassword('');
      setNewPassword('');
      setSaved(true);
      if (!user!.hasPassword) setUser({ ...user!, hasPassword: true });
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-5 sm:grid-cols-2">
      {/* lets password managers attach the new password to the right account */}
      <input type="email" autoComplete="username" value={user!.email} readOnly hidden />
      {user!.hasPassword && (
        <Field label="Current password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} error={fields.currentPassword} />
      )}
      <Field label="New password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} error={fields.newPassword} hint="At least 10 characters" />
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <Button type="submit" variant="dark" disabled={pending}>{pending ? 'Saving…' : passwordAction}</Button>
        {saved && <output className={statusOk}>Password updated</output>}
        {error && !Object.keys(fields).length && <span className={statusErr}>{error.message}</span>}
      </div>
    </form>
  );
}

function DeleteAccount() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState('');
  const { pending, error, run } = useSubmit();

  return (
    <div className="space-y-4">
      {error && <Alert>{error.message}</Alert>}
      <div className="flex flex-col gap-3 rounded-[20px] border border-line p-5 sm:flex-row sm:items-end">
        <div className="sm:flex-1">
          <Field label='Type "DELETE" to confirm' value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <Button
          variant="danger"
          className="h-11"
          disabled={confirm !== 'DELETE' || pending}
          onClick={() =>
            run(async () => {
              await api('/me', { method: 'DELETE', body: { confirm } });
              await signOut();
              navigate('/login');
            })
          }
        >
          Delete my account
        </Button>
      </div>
    </div>
  );
}

/** Dev builds only: trigger today's digest email (lands in Mailpit). */
function DevDigestButton() {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <Button type="button" variant="secondary" onClick={async () => setMsg((await api<{ note: string }>('/dev/digest', { method: 'POST' })).note)}>
        Send me today’s digest now
      </Button>
      {msg && <output className="text-sm text-muted">{msg}</output>}
    </>
  );
}

function navItemClass(current: boolean, danger?: boolean) {
  if (current) return 'bg-blue-soft font-semibold text-blue-text';
  return danger ? 'font-medium text-danger-text hover:bg-canvas' : 'font-medium text-text hover:bg-canvas hover:text-ink';
}
