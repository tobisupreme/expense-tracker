import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { AppSettings, DomainOverride, EmailCheckResult } from 'shared';
import { api } from '../api';
import { AdminMetrics } from '../components/AdminMetrics';
import { Alert, Button, Chevron, Field, Pill, SelectField } from '../components/ui';
import { Icon } from '../components/Icon';
import { useSubmit } from '../useSubmit';

export function Admin() {
  const [tab, setTab] = useState<'metrics' | 'settings'>('metrics');
  const [days, setDays] = useState('30');
  return (
    <>
      <header className="space-y-5">
        <div>
          <h1 className="display text-[34px] tracking-[-0.03em] sm:text-[40px] lg:text-[48px]">Admin</h1>
          <p className="mt-2 text-base text-text sm:text-[19px]">
            {tab === 'metrics' ? 'How the platform is doing. Totals only, never individual accounts.' : 'Decide who can sign up. Changes apply to new signups straight away.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div role="tablist" aria-label="Admin sections" className="inline-flex gap-1 rounded-full bg-canvas p-1">
            {(['metrics', 'settings'] as const).map((t) => (
              <button key={t} role="tab" id={`admin-tab-${t}`} aria-selected={tab === t} aria-controls="admin-panel" onClick={() => setTab(t)}
                className={`rounded-full px-4 py-2 text-sm transition ${tab === t ? 'bg-raised font-semibold text-ink shadow-sm' : 'font-medium text-text hover:text-ink'}`}>
                {t === 'metrics' ? 'Metrics' : 'Settings'}
              </button>
            ))}
          </div>
          {tab === 'metrics' && (
            <div className="flex items-center gap-3">
              <label htmlFor="admin-range" className="sr-only">Range</label>
              <div className="relative w-48">
                <select id="admin-range" value={days} onChange={(e) => setDays(e.target.value)}
                  className="block h-11 w-full appearance-none rounded-xl border border-line bg-raised pr-10 pl-3.5 text-[15px] text-ink">
                  <option value="7">Last 7 days</option>
                  <option value="30">Last 30 days</option>
                  <option value="90">Last 90 days</option>
                </select>
                <Chevron className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-muted" />
              </div>
            </div>
          )}
        </div>
      </header>
      <div id="admin-panel" role="tabpanel" aria-labelledby={`admin-tab-${tab}`}>
        {tab === 'metrics' ? (
          <AdminMetrics days={days} />
        ) : (
          <div className="max-w-[800px]">
            <DisposableToggle />
            <DomainOverrides />
            <AddressChecker />
          </div>
        )}
      </div>
    </>
  );
}

/** Settings section: hairline on top, display title, optional description. */
function Section({ title, description, children }: Readonly<{ title: string; description?: ReactNode; children: ReactNode }>) {
  return (
    <section className="space-y-6 border-t border-line pt-8 pb-11 first:border-t-0 first:pt-2">
      <div className="space-y-1.5">
        <h2 className="display text-[24px] sm:text-[26px]">{title}</h2>
        {description && <p className="text-[15px] text-muted sm:text-base">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function DisposableToggle() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api<AppSettings>('/admin/settings') });
  const update = useMutation({
    mutationFn: (body: AppSettings) => api<AppSettings>('/admin/settings', { method: 'PATCH', body }),
    onSuccess: (data) => qc.setQueryData(['admin', 'settings'], data),
  });
  const allowed = settings.data?.allowDisposableEmails ?? false;

  return (
    <Section title="Signups">
      <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl border border-line bg-raised px-5 py-[18px]">
        <span className="min-w-0">
          <span className="block text-base font-semibold text-ink">Allow disposable email addresses</span>
          <span className="mt-1 block text-sm text-text">
            {allowed
              ? 'On: anyone can sign up, including with throwaway inboxes.'
              : 'Off: signups from known disposable domains are rejected. Existing accounts are never affected.'}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          {...({ switch: '' } as Record<string, string>)}
          className="shrink-0"
          checked={allowed}
          disabled={settings.isPending || update.isPending}
          onChange={(e) => update.mutate({ allowDisposableEmails: e.target.checked })}
        />
      </label>
    </Section>
  );
}

function DomainOverrides() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['admin', 'domains'], queryFn: () => api<DomainOverride[]>('/admin/email-domains') });
  const [domain, setDomain] = useState('');
  const [action, setAction] = useState<'block' | 'allow'>('block');
  const { pending, error, run, fields } = useSubmit();
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'domains'] });

  const add = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api('/admin/email-domains', { body: { domain, action } });
      setDomain('');
      await refresh();
    });
  };

  return (
    <Section
      title="Domain overrides"
      description={<>Block domains the bundled list misses, or allow a false positive. Subdomains are covered, so blocking <code className="font-mono text-[0.9em] text-ink">spam.test</code> also blocks <code className="font-mono text-[0.9em] text-ink">x.spam.test</code>.</>}
    >
      <form onSubmit={add} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label="Domain" placeholder="example.org" value={domain} onChange={(e) => setDomain(e.target.value)} error={fields.domain} />
        <div className="flex items-end gap-3">
          <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
            <SelectField label="Action" value={action} onChange={(e) => setAction(e.target.value as 'block' | 'allow')}>
              <option value="block">Block</option>
              <option value="allow">Allow</option>
            </SelectField>
          </div>
          <Button type="submit" className="mb-[3px]" disabled={pending || !domain}>Add</Button>
        </div>
      </form>
      {error && !Object.keys(fields).length && <Alert>{error.message}</Alert>}
      {list.data?.length ? (
        <table className="w-full text-left text-[15px]">
          <thead>
            <tr><th className="pb-2.5 text-[13px] font-semibold text-muted">Domain</th><th className="pb-2.5 text-[13px] font-semibold text-muted">Action</th><th><span className="sr-only">Remove</span></th></tr>
          </thead>
          <tbody>
            {list.data.map((o) => (
              <tr key={o.domain} className="border-t border-line">
                <td className="py-2.5 font-mono text-ink">{o.domain}</td>
                <td><Pill tone={o.action === 'block' ? 'overdue' : 'active'}>{o.action === 'block' ? 'Blocked' : 'Allowed'}</Pill></td>
                <td className="text-right">
                  <Button variant="ghost" size="sm" onClick={() => api(`/admin/email-domains/${encodeURIComponent(o.domain)}`, { method: 'DELETE' }).then(refresh)}>
                    Remove
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="flex items-center gap-3.5 rounded-2xl border border-line p-5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-canvas text-muted"><Icon name="list" size={18} /></span>
          <span>
            <span className="block text-[15px] font-semibold text-ink">No overrides yet</span>
            <span className="block text-sm text-muted">The bundled list of disposable domains applies as-is.</span>
          </span>
        </div>
      )}
    </Section>
  );
}

function AddressChecker() {
  const [email, setEmail] = useState('');
  const [result, setResult] = useState<EmailCheckResult | null>(null);
  const { pending, run } = useSubmit();

  const check = (e: FormEvent) => {
    e.preventDefault();
    run(async () => setResult(await api<EmailCheckResult>(`/admin/email-domains/check?email=${encodeURIComponent(email)}`)));
  };

  return (
    <Section title="Address checker" description="See whether an address would be treated as disposable, and why.">
      <form onSubmit={check} className="flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <Field label="Email address" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="someone@example.com" />
        </div>
        <Button type="submit" variant="secondary" className="mb-[3px]" disabled={pending || !email}>Check</Button>
      </form>
      {result && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-2xl bg-canvas p-5 text-[15px]">
          <dt className="text-muted">Normalised</dt>
          <dd className="font-mono text-ink">{result.normalized ?? 'invalid address'}</dd>
          <dt className="text-muted">Disposable</dt>
          <dd className="font-semibold text-ink">{result.disposable ? 'Yes' : 'No'}{result.matchedBy && ` (matched by ${result.matchedBy === 'bundled' ? 'bundled list' : 'override'})`}</dd>
        </dl>
      )}
    </Section>
  );
}
