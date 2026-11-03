import { expect, it } from 'vitest';
import { todayIn } from './dates.js';

it('todayIn uses the given timezone', () => {
  const instant = new Date('2026-11-03T23:30:00Z');
  expect(todayIn('UTC', instant)).toBe('2026-11-03');
  expect(todayIn('Africa/Lagos', instant)).toBe('2026-11-04'); // UTC+1
  expect(todayIn('America/New_York', instant)).toBe('2026-11-03');
});
