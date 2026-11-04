import { describe, expect, it } from 'vitest';
import { redactUrl } from './logger';

describe('redactUrl', () => {
  it('hides the ICS feed token', () => {
    expect(redactUrl('/v1/calendar/feed/Rk-WWceU_owaG0on.ics')).toBe('/v1/calendar/feed/[redacted].ics');
  });
  it('hides OAuth and email-link params but keeps the rest', () => {
    expect(redactUrl('/v1/auth/google/callback?code=4/abc&state=xyz&scope=email')).toBe(
      '/v1/auth/google/callback?code=[redacted]&state=[redacted]&scope=email',
    );
  });
  it('leaves ordinary URLs alone', () => {
    expect(redactUrl('/v1/expenses?status=active&sort=name')).toBe('/v1/expenses?status=active&sort=name');
    expect(redactUrl('/v1/calendar/events')).toBe('/v1/calendar/events');
  });
});
