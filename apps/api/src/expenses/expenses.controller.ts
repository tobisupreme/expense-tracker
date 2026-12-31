import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ExpenseCreate, ExpenseListQuery, ExpenseUpdate, PayRequest, SkipRequest } from 'shared';
import type { z } from 'zod';
import { UserId } from '../common/auth.decorators';
import { ZodPipe } from '../common/zod.pipe';
import { ExpensesService } from './expenses.service';

const Id = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get()
  list(@UserId() userId: string, @Query(new ZodPipe(ExpenseListQuery)) q: z.output<typeof ExpenseListQuery>) {
    return this.expenses.list(userId, q);
  }

  @Post()
  create(@UserId() userId: string, @Body(new ZodPipe(ExpenseCreate)) body: z.output<typeof ExpenseCreate>) {
    return this.expenses.create(userId, body);
  }

  @Get(':id')
  get(@UserId() userId: string, @Param('id', Id) id: string) {
    return this.expenses.get(userId, id);
  }

  @Patch(':id')
  update(@UserId() userId: string, @Param('id', Id) id: string, @Body(new ZodPipe(ExpenseUpdate)) body: z.output<typeof ExpenseUpdate>) {
    return this.expenses.update(userId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@UserId() userId: string, @Param('id', Id) id: string) {
    return this.expenses.remove(userId, id);
  }

  @Post(':id/pay')
  @HttpCode(200)
  pay(@UserId() userId: string, @Param('id', Id) id: string, @Body(new ZodPipe(PayRequest)) body: z.output<typeof PayRequest>) {
    return this.expenses.pay(userId, id, body);
  }

  @Post(':id/skip')
  @HttpCode(200)
  skip(@UserId() userId: string, @Param('id', Id) id: string, @Body(new ZodPipe(SkipRequest)) body: z.output<typeof SkipRequest>) {
    return this.expenses.skip(userId, id, body);
  }
}
