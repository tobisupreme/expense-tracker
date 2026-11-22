import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api';
import { Icon } from './Icon';
import { Button } from './ui';

/** Settings: private ICS subscription URL (docs/spec/calendar.md §2). The URL is only shown right after creating it. */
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
  const link = 'font-semibold text-blue-text hover:underline';
  return (
    <div className="space-y-6">
      <p className="text-sm text-text">Calendar apps refresh subscriptions on their own schedule. Google can take up to 24 hours to show changes.</p>
      {url ? (
        <div className="space-y-3">
          <div className="flex gap-2">
            <input readOnly aria-label="Calendar feed URL" value={url} className="h-11 w-full min-w-0 rounded-xl border border-line bg-canvas px-3.5 font-mono text-[13px] text-ink" onFocus={(e) => e.target.select()} />
            <Button variant="secondary" className="h-11" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>
              <Icon name={copied ? 'check' : 'copy'} size={16} />
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-[15px]">
            <a className={link} target="_blank" rel="noreferrer" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal!)}`}>Add to Google Calendar</a>
            <a className={link} href={webcal}>Add to Apple Calendar or Outlook</a>
          </div>
          <p className="text-[13px] text-muted">
            <span className="font-semibold text-ink">Keep this link private:</span> anyone with it can see your expense dates and amounts. It won’t be shown again; regenerate it if you lose it.
          </p>
        </div>
      ) : (
        enabled && (
          <p className="flex items-start gap-2 text-[15px] text-text">
            <Icon name="check" size={18} className="mt-0.5 text-mint-text" />
            <span><span className="font-semibold text-ink">Feed is on.</span> For security the link isn’t shown again. Regenerate to get a new one.</span>
          </p>
        )
      )}
      <div className="flex flex-wrap gap-3">
        <Button onClick={create} variant={enabled ? 'secondary' : 'dark'}>{enabled ? 'Regenerate link' : 'Enable calendar feed'}</Button>
        {enabled && <Button variant="ghost" onClick={disable}>Disable</Button>}
      </div>
    </div>
  );
}
