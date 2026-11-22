import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api } from '../api';
import { useAuth } from '../auth';
import { AuthLayout } from '../components/AuthLayout';
import { Alert, buttonClass } from '../components/ui';
import { SUBMIT } from './Login';

/** Landing route after Google OAuth: the API already set the refresh cookie. */
export function AuthCallback() {
  const { restore } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    restore().then((u) => navigate(u ? '/' : '/login?error=Sign-in%20failed', { replace: true }));
  }, [restore, navigate]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface p-8">
      <p role="status" className="display text-2xl text-ink">Signing you in…</p>
    </div>
  );
}

export function VerifyEmail() {
  const [params] = useSearchParams();
  const { user, setUser } = useAuth();
  const [state, setState] = useState<'pending' | 'ok' | 'error'>('pending');
  const once = useRef(false); // StrictMode double-invokes effects; the token is single-use

  useEffect(() => {
    if (once.current) return;
    once.current = true;
    api('/auth/verify-email', { body: { token: params.get('token') ?? '' } })
      .then(() => setState('ok'))
      .catch(() => setState('error'));
  }, [params]);

  useEffect(() => {
    if (state === 'ok' && user && !user.emailVerified) setUser({ ...user, emailVerified: true });
  }, [state, user, setUser]);

  return (
    <AuthLayout title="Verify email">
      {state === 'pending' && <p role="status" className="text-text">Checking your link…</p>}
      {state === 'ok' && (
        <div className="space-y-7">
          <Alert tone="success">
            <p className="font-semibold">Email verified</p>
            <p className="mt-1 text-text">You'll now get reminder emails.</p>
          </Alert>
          <Link className={buttonClass('primary', SUBMIT)} to="/">Go to dashboard</Link>
        </div>
      )}
      {state === 'error' && (
        <div className="space-y-7">
          <Alert>
            <div className="flex gap-3">
              <AlertCircle />
              <div>
                <p className="font-semibold">This link is invalid or has expired</p>
                <p className="mt-1 text-text">Sign in and use Resend on the verification banner to get a new one.</p>
              </div>
            </div>
          </Alert>
          {/* Already signed in: the banner with Resend is on the dashboard. */}
          <Link className={buttonClass('primary', SUBMIT)} to={user ? '/' : '/login'}>{user ? 'Go to dashboard' : 'Sign in'}</Link>
        </div>
      )}
    </AuthLayout>
  );
}

/** Lucide circle-alert (not in Icon.tsx yet). */
function AlertCircle() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4" />
      <path d="M12 16h.01" />
    </svg>
  );
}
