import { env } from '../config';
import type { Mail } from './mail.service';

// ponytail: plain template functions, no template engine.
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function layout(bodyHtml: string): string {
  return `<!doctype html><html><body style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;padding:24px;color:#1e293b">
${bodyHtml}
<hr style="margin-top:32px;border:none;border-top:1px solid #e2e8f0">
<p style="font-size:12px;color:#64748b">Expense Tracker · <a href="${env.SITE_URL}">${env.SITE_URL.replace(/^https?:\/\//, '')}</a></p>
</body></html>`;
}

const button = (href: string, label: string) =>
  `<p><a href="${href}" style="display:inline-block;background:#0f172a;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${esc(label)}</a></p>
<p style="font-size:12px;color:#64748b">Or paste this link: ${href}</p>`;

export function verifyEmail(to: string, name: string, token: string): Mail {
  const url = `${env.WEB_ORIGIN}/verify-email?token=${token}`;
  return {
    to,
    subject: 'Verify your email',
    text: `Hi ${name},\n\nConfirm your email to start getting expense reminders:\n${url}\n\nThis link expires in 24 hours.`,
    html: layout(
      `<p>Hi ${esc(name)},</p><p>Confirm your email to start getting expense reminders.</p>${button(url, 'Verify email')}<p>This link expires in 24 hours.</p>`,
    ),
  };
}

export function resetPassword(to: string, name: string, token: string): Mail {
  const url = `${env.WEB_ORIGIN}/reset-password?token=${token}`;
  return {
    to,
    subject: 'Reset your password',
    text: `Hi ${name},\n\nReset your password here:\n${url}\n\nThis link expires in 1 hour. If you didn't ask for this, ignore this email.`,
    html: layout(
      `<p>Hi ${esc(name)},</p><p>Someone (hopefully you) asked to reset your password.</p>${button(url, 'Reset password')}<p>This link expires in 1 hour. If you didn't ask for this, ignore this email.</p>`,
    ),
  };
}
export { esc };

type DigestItem = { name: string; amountMinor: number; currency: string; nextDueDate: string | null; missedPeriods: number };
type DigestBuckets = { pastDue: DigestItem[]; dueToday: DigestItem[]; upcoming: DigestItem[] };

const plural = (n: number, word: string) => `${n} ${word}`;

/** "2 past due, 1 due today, 3 upcoming" (zero parts omitted). */
export function digestSubject(b: DigestBuckets): string {
  return [
    b.pastDue.length && plural(b.pastDue.length, 'past due'),
    b.dueToday.length && plural(b.dueToday.length, 'due today'),
    b.upcoming.length && plural(b.upcoming.length, 'upcoming'),
  ]
    .filter(Boolean)
    .join(', ');
}

export function digest(
  to: string,
  name: string,
  b: DigestBuckets,
  fmt: { money: (minor: number, currency: string) => string; date: (iso: string) => string },
): Mail {
  const line = (i: DigestItem) => {
    const due = i.nextDueDate ? fmt.date(i.nextDueDate) : '';
    const missed = i.missedPeriods > 1 ? ' · ' + i.missedPeriods + ' periods missed' : '';
    return `${i.name} · ${fmt.money(i.amountMinor, i.currency)} · ${due}${missed}`;
  };
  const sections: [string, DigestItem[], string][] = [
    ['Past due', b.pastDue, '#b91c1c'],
    ['Due today', b.dueToday, '#0f172a'],
    ['Coming up', b.upcoming, '#0f172a'],
  ];
  const text = [
    `Hi ${name},`,
    '',
    ...sections.flatMap(([title, items]) => (items.length ? [`${title}:`, ...items.map((i) => `- ${line(i)}`), ''] : [])),
    `Open your dashboard: ${env.WEB_ORIGIN}`,
    `Manage reminders: ${env.WEB_ORIGIN}/settings`,
  ].join('\n');
  const html = layout(
    `<p>Hi ${esc(name)},</p>` +
      sections
        .filter(([, items]) => items.length)
        .map(
          ([title, items, color]) =>
            `<h3 style="margin:20px 0 6px;color:${color}">${title}</h3><ul style="padding-left:18px;margin:0">${items
              .map((i) => `<li style="margin:4px 0">${esc(line(i))}</li>`)
              .join('')}</ul>`,
        )
        .join('') +
      `<p style="margin-top:24px"><a href="${env.WEB_ORIGIN}" style="display:inline-block;background:#0f172a;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Open dashboard</a></p>
<p style="font-size:12px;color:#64748b"><a href="${env.WEB_ORIGIN}/settings">Manage reminders</a></p>`,
  );
  return { to, subject: digestSubject(b), text, html };
}
