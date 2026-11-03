import { useState } from 'react';
import { useNavigate } from 'react-router';
import { describeSchedule, type ImportPreview, type ImportPreviewRow, type ImportRow } from 'shared';
import { api, ApiError } from '../api';
import { useToast } from '../components/Toast';
import { Alert, Button, Card } from '../components/ui';
import { longDate, money } from '../format';
import { useInvalidateMoney } from '../queries';

const MAX_BYTES = 1_000_000;

export function Import() {
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidateMoney();
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [rows, setRows] = useState<ImportPreviewRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > MAX_BYTES) return setError('That file is larger than 1 MB.');
    setBusy(true);
    try {
      const p = await api<ImportPreview>('/import/preview', { body: { csv: await file.text() } });
      setPreview(p);
      setRows(p.rows);
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  const update = (line: number, patch: Partial<ImportPreviewRow>) => setRows((rs) => rs.map((r) => (r.line === line ? { ...r, ...patch } : r)));
  const selected = rows.filter((r) => r.selected && !r.errors.length);

  const commit = async () => {
    setBusy(true);
    try {
      const { created } = await api<{ created: number }>('/import/commit', { body: { rows: selected.map((r) => r.data as ImportRow) } });
      await invalidate();
      toast({ message: `Imported ${created} expense${created === 1 ? '' : 's'}` });
      navigate('/');
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Import from CSV</h1>
      <Card>
        <p className="mb-3 text-sm text-stone-600">
          Columns: <code className="text-xs">Expense, Category, Provider, Amount, Currency, Frequency, Next Due Date, Auto-Renew?, Payment Method, Status, Notes</code>.
          Order doesn’t matter, and extra columns (like Annual Cost) are ignored. Dates as <code className="text-xs">01-Oct-2026</code> or <code className="text-xs">2026-10-01</code>.
          Nothing is saved until you confirm.
        </p>
        <label className="inline-flex cursor-pointer items-center gap-3">
          <span className="rounded-md bg-brand-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-900">{busy && !preview ? 'Reading…' : 'Choose CSV file'}</span>
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} />
        </label>
      </Card>
      {error && <Alert>{error}</Alert>}

      {preview && (
        <>
          <Alert tone="info">
            {rows.length} row{rows.length === 1 ? '' : 's'} found{preview.skippedBlank ? `, ${preview.skippedBlank} blank rows skipped` : ''}.
            {preview.newCategories.length > 0 && ` New categories: ${preview.newCategories.join(', ')}.`}
            {preview.newPaymentMethods.length > 0 && ` New payment methods: ${preview.newPaymentMethods.join(', ')}.`}
            {' '}Rows marked as possible duplicates start unticked.
          </Alert>
          <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-stone-500">
                <tr>
                  <th className="px-3 py-2"><span className="sr-only">Import</span></th>
                  <th className="px-3 py-2 font-medium">Expense</th>
                  <th className="px-3 py-2 text-right font-medium">Amount</th>
                  <th className="px-3 py-2 font-medium">Schedule</th>
                  <th className="px-3 py-2 font-medium">Next due</th>
                  <th className="px-3 py-2 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const d = r.data;
                  const bad = r.errors.length > 0;
                  return (
                    <tr key={r.line} className={`border-t border-stone-100 align-top ${bad ? 'bg-red-50/50' : ''}`}>
                      <td className="px-3 py-2">
                        <input type="checkbox" aria-label={`Import ${d.name ?? `line ${r.line}`}`} className="size-4 accent-brand-700" disabled={bad} checked={r.selected && !bad} onChange={(e) => update(r.line, { selected: e.target.checked })} />
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium">{d.name}</div>
                        <div className="text-xs text-stone-500">{[d.categoryName, d.provider, d.paymentMethodName].filter(Boolean).join(' · ')} · line {r.line}</div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{d.amountMinor && d.currency ? money(d.amountMinor, d.currency) : '—'}</td>
                      <td className="px-3 py-2">{d.kind === 'one_off' ? 'One-off' : d.schedule ? describeSchedule(d.schedule.unit, d.schedule.count) : '—'}</td>
                      <td className="px-3 py-2">
                        {bad ? (d.nextDueDate ? longDate(d.nextDueDate) : '—') : (
                          <input type="date" aria-label={`Next due date for ${d.name}`} className="rounded border border-stone-300 px-2 py-1" value={d.nextDueDate ?? ''}
                            onChange={(e) => update(r.line, { data: { ...d, nextDueDate: e.target.value || null }, warnings: r.warnings.filter((w) => !w.startsWith('Needs a date') || !e.target.value) })} />
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {r.errors.map((m) => <div key={m} className="text-red-700">✕ {m}</div>)}
                        {r.warnings.map((m) => <div key={m} className="text-amber-800">⚠ {m}</div>)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={commit} disabled={busy || !selected.length}>Import {selected.length} expense{selected.length === 1 ? '' : 's'}</Button>
            <Button variant="secondary" onClick={() => { setPreview(null); setRows([]); }}>Start over</Button>
          </div>
        </>
      )}
    </div>
  );
}
