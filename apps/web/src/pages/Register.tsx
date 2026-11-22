import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import type { AuthResponse } from 'shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { AuthLayout } from '../components/AuthLayout';
import { GoogleButton } from '../components/GoogleButton';
import { Turnstile } from '../components/Turnstile';
import { Alert, Button, Field } from '../components/ui';
import { useSubmit } from '../useSubmit';
import { Divider, SUBMIT } from './Login';

export function Register() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [token, setToken] = useState<string | null>(null);
  const { pending, error, attempt, run, fields } = useSubmit();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      signIn(await api<AuthResponse>('/auth/register', { body: { ...form, timezone, turnstileToken: token } }));
      navigate('/');
    });
  };

  // Disposable-domain (422) and duplicate (409) errors belong on the email field.
  const emailError = fields.email ?? (error && [409, 422].includes(error.status) ? error.message : undefined);

  return (
    <AuthLayout
      title="Create your account"
      sub="Add your bills once and see what’s due, what you missed and what’s coming."
      footer={<>Already have an account? <Link className="font-semibold text-blue-text hover:underline" to="/login">Sign in</Link></>}
    >
      <form onSubmit={submit} className="space-y-[18px]" noValidate>
        {error && !emailError && <Alert>{error.message}</Alert>}
        <Field label="Name" autoComplete="name" required value={form.name} onChange={set('name')} error={fields.name} />
        <Field label="Email" type="email" autoComplete="email" required value={form.email} onChange={set('email')} error={emailError} />
        {fields.email && error?.requestId && <p className="-mt-3 text-[13px] text-muted">Ref: {error.requestId.slice(0, 8)}</p>}
        <Field label="Password" type="password" autoComplete="new-password" required minLength={10} value={form.password} onChange={set('password')} error={fields.password} hint="At least 10 characters" />
        <div className="pt-2.5">
          <Turnstile key={attempt} action="register" onToken={setToken} />
        </div>
        <Button type="submit" className={SUBMIT} disabled={pending || !token}>
          {pending ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <Divider />
      <GoogleButton />
    </AuthLayout>
  );
}
