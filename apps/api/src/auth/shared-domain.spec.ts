import { describe, expect, it } from 'vitest';
import { sharedDomain } from './shared-domain';

describe('sharedDomain', () => {
  it('finds the parent of sibling subdomains', () => {
    expect(sharedDomain('https://bills.example.com', 'https://bills-api.example.com')).toBe('example.com');
  });

  it('works when the site is on the apex', () => {
    expect(sharedDomain('https://example.com', 'https://api.example.com')).toBe('example.com');
  });

  it('keeps deeper shared parents', () => {
    expect(sharedDomain('https://site.bills.example.com', 'https://api.bills.example.com')).toBe('bills.example.com');
  });

  it('returns undefined for localhost and identical hosts', () => {
    expect(sharedDomain('http://localhost:4321', 'http://localhost:3000')).toBeUndefined();
    expect(sharedDomain('https://example.com', 'https://example.com')).toBeUndefined();
  });

  it('returns undefined when only the top-level domain matches', () => {
    expect(sharedDomain('https://bills.com', 'https://api.other.com')).toBeUndefined();
  });
});
