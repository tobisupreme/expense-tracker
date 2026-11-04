import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  SetMetadata,
  UseGuards,
  applyDecorators,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { env } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { verifyTurnstile } from './verify';

const ACTION = 'turnstileAction';
const expectedHostname = new URL(env.WEB_ORIGIN).hostname;
let warnedDisabled = false;

@Injectable()
export class TurnstileGuard implements CanActivate {
  private readonly log = new Logger('Turnstile');

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly pino: PinoLogger,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!env.TURNSTILE_SECRET_KEY) {
      // Only reachable outside production (config refuses to boot otherwise).
      if (!warnedDisabled) this.log.warn('TURNSTILE_SECRET_KEY unset: bot checks disabled');
      warnedDisabled = true;
      return true;
    }
    const req = ctx.switchToHttp().getRequest<Request>();
    const token = (req.body as { turnstileToken?: unknown } | undefined)?.turnstileToken;
    if (typeof token !== 'string' || !token) {
      this.pino.assign({ turnstile: { outcome: 'missing_token' } });
      throw new BadRequestException('Bot check required');
    }

    const action = this.reflector.get<string>(ACTION, ctx.getHandler());
    const { outcome, reason } = await verifyTurnstile({
      secret: env.TURNSTILE_SECRET_KEY,
      token,
      expectedAction: action,
      expectedHostname,
      remoteip: (req.headers['cf-connecting-ip'] as string | undefined) ?? req.ip,
    });

    this.pino.assign({ turnstile: { outcome, reason, action, ...(token === 'unavailable' && { clientReportedUnavailable: true }) } });
    if (outcome === 'pass') return true;
    await this.prisma.securityEvent.create({
      data: { kind: outcome === 'reject' ? 'turnstile_reject' : 'turnstile_fail_open' },
    });
    if (outcome === 'fail_open') {
      // ponytail: fail-opens are only logged + counted; alert on them once monitoring exists.
      this.log.warn(`fail-open on ${action}: ${reason}`);
      return true;
    }
    throw new ForbiddenException('Bot check failed');
  }
}

/** Protect a route with Turnstile; `action` must match the widget's action on the client. */
export const Turnstile = (action: string) => applyDecorators(SetMetadata(ACTION, action), UseGuards(TurnstileGuard));
