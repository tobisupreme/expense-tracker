import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import type { AppSettings, DomainOverride, EmailCheckResult } from 'shared';
import { api } from '../api';
import { AdminMetrics } from '../components/AdminMetrics';
import { Alert, Button, Card, Field, SelectField } from '../components/ui';
import { useSubmit } from '../useSubmit';

export function Admin() {
  const [tab, setTab] = useState<'metrics' | 'settings'>('metrics');
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Admin</h1>
      <div role="tablist" className="inline-flex rounded-md border border-stone-300 bg-white p-0.5">
        {(['metrics', 'settings'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`rounded px-4 py-1.5 text-sm ${tab === t ? 'bg-brand-700 text-white' : 'text-stone-700'}`}>
            {t === 'metrics' ? 'Metrics' : 'Settings'}
          </button>
        ))}
      </div>
      {tab === 'metrics' ? (
        <AdminMetrics />
      ) : (
        <>
          <DisposableToggle />
          <DomainOverrides />
          <AddressChecker />
        </>
      )}
    </div>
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
    <Card title="Signups">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          role="switch"
          {...({ switch: '' } as Record<string, string>)}
          className="mt-0.5 size-4 accent-brand-700"
          checked={allowed}
          disabled={settings.isPending || update.isPending}
          onChange={(e) => update.mutate({ allowDisposableEmails: e.target.checked })}
        />
        <span>
          <span className="font-medium">Allow disposable email addresses</span>
          <span className="block text-stone-600">
            {allowed
              ? 'Anyone can sign up, including with throwaway inboxes.'
              : 'Signups from known disposable domains are rejected. Existing accounts are never affected.'}
          </span>
        </span>
      </label>
    </Card>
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
    <Card title="Domain overrides">
      <p className="mb-4 text-sm text-stone-600">
        Block domains the bundled list misses, or allow a false positive. Subdomains are covered (blocking <code>spam.test</code> also blocks <code>x.spam.test</code>).
      </p>
      <form onSubmit={add} className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Domain" placeholder="example.org" value={domain} onChange={(e) => setDomain(e.target.value)} error={fields.domain} />
        <SelectField label="Action" value={action} onChange={(e) => setAction(e.target.value as 'block' | 'allow')}>
          <option value="block">Block</option>
          <option value="allow">Allow</option>
        </SelectField>
        <Button type="submit" disabled={pending || !domain}>Add</Button>
      </form>
      {error && !Object.keys(fields).length && <Alert>{error.message}</Alert>}
      {list.data?.length ? (
        <table className="w-full text-left text-sm">
          <thead className="text-stone-500">
            <tr><th className="py-2 font-medium">Domain</th><th className="font-medium">Action</th><th /></tr>
          </thead>
          <tbody>
            {list.data.map((o) => (
              <tr key={o.domain} className="border-t border-stone-100">
                <td className="py-2 font-mono">{o.domain}</td>
                <td>{o.action === 'block' ? 'Blocked' : 'Allowed'}</td>
                <td className="text-right">
                  <Button variant="ghost" onClick={() => api(`/admin/email-domains/${encodeURIComponent(o.domain)}`, { method: 'DELETE' }).then(refresh)}>
                    Remove
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-sm text-stone-500">No overrides. The bundled list applies as-is.</p>
      )}
    </Card>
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
    <Card title="Address checker">
      <form onSubmit={check} className="flex flex-wrap items-end gap-3">
        <Field label="Email address" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="someone@example.com" />
        <Button type="submit" variant="secondary" disabled={pending || !email}>Check</Button>
      </form>
      {result && (
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-stone-500">Normalised</dt>
          <dd className="font-mono">{result.normalized ?? 'invalid address'}</dd>
          <dt className="text-stone-500">Disposable</dt>
          <dd>{result.disposable ? 'Yes' : 'No'}{result.matchedBy && ` (matched by ${result.matchedBy === 'bundled' ? 'bundled list' : 'override'})`}</dd>
        </dl>
      )}
    </Card>
  );
}
