import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { AuthResponse } from 'shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { AuthLayout } from '../components/AuthLayout';
import { GoogleButton } from '../components/GoogleButton';
import { Turnstile } from '../components/Turnstile';
import { Alert, Button, Field } from '../components/ui';
import { useSubmit } from '../useSubmit';

export function Login() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const { pending, error, attempt, run, fields } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      signIn(await api<AuthResponse>('/auth/login', { body: { email, password, turnstileToken: token } }));
      navigate('/');
    });
  };

  return (
    <AuthLayout
      title="Sign in"
      sub="Welcome back. Your bills are where you left them."
      footer={<>New here? <Link className="font-semibold text-blue-text hover:underline" to="/register">Create an account</Link></>}
    >
      <form onSubmit={submit} className="space-y-[18px]" noValidate>
        {params.get('error') && !error && <Alert>{params.get('error')}</Alert>}
        {error && <Alert>{error.message}</Alert>}
        <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
        {/* "Forgot password?" sits in the label row; it follows the input in the DOM so tab order stays email, password, link. */}
        <div className="relative">
          <Field label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={fields.password} />
          <Link to="/forgot-password" className="absolute top-0 right-0 text-sm font-semibold text-blue-text hover:underline">Forgot password?</Link>
        </div>
        <div className="pt-2.5">
          <Turnstile key={attempt} action="login" onToken={setToken} />
        </div>
        <Button type="submit" className={SUBMIT} disabled={pending || !token}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <Divider />
      <GoogleButton />
    </AuthLayout>
  );
}

/** Full-width, slightly taller primary submit used on every signed-out form. */
export const SUBMIT = 'h-12 w-full text-base!';

export function Divider() {
  return (
    <div className="my-4 flex items-center gap-3 text-[13px] text-muted">
      <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
    </div>
  );
}
