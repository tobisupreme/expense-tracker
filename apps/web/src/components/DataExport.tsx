import { useState } from 'react';
import { api } from '../api';
import { Button, Card } from './ui';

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
  return (
    <Card title="Export your data">
      <p className="mb-4 text-sm text-stone-600">CSV files you can open in any spreadsheet. The expenses file uses the import format, so you can re-import it.</p>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" disabled={!!busy} onClick={run('/export/expenses.csv', 'expenses.csv')}>{busy === 'expenses.csv' ? 'Preparing…' : 'Download expenses'}</Button>
        <Button variant="secondary" disabled={!!busy} onClick={run('/export/payments.csv', 'payments.csv')}>{busy === 'payments.csv' ? 'Preparing…' : 'Download payment history'}</Button>
      </div>
    </Card>
  );
}
