import { useState, type FormEvent } from 'react';
import type { ApiError } from '../api';
import { useAuth } from '../auth';
import { addNamed, deleteNamed, renameNamed, useOutbox } from '../outbox';
import { useTaxonomy, type Taxonomy } from '../queries';
import { Button, Field } from './ui';

/** Add / rename / delete categories or payment methods. */
/** The section heading comes from the page; this renders the list (two columns from sm up), the add form and a note. */
export function TaxonomyManager({ kind, singular, deleteHint, note }: { kind: Taxonomy; singular: string; deleteHint: string; note: string }) {
  const items = useTaxonomy(kind);
  const list = items.data ?? [];
  const { user } = useAuth();
  // Every change is queued on the device (outbox.ts) and shows at once, so all of it works offline.
  const unsynced = new Set(
    useOutbox(user?.id).flatMap((entry) => (entry.kind !== kind ? [] : [entry.op === 'create' ? entry.id : entry.targetId])),
  );
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const run = (change: () => void) => {
    setError(null);
    try {
      change();
    } catch (err) {
      setError((err as ApiError).fields.name ?? (err as ApiError).message);
    }
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    run(() => {
      addNamed(user!.id, kind, name, list);
      setName('');
    });
  };

  const action = 'text-sm font-semibold hover:underline';
  return (
    <div className="space-y-6">
      {!!items.data?.length && (
        <ul className="gap-8 sm:columns-2">
          {items.data.map((item) => (
            <li key={item.id} className="flex break-inside-avoid items-center justify-between gap-3 border-t border-line py-2.5">
              <span className="min-w-0 truncate text-[15px] font-medium text-ink">
                {item.name}
                {unsynced.has(item.id) && <span className="ml-2 text-sm font-normal text-muted">Not synced</span>}
              </span>
              <span className="flex shrink-0 gap-4">
                <button type="button" aria-label={`Rename ${item.name}`} className={`${action} text-blue-text`} onClick={() => {
                  const next = window.prompt('Rename to', item.name)?.trim();
                  if (next && next !== item.name) run(() => renameNamed(user!.id, kind, item, next, list));
                }}>Rename</button>
                <button type="button" aria-label={`Delete ${item.name}`} className={`${action} text-danger-text`} onClick={() => {
                  if (window.confirm(`Delete "${item.name}"? ${deleteHint}`)) run(() => deleteNamed(user!.id, kind, item, list));
                }}>Delete</button>
              </span>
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
