import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api } from '../api';
import { useAuth } from '../auth';
import { AuthLayout } from '../components/AuthLayout';
import { Alert } from '../components/ui';

/** Landing route after Google OAuth: the API already set the refresh cookie. */
export function AuthCallback() {
  const { restore } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    restore().then((u) => navigate(u ? '/' : '/login?error=Sign-in%20failed', { replace: true }));
  }, [restore, navigate]);
  return <p className="p-8 text-center text-stone-600">Signing you in…</p>;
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
      {state === 'pending' && <p className="text-stone-600">Checking your link…</p>}
      {state === 'ok' && (
        <Alert tone="success">
          Email verified. You'll now get reminder emails. <Link className="underline" to="/">Go to dashboard</Link>
        </Alert>
      )}
      {state === 'error' && <Alert>This link is invalid or has expired. Sign in and use "Resend" to get a new one.</Alert>}
    </AuthLayout>
  );
}
