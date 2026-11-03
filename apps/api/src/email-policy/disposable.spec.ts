import { describe, expect, it } from 'vitest';
import { bundledDomains, candidateDomains, checkDisposable } from './disposable';

const bundled = new Set(['mailinator.com']);

describe('checkDisposable', () => {
  it('walks parent domains but not the TLD', () => {
    expect(candidateDomains('x.y.mailinator.com')).toEqual(['x.y.mailinator.com', 'y.mailinator.com', 'mailinator.com']);
  });

  it('matches subdomains of bundled domains', () => {
    expect(checkDisposable('x.mailinator.com', bundled, [])).toEqual({ disposable: true, matchedBy: 'bundled' });
  });

  it('allow override beats the bundled list', () => {
    expect(checkDisposable('mailinator.com', bundled, [{ domain: 'mailinator.com', action: 'allow' }])).toEqual({
      disposable: false,
      matchedBy: 'override',
    });
  });

  it('block override catches what the list misses', () => {
    expect(checkDisposable('spam.test', bundled, [{ domain: 'spam.test', action: 'block' }]).disposable).toBe(true);
  });

  it('lets normal domains through', () => {
    expect(checkDisposable('gmail.com', bundled, [])).toEqual({ disposable: false, matchedBy: null });
  });

  it('loads the real bundled list', () => {
    expect(bundledDomains().has('mailinator.com')).toBe(true);
    expect(bundledDomains().has('gmail.com')).toBe(false);
  });
});
