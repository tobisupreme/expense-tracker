import { useState } from 'react';
import { useNavigate } from 'react-router';
import { describeSchedule, type ImportPreview, type IntervalUnit, type ImportPreviewRow, type ImportRow } from 'shared';
import { api, ApiError } from '../api';
import { useToast } from '../components/Toast';
import { Icon, type IconName } from '../components/Icon';
import { Alert, Button, PageHeader } from '../components/ui';
import { longDate, money } from '../format';
import { useInvalidateMoney } from '../queries';

const MAX_BYTES = 1_000_000;
const COLUMNS = ['Expense', 'Category', 'Provider', 'Amount', 'Currency', 'Frequency', 'Next Due Date', 'Auto-Renew?', 'Payment Method', 'Status', 'Notes'];

export function Import() {
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidateMoney();
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [rows, setRows] = useState<ImportPreviewRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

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

  const steps: [IconName, string, string][] = [
    ['check', 'Review every row', 'We read the file and show each expense with its amount, schedule and next due date. Untick anything you don’t want.'],
    ['calendar', 'Fix dates inline', 'Rows that need a date get a date picker right in the table, so you don’t have to edit the file and start again.'],
    ['copy', 'Duplicates start unticked', 'Rows that look like expenses you already track are flagged and left unticked. New categories and payment methods are listed before you import.'],
  ];

  return (
    <>
      <PageHeader title="Import from CSV" sub="Bring your spreadsheet of bills across. You check every row before anything is saved." />

      {!preview ? (
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16">
          <div className="flex min-w-0 flex-col gap-10">
            <div className="flex flex-col gap-4">
              <div
                className={`rounded-[28px] bg-blue p-3 text-on-blue sm:p-4 ${dragging ? 'brightness-110' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void upload(e.dataTransfer.files[0]);
                }}
              >
                <div className="flex flex-col items-center gap-4 rounded-[20px] border-2 border-dashed border-on-blue-line px-6 py-10 text-center sm:px-10 sm:py-16">
                  <span className="grid size-14 place-items-center rounded-[18px] bg-on-blue-panel text-blue-text sm:size-16 sm:rounded-[20px]">
                    <Icon name="file-spreadsheet" size={28} />
                  </span>
                  <p className="display text-2xl tracking-[-0.02em] sm:text-[30px]">
                    <span className="hidden sm:inline">Drop your CSV file here</span>
                    <span className="sm:hidden">Choose a CSV file</span>
                  </p>
                  <p className="max-w-md text-[15px] text-on-blue-muted sm:text-[17px]">
                    <span className="hidden sm:inline">or choose one from your computer. </span>One file up to 1 MB.
                  </p>
                  <label className="mt-1 inline-flex cursor-pointer items-center gap-2 rounded-full bg-on-blue-panel px-5 py-2.5 text-[15px] font-semibold text-blue-text has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-on-blue">
                    <Icon name="upload" size={16} />
                    {busy ? 'Reading…' : 'Choose CSV file'}
                    <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} />
                  </label>
                </div>
              </div>
              {error && <Alert>{error}</Alert>}
            </div>

            <section>
              <h2 className="display text-[26px] tracking-[-0.02em] sm:text-[30px]">What happens next</h2>
              <p className="mt-2 text-[15px] text-muted">Nothing is saved until you press Import.</p>
              <ul className="mt-5">
                {steps.map(([icon, title, body]) => (
                  <li key={title} className="flex gap-4 border-t border-line py-5">
                    <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-blue-soft text-blue-text">
                      <Icon name={icon} size={20} />
                    </span>
                    <div>
                      <p className="text-[17px] font-semibold text-ink">{title}</p>
                      <p className="mt-1 text-[15px] text-text sm:text-base">{body}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <aside className="flex flex-col gap-8">
            <section>
              <h2 className="display text-[22px] tracking-[-0.02em]">Expected columns</h2>
              <p className="mt-2 text-[15px] text-text">Use a header row with these names. Order doesn’t matter, and extra columns like Annual Cost are ignored.</p>
              <ul className="mt-4 border-b border-line">
                {COLUMNS.map((c) => (
                  <li key={c} className="border-t border-line py-2.5 text-[15px] font-medium text-ink">{c}</li>
                ))}
              </ul>
            </section>
            <section className="rounded-[20px] bg-canvas p-5">
              <h3 className="text-base font-semibold text-ink">Dates</h3>
              <p className="mt-1.5 text-sm text-text">Write dates in either of these formats.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {['01-Oct-2026', '2026-10-01'].map((d) => (
                  <code key={d} className="rounded-full bg-raised px-3 py-1 font-sans text-sm font-semibold text-ink">{d}</code>
                ))}
              </div>
            </section>
            <section>
              <h3 className="text-base font-semibold text-ink">Moving from another tracker?</h3>
              <p className="mt-1.5 text-sm text-muted">The expenses file you download from Settings uses this same format, so you can re-import it.</p>
            </section>
          </aside>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {error && <Alert>{error}</Alert>}
          <Alert tone="info">
            {rows.length} row{rows.length === 1 ? '' : 's'} found{preview.skippedBlank ? `, ${preview.skippedBlank} blank rows skipped` : ''}.
            {preview.newCategories.length > 0 && ` New categories: ${preview.newCategories.join(', ')}.`}
            {preview.newPaymentMethods.length > 0 && ` New payment methods: ${preview.newPaymentMethods.join(', ')}.`}
            {' '}Rows marked as possible duplicates start unticked.
          </Alert>
          <div className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
            <table className="w-full min-w-[720px] text-left text-[15px]">
              <thead className="text-sm text-muted">
                <tr>
                  <th className="py-3 pr-3"><span className="sr-only">Import</span></th>
                  <th className="px-3 py-3 font-medium">Expense</th>
                  <th className="px-3 py-3 text-right font-medium">Amount</th>
                  <th className="px-3 py-3 font-medium">Schedule</th>
                  <th className="px-3 py-3 font-medium">Next due</th>
                  <th className="py-3 pl-3 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const d = r.data;
                  const bad = r.errors.length > 0;
                  const meta = [d.categoryName, d.provider, d.paymentMethodName].filter(Boolean).join(', ');
                  return (
                    <tr key={r.line} className={`border-t border-line align-top ${bad ? 'bg-danger-soft/50' : ''}`}>
                      <td className="py-3.5 pr-3 pl-1">
                        <input type="checkbox" aria-label={`Import ${d.name ?? 'line ' + r.line}`} className="mt-0.5 size-4" disabled={bad} checked={r.selected && !bad} onChange={(e) => update(r.line, { selected: e.target.checked })} />
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="font-semibold text-ink">{d.name}</div>
                        <div className="mt-0.5 text-[13px] text-muted">{meta && <>{meta}. </>}Line {r.line}</div>
                      </td>
                      <td className="px-3 py-3.5 text-right font-semibold text-ink tabular-nums">{d.amountMinor && d.currency ? money(d.amountMinor, d.currency) : '—'}</td>
                      <td className="px-3 py-3.5 text-text">{scheduleText(d)}</td>
                      <td className="px-3 py-2.5">
                        {bad ? dueText(d.nextDueDate) : (
                          <input type="date" aria-label={`Next due date for ${d.name}`} className="h-9 rounded-lg border border-line bg-raised px-2.5 text-sm text-ink" value={d.nextDueDate ?? ''}
                            onChange={(e) => update(r.line, { data: { ...d, nextDueDate: e.target.value || null }, warnings: r.warnings.filter((w) => !w.startsWith('Needs a date') || !e.target.value) })} />
                        )}
                      </td>
                      <td className="py-3.5 pl-3 text-[13px]">
                        {r.errors.map((m) => <div key={m} className="flex gap-1.5 font-medium text-danger-text"><Icon name="x" size={14} className="mt-0.5 shrink-0" />{m}</div>)}
                        {r.warnings.map((m) => <div key={m} className="flex gap-1.5 text-text"><Icon name="alarm-clock" size={14} className="mt-0.5 shrink-0 text-muted" />{m}</div>)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-6">
            <Button onClick={commit} disabled={busy || !selected.length}>Import {selected.length} expense{selected.length === 1 ? '' : 's'}</Button>
            <Button variant="secondary" onClick={() => { setPreview(null); setRows([]); }}>Start over</Button>
          </div>
        </div>
      )}
    </>
  );
}

function scheduleText(row: { kind?: string | null; schedule?: { unit: IntervalUnit; count: number } | null }) {
  if (row.kind === 'one_off') return 'One-off';
  return row.schedule ? describeSchedule(row.schedule.unit, row.schedule.count) : '—';
}

const dueText = (date: string | null | undefined) => (date ? longDate(date) : '—');

