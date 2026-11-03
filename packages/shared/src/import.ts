import { z } from 'zod';
import { AmountMinor, Currency, ExpenseStatus, IntervalUnitSchema, IsoDate } from './expenses.js';

/** One importable expense. Category / payment method are names (created on commit if missing). */
export const ImportRow = z.object({
  kind: z.enum(['recurring', 'one_off']),
  name: z.string().trim().min(1).max(120),
  categoryName: z.string().trim().max(60).nullable(),
  provider: z.string().trim().max(120).nullable(),
  amountMinor: AmountMinor,
  currency: Currency,
  schedule: z.object({ unit: IntervalUnitSchema, count: z.number().int().min(1).max(1000) }).nullable(),
  nextDueDate: IsoDate.nullable(),
  autoRenew: z.boolean(),
  paymentMethodName: z.string().trim().max(60).nullable(),
  status: ExpenseStatus,
  notes: z.string().trim().max(2000).nullable(),
});
export type ImportRow = z.infer<typeof ImportRow>;

export const ImportPreviewRow = z.object({
  line: z.number(),
  data: ImportRow.partial(), // partial when the row has errors
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
  duplicateOf: z.string().nullable(), // existing expense id, or "file" for a repeat within the upload
  selected: z.boolean(),
});
export type ImportPreviewRow = z.infer<typeof ImportPreviewRow>;

export const ImportPreview = z.object({
  rows: z.array(ImportPreviewRow),
  skippedBlank: z.number(),
  newCategories: z.array(z.string()),
  newPaymentMethods: z.array(z.string()),
});
export type ImportPreview = z.infer<typeof ImportPreview>;

export const ImportPreviewRequest = z.object({ csv: z.string().max(1_000_000, 'File is larger than 1 MB') });
export const ImportCommitRequest = z.object({ rows: z.array(ImportRow).min(1).max(2000) });
