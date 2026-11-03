import { useState } from 'react';
import { ApiError } from './api';

/** Tracks pending/error state for a form submit. `attempt` changes after every try (remount Turnstile with it). */
export function useSubmit() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  async function run(fn: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Network error. Check your connection.'));
    } finally {
      setPending(false);
      setAttempt((a) => a + 1);
    }
  }
  return { pending, error, attempt, run, fields: error?.fields ?? {} };
}
