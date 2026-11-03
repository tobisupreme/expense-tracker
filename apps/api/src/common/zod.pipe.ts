import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/** Validates a request part against a shared Zod schema (single source of truth for the API contract). */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value ?? {}); // no body at all = empty object (optional-body endpoints)
    if (result.success) return result.data;
    throw new BadRequestException(
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
}
