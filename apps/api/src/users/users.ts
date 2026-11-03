import { DEFAULT_CATEGORIES, DEFAULT_PAYMENT_METHODS, todayIn } from 'shared';
import type { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

/** Every new account (password or Google) starts with the default categories and payment methods. */
export function createUserWithDefaults(prisma: PrismaService, data: Prisma.UserCreateInput) {
  return prisma.user.create({
    data: {
      ...data,
      categories: { create: DEFAULT_CATEGORIES.map((name) => ({ name })) },
      paymentMethods: { create: DEFAULT_PAYMENT_METHODS.map((name) => ({ name })) },
    },
  });
}

/** The user's local calendar date: "today" for due/past-due decisions. */
export async function userToday(prisma: PrismaService, userId: string): Promise<string> {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { timezone: true } });
  return todayIn(u.timezone);
}
