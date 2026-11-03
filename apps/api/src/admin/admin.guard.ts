import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { adminEmails } from '../config';
import type { AuthedRequest } from '../common/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';

/** Admins = verified accounts whose normalised email is in ADMIN_EMAILS (D8). Runs after the JWT guard. */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const { userId } = ctx.switchToHttp().getRequest<AuthedRequest>();
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (user?.emailVerifiedAt && adminEmails.has(user.emailNormalized)) return true;
    throw new ForbiddenException();
  }
}
