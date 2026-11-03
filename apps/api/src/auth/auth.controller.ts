import { Body, Controller, Get, HttpCode, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  ForgotPasswordRequest,
  LoginRequest,
  RegisterRequest,
  ResetPasswordRequest,
  TokenRequest,
} from 'shared';
import { Public, UserId } from '../common/auth.decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { Turnstile } from '../turnstile/turnstile.guard';
import { AuthService, REFRESH_COOKIE } from './auth.service';
import { GoogleService } from './google.service';

const cookie = (req: Request) => (req.cookies as Record<string, string | undefined>)[REFRESH_COOKIE];

// ThrottlerGuard runs before the per-route Turnstile guard: 10 req/min/IP on every /auth route.
@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly google: GoogleService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Post('register')
  @Turnstile('register')
  register(@Body(new ZodPipe(RegisterRequest)) body: RegisterRequest, @Res({ passthrough: true }) res: Response) {
    return this.auth.register(body, res);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  @Turnstile('login')
  login(@Body(new ZodPipe(LoginRequest)) body: LoginRequest, @Res({ passthrough: true }) res: Response) {
    return this.auth.login(body, res);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.refresh(cookie(req), res);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.logout(cookie(req), res);
  }

  @Public()
  @Post('verify-email')
  @HttpCode(204)
  verifyEmail(@Body(new ZodPipe(TokenRequest)) body: { token: string }) {
    return this.auth.verifyEmail(body.token);
  }

  @Post('resend-verification')
  @HttpCode(204)
  @Turnstile('resend-verification')
  async resendVerification(@UserId() userId: string) {
    await this.auth.sendVerification(await this.prisma.user.findUniqueOrThrow({ where: { id: userId } }));
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(204)
  @Turnstile('forgot-password')
  forgotPassword(@Body(new ZodPipe(ForgotPasswordRequest)) body: { email: string }) {
    return this.auth.forgotPassword(body.email);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(204)
  resetPassword(@Body(new ZodPipe(ResetPasswordRequest)) body: { token: string; password: string }) {
    return this.auth.resetPassword(body.token, body.password);
  }

  @Public()
  @Get('google')
  googleStart(@Query('tz') tz: string | undefined, @Res() res: Response) {
    this.google.start(tz, res);
  }

  @Public()
  @Get('google/callback')
  googleCallback(@Req() req: Request, @Res() res: Response) {
    return this.google.callback(req, res);
  }
}
