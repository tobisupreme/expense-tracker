import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import type { User } from 'shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { CalendarFeed } from '../components/CalendarFeed';
import { DataExport } from '../components/DataExport';
import { TaxonomyManager } from '../components/TaxonomyManager';
import { Alert, Button, Card, Field, SelectField } from '../components/ui';
import { useSubmit } from '../useSubmit';

const TIMEZONES = Intl.supportedValuesOf('timeZone');

export function Settings() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <Profile />
      <div className="grid gap-6 md:grid-cols-2">
        <TaxonomyManager kind="categories" title="Categories" singular="category" deleteHint='Its expenses move to "Other".' />
        <TaxonomyManager kind="payment-methods" title="Payment methods" singular="payment method" deleteHint="Expenses using it keep everything except the method." />
      </div>
      <CalendarFeed />
      <DataExport />
      <Password />
      <DeleteAccount />
    </div>
  );
}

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
    <Card title="Profile & reminders">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={fields.name} />
        <Field label="Email" value={user!.email} disabled hint={user!.emailVerified ? 'Verified' : 'Not verified yet'} />
        <SelectField label="Timezone" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} error={fields.timezone} hint="Due dates and the 08:00 digest use this timezone">
          {TIMEZONES.map((tz) => (
            <option key={tz}>{tz}</option>
          ))}
        </SelectField>
        <Field label="Remind me this many days ahead" type="number" min={0} max={30} value={form.leadDays} onChange={(e) => setForm({ ...form, leadDays: e.target.value })} error={fields.leadDays} />
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={form.digestEnabled} onChange={(e) => setForm({ ...form, digestEnabled: e.target.checked })} className="size-4 accent-brand-700" />
          Send me a daily email digest of upcoming and past-due expenses
        </label>
        <div className="flex items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save'}</Button>
          {import.meta.env.DEV && <DevDigestButton />}
          {saved && <span role="status" className="text-sm text-emerald-700">Saved</span>}
          {error && !Object.keys(fields).length && <span className="text-sm text-red-700">{error.message}</span>}
        </div>
      </form>
    </Card>
  );
}

function Password() {
  const { user, setUser } = useAuth();
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [saved, setSaved] = useState(false);
  const { pending, error, run, fields } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    run(async () => {
      await api('/me/password', { body: { currentPassword: currentPassword || undefined, newPassword } });
      setCurrent('');
      setNew('');
      setSaved(true);
      if (!user!.hasPassword) setUser({ ...user!, hasPassword: true });
    });
  };

  return (
    <Card title={user!.hasPassword ? 'Change password' : 'Set a password'}>
      {!user!.hasPassword && <p className="mb-4 text-sm text-stone-600">You sign in with Google. Set a password to also sign in with email.</p>}
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {/* lets password managers attach the new password to the right account */}
        <input type="email" autoComplete="username" value={user!.email} readOnly hidden />
        {user!.hasPassword && (
          <Field label="Current password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrent(e.target.value)} error={fields.currentPassword} />
        )}
        <Field label="New password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNew(e.target.value)} error={fields.newPassword} hint="At least 10 characters" />
        <div className="flex items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Update password'}</Button>
          {saved && <span role="status" className="text-sm text-emerald-700">Password updated</span>}
          {error && !Object.keys(fields).length && <span className="text-sm text-red-700">{error.message}</span>}
        </div>
      </form>
    </Card>
  );
}

function DeleteAccount() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState('');
  const { pending, error, run } = useSubmit();

  return (
    <Card title="Delete account">
      <p className="mb-4 text-sm text-stone-600">This permanently deletes your account, expenses and payment history. It can't be undone.</p>
      {error && <Alert>{error.message}</Alert>}
      <div className="flex flex-wrap items-end gap-3">
        <Field label='Type "DELETE" to confirm' value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <Button
          variant="danger"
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
    </Card>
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
      {msg && <span role="status" className="text-sm text-stone-600">{msg}</span>}
    </>
  );
}
