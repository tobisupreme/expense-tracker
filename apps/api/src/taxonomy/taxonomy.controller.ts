import { Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { NamedItemCreate, NamedItemRequest, type NamedItem } from 'shared';
import { UserId } from '../common/auth.decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

const Id = new ParseUUIDPipe({ errorHttpStatusCode: 404 });
type Body = { name: string };
// Prisma delegates for the two lookup tables have the same shape; this is the part we use.
type Delegate = {
  findMany(a: object): Promise<NamedItem[]>;
  findFirst(a: object): Promise<NamedItem | null>;
  create(a: object): Promise<NamedItem>;
  update(a: object): Promise<NamedItem>;
  delete(a: object): Promise<unknown>;
};

/** Shared CRUD for categories and payment methods (same shape, same rules). */
abstract class NamedItemsController {
  constructor(protected readonly prisma: PrismaService) {}
  protected abstract get table(): Delegate;
  protected abstract onDelete(userId: string, id: string): Promise<void>;

  @Get()
  list(@UserId() userId: string) {
    return this.table.findMany({ where: { userId }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  }

  @Post()
  /**
   * Idempotent when the client sends an id: a retry of a create that already landed returns that row.
   * ponytail: two retries racing past the lookup hit the unique index (500); the client retries and finds it.
   */
  async create(@UserId() userId: string, @Body(new ZodPipe(NamedItemCreate)) body: Body & { id?: string }) {
    if (body.id) {
      const existing = (await this.table.findFirst({ where: { id: body.id }, select: { id: true, name: true, userId: true } })) as
        | (NamedItem & { userId: string })
        | null;
      if (existing?.userId === userId) return { id: existing.id, name: existing.name };
      if (existing) throw new ConflictException('That id is taken');
    }
    await this.assertUnique(userId, body.name);
    return this.table.create({ data: { userId, name: body.name, ...(body.id && { id: body.id }) }, select: { id: true, name: true } });
  }

  @Patch(':id')
  async rename(@UserId() userId: string, @Param('id', Id) id: string, @Body(new ZodPipe(NamedItemRequest)) body: Body) {
    await this.find(userId, id);
    await this.assertUnique(userId, body.name, id);
    return this.table.update({ where: { id }, data: { name: body.name }, select: { id: true, name: true } });
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@UserId() userId: string, @Param('id', Id) id: string) {
    await this.find(userId, id);
    await this.onDelete(userId, id);
    await this.table.delete({ where: { id } });
  }

  private async find(userId: string, id: string) {
    const row = await this.table.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException();
    return row;
  }

  private async assertUnique(userId: string, name: string, exceptId?: string) {
    const clash = await this.table.findFirst({
      where: { userId, name: { equals: name, mode: 'insensitive' }, ...(exceptId && { NOT: { id: exceptId } }) },
    });
    if (clash) throw new ConflictException([{ path: 'name', message: `"${clash.name}" already exists` }]);
  }
}

@Controller('categories')
export class CategoriesController extends NamedItemsController {
  // Explicit constructor: Nest reads DI metadata per class, and an inherited constructor emits none.
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected get table() {
    return this.prisma.category as unknown as Delegate;
  }

  /** Expenses in a deleted category move to "Other" (created if missing); deleting "Other" itself uncategorises them. */
  protected async onDelete(userId: string, id: string) {
    const deleting = await this.prisma.category.findUniqueOrThrow({ where: { id } });
    if (deleting.name.toLowerCase() === 'other') return; // FK is ON DELETE SET NULL
    const other =
      (await this.prisma.category.findFirst({ where: { userId, name: { equals: 'Other', mode: 'insensitive' } } })) ??
      (await this.prisma.category.create({ data: { userId, name: 'Other' } }));
    await this.prisma.expense.updateMany({ where: { userId, categoryId: id }, data: { categoryId: other.id } });
  }
}

@Controller('payment-methods')
export class PaymentMethodsController extends NamedItemsController {
  // Explicit constructor: Nest reads DI metadata per class, and an inherited constructor emits none.
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected get table() {
    return this.prisma.paymentMethod as unknown as Delegate;
  }

  protected async onDelete() {
    // FK is ON DELETE SET NULL: expenses keep everything but the method.
  }
}
