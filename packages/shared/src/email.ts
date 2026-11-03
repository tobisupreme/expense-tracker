/**
 * Canonical identity for an email address (docs/spec/email-policy.md §1).
 * Lowercase, strip +tag, Gmail dot/googlemail rule, punycode domain.
 * Returns null when the address has no usable local part.
 */
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1) return null;

  let local = email.slice(0, at);
  let domain = normalizeDomain(email.slice(at + 1));
  if (!domain) return null;

  const plus = local.indexOf('+');
  if (plus !== -1) local = local.slice(0, plus);

  // ponytail: dot rule for Gmail only; extend this alias map if abuse shows up elsewhere.
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replaceAll('.', '');

  return local ? `${local}@${domain}` : null;
}

/** Lowercase, strip trailing dot, convert IDN to punycode (no library: WHATWG URL does it). */
export function normalizeDomain(raw: string): string | null {
  const d = raw.trim().toLowerCase().replace(/\.$/, '');
  if (!d) return null;
  try {
    return new URL(`http://${d}`).hostname;
  } catch {
    return null;
  }
}
