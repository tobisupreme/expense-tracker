import { z } from 'zod';

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().url(),
  WEB_ORIGIN: z.string().url(),
  API_URL: z.string().url(),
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
