import { Controller, NotFoundException, Post } from '@nestjs/common';
import { UserId } from '../common/auth.decorators';
import { env } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { RemindersService } from './reminders.service';

/** Dev-only: send *your* digest now (ignores the 08:00 rule and the once-a-day dedupe). */
@Controller('dev')
export class DevController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reminders: RemindersService,
  ) {}

  @Post('digest')
  async digest(@UserId() userId: string) {
    if (env.NODE_ENV === 'production') throw new NotFoundException();
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const sent = await this.reminders.sendDigest(user, { dedupe: false });
    return { sent, note: sent ? 'Check Mailpit: http://localhost:8025' : 'Nothing past due, due today or upcoming' };
  }
}
