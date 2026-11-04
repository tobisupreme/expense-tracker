/**
 * On-call helper: turn a customer's email into the `emailHash` that appears in the logs.
 *
 *   dev:        pnpm --filter api email-hash customer@example.com
 *   production: docker compose -f docker-compose.prod.yml exec api node dist/cli/email-hash.js customer@example.com
 *
 * Uses JWT_SECRET from the environment, so it must run where the API runs (the hash is keyed).
 */
import { emailHash } from '../common/diag';

try {
  process.loadEnvFile();
} catch {
  // production: env comes from the container
}
const [email] = process.argv.slice(2);
const secret = process.env.JWT_SECRET;
if (!email || !secret) {
  console.error('usage: email-hash <email>   (needs JWT_SECRET in the environment)');
  process.exit(2);
}
console.log(emailHash(email, secret));
