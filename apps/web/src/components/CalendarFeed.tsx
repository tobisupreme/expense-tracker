import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api';
import { Button, Card } from './ui';

/** Settings → private ICS subscription URL (docs/spec/calendar.md §2). The URL is only shown right after creating it. */
export function CalendarFeed() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['calendar-feed'], queryFn: () => api<{ enabled: boolean }>('/calendar/feed') });
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const enabled = status.data?.enabled;

  const create = async () => {
    if (enabled && !window.confirm('Generate a new link? The old one stops working in every calendar app using it.')) return;
    setUrl((await api<{ url: string }>('/calendar/feed', { method: 'POST' })).url);
    setCopied(false);
    qc.setQueryData(['calendar-feed'], { enabled: true });
  };
  const disable = async () => {
    if (!window.confirm('Turn off the calendar feed? Subscribed calendars will stop updating.')) return;
    await api('/calendar/feed', { method: 'DELETE' });
    setUrl(null);
    qc.setQueryData(['calendar-feed'], { enabled: false });
  };

  const webcal = url?.replace(/^https?:/, 'webcal:');
  return (
    <Card title="Calendar feed">
      <p className="mb-4 text-sm text-stone-600">
        Subscribe from Google Calendar, Apple Calendar or Outlook to see due dates and payments next to your other plans.
        Calendar apps refresh subscriptions on their own schedule. Google can take up to 24 hours to show changes.
      </p>
      {url ? (
        <div className="space-y-3">
          <div className="flex gap-2">
            <input readOnly aria-label="Calendar feed URL" value={url} className="w-full rounded-md border border-stone-300 bg-stone-50 px-3 py-2 font-mono text-xs" onFocus={(e) => e.target.select()} />
            <Button variant="secondary" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <div className="flex flex-wrap gap-3 text-sm">
            <a className="text-brand-700 underline" target="_blank" rel="noreferrer" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal!)}`}>Add to Google Calendar</a>
            <a className="text-brand-700 underline" href={webcal}>Add to Apple Calendar / Outlook</a>
          </div>
          <p className="text-xs text-amber-800">Keep this link private: anyone with it can see your expense dates and amounts. It won’t be shown again; regenerate it if you lose it.</p>
        </div>
      ) : (
        enabled && <p className="mb-3 text-sm text-stone-700">✓ Feed is on. For security the link isn’t shown again. Regenerate to get a new one.</p>
      )}
      <div className="mt-4 flex gap-3">
        <Button onClick={create} variant={enabled ? 'secondary' : 'primary'}>{enabled ? 'Regenerate link' : 'Enable calendar feed'}</Button>
        {enabled && <Button variant="ghost" onClick={disable}>Disable</Button>}
      </div>
    </Card>
  );
}
