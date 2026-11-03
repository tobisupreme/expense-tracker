import { createRequire } from 'node:module';

/** x.y.mailinator.com → [x.y.mailinator.com, y.mailinator.com, mailinator.com] (stops before the TLD). */
export function candidateDomains(domain: string): string[] {
  const parts = domain.split('.');
  const out: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) out.push(parts.slice(i).join('.'));
  return out;
}

export type Override = { domain: string; action: 'block' | 'allow' };

/** Allow override wins over block/bundled for the same candidate; walk most-specific first. */
export function checkDisposable(
  domain: string,
  bundled: ReadonlySet<string>,
  overrides: readonly Override[],
): { disposable: boolean; matchedBy: 'bundled' | 'override' | null } {
  const byDomain = new Map(overrides.map((o) => [o.domain, o.action]));
  for (const candidate of candidateDomains(domain)) {
    const action = byDomain.get(candidate);
    if (action === 'allow') return { disposable: false, matchedBy: 'override' };
    if (action === 'block') return { disposable: true, matchedBy: 'override' };
    if (bundled.has(candidate)) return { disposable: true, matchedBy: 'bundled' };
  }
  return { disposable: false, matchedBy: null };
}

let bundled: Set<string> | undefined;
/** ~120k domains, ~3 MB; loaded once on first use. Refreshed by bumping the dependency. */
export function bundledDomains(): ReadonlySet<string> {
  bundled ??= new Set(createRequire(__filename)('disposable-email-domains') as string[]);
  return bundled;
}
