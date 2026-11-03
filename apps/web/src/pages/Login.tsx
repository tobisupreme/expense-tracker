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
    <AuthLayout title="Sign in" footer={<>New here? <Link className="font-medium text-brand-700 underline" to="/register">Create an account</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {params.get('error') && !error && <Alert>{params.get('error')}</Alert>}
        {error && <Alert>{error.message}</Alert>}
        <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
        <Field label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={fields.password} />
        <div className="text-right text-sm">
          <Link to="/forgot-password" className="text-brand-700 underline">Forgot password?</Link>
        </div>
        <Turnstile key={attempt} action="login" onToken={setToken} />
        <Button type="submit" className="w-full" disabled={pending || !token}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <Divider />
      <GoogleButton />
    </AuthLayout>
  );
}

export function Divider() {
  return (
    <div className="my-5 flex items-center gap-3 text-xs text-stone-500">
      <span className="h-px flex-1 bg-stone-200" /> or <span className="h-px flex-1 bg-stone-200" />
    </div>
  );
}
