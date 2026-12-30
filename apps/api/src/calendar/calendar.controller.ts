import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { addDays, IsoDate } from 'shared';
import { hashToken, newToken } from '../auth/tokens';
import { Public, UserId } from '../common/auth.decorators';
import { env } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { CalendarService } from './calendar.service';

/** Rate-limit the public feed per token (calendar apps share IPs), not per IP. */
@Injectable()
class FeedThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Request): Promise<string> {
    return Promise.resolve(`feed:${req.params.token}`);
  }
}

@Controller('calendar')
export class CalendarController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calendar: CalendarService,
  ) {}

  @Get('events')
  events(@UserId() userId: string, @Query('from') from: string, @Query('to') to: string) {
    if (!IsoDate.safeParse(from).success || !IsoDate.safeParse(to).success || to < from) {
      throw new BadRequestException('from and to must be YYYY-MM-DD with from <= to');
    }
    if (addDays(from, 400) < to) throw new BadRequestException('Range can be at most 400 days');
    return this.calendar.events(userId, from, to);
  }

  @Get('feed')
  async feedStatus(@UserId() userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { calendarTokenHash: true } });
    return { enabled: !!u.calendarTokenHash };
  }

  /** Creates or replaces the token. The URL is only ever shown in this response (we store the hash). */
  @Post('feed')
  async enableFeed(@UserId() userId: string) {
    const token = newToken();
    await this.prisma.user.update({ where: { id: userId }, data: { calendarTokenHash: hashToken(token) } });
    return { url: `${env.API_URL}/v1/calendar/feed/${token}.ics` };
  }

  @Delete('feed')
  @HttpCode(204)
  async disableFeed(@UserId() userId: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { calendarTokenHash: null } });
  }

  @Public()
  @Get('feed/:token.ics')
  @UseGuards(FeedThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 3_600_000 } })
  async feed(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    const user = await this.prisma.user.findUnique({
      where: { calendarTokenHash: hashToken(token) },
      select: { id: true, timezone: true },
    });
    if (!user) throw new NotFoundException();
    // Set only on success, so a 404 stays a normal JSON error response.
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=900');
    return this.calendar.feed(user.id, user.timezone);
  }
}
