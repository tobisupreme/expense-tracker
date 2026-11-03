import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { useInvalidateMoney, useTaxonomy, type Taxonomy } from '../queries';
import { Button, Card, Field } from './ui';

/** Add / rename / delete categories or payment methods. */
export function TaxonomyManager({ kind, title, singular, deleteHint }: { kind: Taxonomy; title: string; singular: string; deleteHint: string }) {
  const items = useTaxonomy(kind);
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

  const add = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api(`/${kind}`, { body: { name } });
      setName('');
    });
  };

  return (
    <Card title={title}>
      <ul className="mb-4 divide-y divide-stone-100">
        {items.data?.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
            <span>{item.name}</span>
            <span>
              <Button variant="ghost" onClick={() => {
                const next = window.prompt('Rename to', item.name)?.trim();
                if (next && next !== item.name) run(() => api(`/${kind}/${item.id}`, { method: 'PATCH', body: { name: next } }));
              }}>Rename</Button>
              <Button variant="ghost" onClick={() => {
                if (window.confirm(`Delete "${item.name}"? ${deleteHint}`)) run(() => api(`/${kind}/${item.id}`, { method: 'DELETE' }));
              }}>Delete</Button>
            </span>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex items-end gap-3">
        <Field label={`New ${singular}`} value={name} onChange={(e) => setName(e.target.value)} error={error ?? undefined} />
        <Button type="submit" variant="secondary" disabled={!name.trim()}>Add</Button>
      </form>
    </Card>
  );
}
