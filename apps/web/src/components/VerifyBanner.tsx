import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useSubmit } from '../useSubmit';
import { Turnstile } from './Turnstile';
import { Alert, Button } from './ui';

export function VerifyBanner() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const { pending, error, attempt, run } = useSubmit();
  if (!user || user.emailVerified) return null;

  return (
    <Alert tone="warning">
      <div className="flex flex-wrap items-center gap-3">
        <span>Verify your email to get reminders. We sent a link to {user.email}.</span>
        {sent ? (
          <span className="font-medium">New link sent.</span>
        ) : (
          !open && (
            <button className="font-medium underline" onClick={() => setOpen(true)}>
              Resend
            </button>
          )
        )}
      </div>
      {open && !sent && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Turnstile key={attempt} action="resend-verification" onToken={setToken} />
          <Button
            disabled={pending || !token}
            onClick={() =>
              run(async () => {
                await api('/auth/resend-verification', { body: { turnstileToken: token } });
                setSent(true);
              })
            }
          >
            Send new link
          </Button>
          {error && <span className="text-red-700">{error.message}</span>}
        </div>
      )}
    </Alert>
  );
}
