import { useState } from 'react';
import { api } from '../api';
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { Button } from './ui';

/** Downloads go through fetch (they need the Bearer token), then a blob link. */
async function download(path: string, filename: string) {
  const res = await api<Response>(path, { raw: true });
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

export function DataExport() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = (path: string, name: string) => async () => {
    setBusy(name);
    try {
      await download(path, name);
    } finally {
      setBusy(null);
    }
  };
  const files: { path: string; name: string; label: string; icon: ReactNode }[] = [
    { path: '/export/expenses.csv', name: 'expenses.csv', label: 'Expenses', icon: <Icon name="file-spreadsheet" size={18} /> },
    { path: '/export/payments.csv', name: 'payments.csv', label: 'Payment history', icon: <Receipt /> },
  ];
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {files.map((f) => (
        <div key={f.name} className="flex items-center gap-3.5 rounded-2xl border border-line px-4 py-4 sm:px-4.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-soft text-blue-text">{f.icon}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold text-ink">{f.label}</span>
            <span className="block text-[13px] text-muted">{f.name}</span>
          </span>
          <Button variant="secondary" size="sm" aria-label={`Download ${f.label.toLowerCase()}`} disabled={!!busy} onClick={run(f.path, f.name)}>
            {busy === f.name ? 'Preparing…' : <><Icon name="download" size={16} />Download</>}
          </Button>
        </div>
      ))}
    </div>
  );
}

/** Lucide receipt (not in Icon.tsx yet). */
function Receipt() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
      <path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" />
      <path d="M12 17.5v-11" />
    </svg>
  );
}
