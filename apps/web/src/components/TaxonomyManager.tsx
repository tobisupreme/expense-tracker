import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { addNamed, useOutbox } from '../outbox';
import { useInvalidateMoney, useTaxonomy, type Taxonomy } from '../queries';
import { Button, Field } from './ui';

/** Add / rename / delete categories or payment methods. */
/** The section heading comes from the page; this renders the list (two columns from sm up), the add form and a note. */
export function TaxonomyManager({ kind, singular, deleteHint, note }: { kind: Taxonomy; singular: string; deleteHint: string; note: string }) {
  const items = useTaxonomy(kind);
  const { user } = useAuth();
  const unsynced = new Set(useOutbox(user?.id).map((entry) => entry.id));
  const invalidate = useInvalidateMoney();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const refresh = async () => {
    await items.refetch();
    await invalidate();
  };
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError((err as ApiError).fields.name ?? (err as ApiError).message);
    }
  };

  // Queued on the device (outbox.ts), so adding works offline. Renames and deletes still need a connection.
  const add = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      addNamed(user!.id, kind, name, items.data);
      setName('');
    } catch (err) {
      setError((err as ApiError).fields.name ?? (err as ApiError).message);
    }
  };

  const action = 'text-sm font-semibold hover:underline';
  return (
    <div className="space-y-6">
      {!!items.data?.length && (
        <ul className="gap-8 sm:columns-2">
          {items.data.map((item) => (
            <li key={item.id} className="flex break-inside-avoid items-center justify-between gap-3 border-t border-line py-2.5">
              <span className="min-w-0 truncate text-[15px] font-medium text-ink">{item.name}</span>
              {unsynced.has(item.id) ? <span className="shrink-0 text-sm text-muted">Not synced</span> : <span className="flex shrink-0 gap-4">
                <button type="button" aria-label={`Rename ${item.name}`} className={`${action} text-blue-text`} onClick={() => {
                  const next = window.prompt('Rename to', item.name)?.trim();
                  if (next && next !== item.name) run(() => api(`/${kind}/${item.id}`, { method: 'PATCH', body: { name: next } }));
                }}>Rename</button>
                <button type="button" aria-label={`Delete ${item.name}`} className={`${action} text-danger-text`} onClick={() => {
                  if (window.confirm(`Delete "${item.name}"? ${deleteHint}`)) run(() => api(`/${kind}/${item.id}`, { method: 'DELETE' }));
                }}>Delete</button>
              </span>}
            </li>
          ))}
        </ul>
      )}
      <div>
        <form onSubmit={add} className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <Field label={`New ${singular}`} value={name} onChange={(e) => setName(e.target.value)} error={error ?? undefined} />
          </div>
          {/* Sits level with the input (below its 20px label + 6px gap), even when an error shows under the field. */}
          <Button type="submit" variant="secondary" className="mt-[26px] h-11" disabled={!name.trim()}>Add</Button>
        </form>
        <p className="mt-3 text-[13px] text-muted">{note}</p>
      </div>
    </div>
  );
}
