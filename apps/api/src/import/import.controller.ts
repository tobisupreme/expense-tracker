import { BadRequestException, Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ImportCommitRequest, ImportPreviewRequest, type ImportPreview, type ImportRow } from 'shared';
import { UserId } from '../common/auth.decorators';
import { toDbDate } from '../common/dates';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { parseImportCsv } from './parse';

const key = (name: string, amountMinor?: number, currency?: string) => `${name.trim().toLowerCase()}|${amountMinor}|${currency}`;
const lower = (s: string) => s.trim().toLowerCase();

@Controller('import')
export class ImportController {
  constructor(private readonly prisma: PrismaService) {}

  /** Parse + validate + flag duplicates. Writes nothing. */
  @Post('preview')
  @HttpCode(200)
  async preview(@UserId() userId: string, @Body(new ZodPipe(ImportPreviewRequest)) body: { csv: string }): Promise<ImportPreview> {
    const parsed = parseImportCsv(body.csv);
    if (parsed.headerError) throw new BadRequestException(parsed.headerError);

    const [existing, categories, methods] = await Promise.all([
      this.prisma.expense.findMany({
        where: { userId, status: { not: 'cancelled' } },
        select: { id: true, name: true, amountMinor: true, currency: true },
      }),
      this.prisma.category.findMany({ where: { userId }, select: { name: true } }),
      this.prisma.paymentMethod.findMany({ where: { userId }, select: { name: true } }),
    ]);
    // ponytail: exact name + amount + currency match; fuzzy matching is out of scope.
    const existingByKey = new Map(existing.map((e) => [key(e.name, Number(e.amountMinor), e.currency), e]));
    const seenInFile = new Set<string>();

    const rows = parsed.rows.map((r) => {
      const k = key(r.data.name ?? '', r.data.amountMinor, r.data.currency);
      const match = existingByKey.get(k);
      const dupInFile = seenInFile.has(k);
      seenInFile.add(k);
      const warnings = [...r.warnings];
      if (match) warnings.push(`Possible duplicate of "${match.name}"`);
      else if (dupInFile) warnings.push('Possible duplicate of an earlier row in this file');
      const duplicateOf = match?.id ?? (dupInFile ? 'file' : null);
      return { ...r, warnings, duplicateOf, selected: r.errors.length === 0 && !duplicateOf };
    });

    const missing = (have: { name: string }[], wanted: (string | null | undefined)[]) => {
      const known = new Set(have.map((h) => lower(h.name)));
      const out = new Map<string, string>();
      for (const w of wanted) if (w && !known.has(lower(w))) out.set(lower(w), w);
      return [...out.values()];
    };
    return {
      rows,
      skippedBlank: parsed.skippedBlank,
      newCategories: missing(categories, rows.map((r) => r.data.categoryName)),
      newPaymentMethods: missing(methods, rows.map((r) => r.data.paymentMethodName)),
    };
  }

  /** Create everything in one transaction: missing categories / payment methods, then the expenses. */
  @Post('commit')
  @HttpCode(200)
  async commit(@UserId() userId: string, @Body(new ZodPipe(ImportCommitRequest)) body: { rows: ImportRow[] }) {
    const created = await this.prisma.$transaction(async (tx) => {
      const resolve = async (table: 'category' | 'paymentMethod', names: (string | null)[]) => {
        const delegate = tx[table] as unknown as {
          findMany(a: object): Promise<{ id: string; name: string }[]>;
          create(a: object): Promise<{ id: string; name: string }>;
        };
        const ids = new Map((await delegate.findMany({ where: { userId } })).map((r) => [lower(r.name), r.id]));
        for (const n of names) {
          if (n && !ids.has(lower(n))) ids.set(lower(n), (await delegate.create({ data: { userId, name: n } })).id);
        }
        return (n: string | null) => (n ? ids.get(lower(n))! : null);
      };
      const categoryId = await resolve('category', body.rows.map((r) => r.categoryName));
      const methodId = await resolve('paymentMethod', body.rows.map((r) => r.paymentMethodName));

      const { count } = await tx.expense.createMany({
        data: body.rows.map((r) => {
          const recurring = r.kind === 'recurring' && r.schedule;
          const anchored = recurring && (r.schedule!.unit === 'month' || r.schedule!.unit === 'year');
          return {
            userId,
            kind: recurring ? 'recurring' : 'one_off',
            name: r.name,
            categoryId: categoryId(r.categoryName),
            provider: r.provider,
            amountMinor: BigInt(r.amountMinor),
            currency: r.currency,
            paymentMethodId: methodId(r.paymentMethodName),
            autoRenew: r.autoRenew,
            status: r.status,
            notes: r.notes,
            intervalUnit: recurring ? r.schedule!.unit : null,
            intervalCount: recurring ? r.schedule!.count : null,
            anchorDay: anchored && r.nextDueDate ? Number(r.nextDueDate.slice(8, 10)) : null,
            nextDueDate: r.nextDueDate ? toDbDate(r.nextDueDate) : null,
            source: 'import' as const,
          };
        }),
      });
      return count;
    });
    return { created };
  }
}
