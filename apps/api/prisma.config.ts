import { defineConfig } from 'prisma/config';

try {
  process.loadEnvFile(); // Node built-in; no dotenv needed
} catch {
  // no .env file (CI / production) — env comes from the environment
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL },
});
