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
