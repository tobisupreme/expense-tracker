import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useSubmit } from '../useSubmit';
import { Turnstile } from './Turnstile';
import { Icon } from './Icon';
import { Button } from './ui';

export function VerifyBanner() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const { pending, error, attempt, run } = useSubmit();
  if (!user || user.emailVerified) return null;

  return (
    <div role="status" className="rounded-2xl bg-canvas px-4 py-3.5 text-[15px] text-text sm:px-5">
      <div className="flex items-start gap-3">
        <Icon name="mail" size={20} className="mt-0.5 text-muted" />
        <p className="min-w-0 flex-1">
          <span className="font-semibold text-ink">Verify your email to get reminders.</span>{' '}
          <span className="break-words">We sent a link to {user.email}.</span>{' '}
          {sent ? (
            <span className="font-semibold text-mint-text">New link sent.</span>
          ) : (
            !open && (
              <button className="font-semibold text-blue-text hover:underline" onClick={() => setOpen(true)}>
                Resend
              </button>
            )
          )}
        </p>
      </div>
      {open && !sent && (
        <div className="mt-3 flex flex-wrap items-center gap-3 sm:pl-8">
          <Turnstile key={attempt} action="resend-verification" onToken={setToken} />
          <Button
            size="sm"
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
          {error && <span role="alert" className="text-danger-text">{error.message}</span>}
        </div>
      )}
    </div>
  );
}
