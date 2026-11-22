import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api';
import { AuthLayout } from '../components/AuthLayout';
import { Turnstile } from '../components/Turnstile';
import { Alert, Button, Field } from '../components/ui';
import { useSubmit } from '../useSubmit';
import { SUBMIT } from './Login';

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const { pending, error, attempt, run, fields } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api('/auth/forgot-password', { body: { email, turnstileToken: token } });
      setSent(true);
    });
  };

  return (
    <AuthLayout
      title="Reset your password"
      sub="Enter the email you signed up with and we’ll send you a link to choose a new password. The link expires in 1 hour."
      footer={<Link className="font-semibold text-blue-text hover:underline" to="/login">Back to sign in</Link>}
    >
      {sent ? (
        <Alert tone="success">If an account exists for {email}, a reset link is on its way. It expires in 1 hour.</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-[18px]" noValidate>
          {error && <Alert>{error.message}</Alert>}
          <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
          <div className="pt-2.5">
            <Turnstile key={attempt} action="forgot-password" onToken={setToken} />
          </div>
          <Button type="submit" className={SUBMIT} disabled={pending || !token}>
            {pending ? 'Sending…' : 'Send reset link'}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const { pending, error, run, fields } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api('/auth/reset-password', { body: { token: params.get('token') ?? '', password } });
      setDone(true);
    });
  };

  return (
    <AuthLayout title="Choose a new password" sub="Once it’s saved you’ll be signed out everywhere, so sign in again with the new one.">
      {done ? (
        <Alert tone="success">
          Password updated. You've been signed out everywhere. <Link className="font-semibold underline" to="/login">Sign in</Link>
        </Alert>
      ) : (
        <form onSubmit={submit} className="space-y-[18px]" noValidate>
          {error && <Alert>{error.message}</Alert>}
          <Field label="New password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={fields.password} hint="At least 10 characters" />
          <Button type="submit" className={SUBMIT} disabled={pending}>
            {pending ? 'Saving…' : 'Set password'}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
