import { z } from 'zod';
import { normalizeEmail } from 'shared';

const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined); // treat KEY= (empty) as unset

const Env = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3000),
    DATABASE_URL: z.url(),
    WEB_ORIGIN: z.url(),
    API_URL: z.url(),
    SITE_URL: z.url().default('http://localhost:4321'),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    COOKIE_DOMAIN: optional,
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,
    SMTP_HOST: z.string().default('localhost'),
    SMTP_PORT: z.coerce.number().int().default(1025),
    SMTP_USER: optional,
    SMTP_PASS: optional,
    SMTP_SECURE: z.stringbool().default(false),
    MAIL_FROM: z.string().default('Expense Tracker <no-reply@localhost>'),
    TURNSTILE_SECRET_KEY: optional,
    ADMIN_EMAILS: z.string().default(''),
  })
  .superRefine((e, ctx) => {
    if (e.NODE_ENV === 'production' && !e.TURNSTILE_SECRET_KEY) {
      ctx.addIssue({ code: 'custom', path: ['TURNSTILE_SECRET_KEY'], message: 'Required in production' });
    }
  });

export type Env = z.infer<typeof Env>;

export function loadEnv(): Env {
  try {
    process.loadEnvFile();
  } catch {
    // no .env file; rely on the real environment
  }
  const parsed = Env.safeParse(process.env);
  if (!parsed.success) {
    // Fail fast at boot with every missing/invalid var listed.
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

export const env = loadEnv();

export const adminEmails = new Set(
  env.ADMIN_EMAILS.split(',')
    .map((e) => normalizeEmail(e))
    .filter((e): e is string => !!e),
);
