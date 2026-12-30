import ical from 'node-ical';
import { describe, expect, it } from 'vitest';
import { fold, toICS } from './ics';

describe('ics', () => {
  it('folds at 75 octets without splitting a multi-byte character', () => {
    const line = 'SUMMARY:' + '₦'.repeat(40); // ₦ is 3 bytes
    const folded = fold(line).split('\r\n');
    for (const l of folded) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
    expect(folded.slice(1).every((l) => l.startsWith(' '))).toBe(true);
    expect(folded.map((l, i) => (i ? l.slice(1) : l)).join('')).toBe(line);
  });

  it('round-trips through a real parser: escaping, all-day DTEND, unicode', () => {
    const text = toICS(
      [
        { uid: 'due:1:2026-12-01@api.test', date: '2026-12-01', summary: '⚠ Overdue: Rent, flat; ₦120,000', description: 'line1\nline2 \\ end' },
      ],
      'Expenses',
      new Date('2026-11-03T10:00:00Z'),
    );
    expect(text).toContain('DTEND;VALUE=DATE:20261202');
    expect(text).toContain(String.raw`SUMMARY:⚠ Overdue: Rent\, flat\; ₦120\,000`);
    expect(text).toContain(String.raw`DESCRIPTION:line1\nline2 \\ end`);
    expect(text.endsWith('\r\n')).toBe(true);
    const [ev] = Object.values(ical.sync.parseICS(text)).filter((c) => c.type === 'VEVENT') as ical.VEvent[];
    expect(ev.uid).toBe('due:1:2026-12-01@api.test');
    expect(ev.summary).toBe('⚠ Overdue: Rent, flat; ₦120,000');
    expect(ev.description).toBe('line1\nline2 \\ end');
    expect(ev.datetype).toBe('date');
  });
});
