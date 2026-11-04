import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import { env } from '../config';
import { emailHash, maskEmail, withDiagnostics } from './diag';

/** Validates a request part against a shared Zod schema (single source of truth for the API contract). */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value ?? {}); // no body at all = empty object (optional-body endpoints)
    if (result.success) return result.data;
    const issues = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    // For the logs: which rule failed (never the submitted values), plus a masked email so on-call can
    // tell a typo from a wrongly rejected address and find the customer by hash.
    const email = (value as { email?: unknown } | undefined)?.email;
    throw withDiagnostics(new BadRequestException(issues), {
      validation: result.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code, message: i.message })),
      ...(email !== undefined && { email: maskEmail(email), emailHash: emailHash(email, env.JWT_SECRET) }),
    });
  }
}
