import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PinoLogger } from 'nestjs-pino';
import argon2 from 'argon2';
import type { CookieOptions, Response } from 'express';
import { normalizeEmail, todayIn, type AuthResponse, type LoginRequest, type RegisterRequest, type User } from 'shared';
import { adminEmails, env } from '../config';
import { emailHash, maskEmail } from '../common/diag';
import { EmailPolicyService } from '../email-policy/email-policy.service';
import type { User as DbUser } from '../generated/prisma/client';
import { MailService } from '../mail/mail.service';
import * as templates from '../mail/templates';
import { PrismaService } from '../prisma/prisma.service';
import { createUserWithDefaults } from '../users/users';
import { sharedDomain } from './shared-domain';
import { hashToken, newToken } from './tokens';

export const REFRESH_COOKIE = 'rt';
const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
const VERIFY_TTL_MS = 24 * 3600 * 1000;
const RESET_TTL_MS = 3600 * 1000;
// ponytail: a just-rotated refresh token stays valid this long, so two tabs refreshing at once
// don't trip reuse detection and log the user out everywhere.
const ROTATION_GRACE_MS = 30 * 1000;

export const refreshCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/v1/auth',
  domain: env.COOKIE_DOMAIN,
};

/**
 * Not a credential: a readable "1" the marketing site checks to show "Dashboard" instead of
 * "Sign in". Lives on the site's domain so both the site and the app's subdomains can see it.
 */
const SIGNED_IN_COOKIE = 'signed_in';
const signedInCookieOptions: CookieOptions = {
  secure: env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
  // The API can only set a cookie on its own domain or a parent of it, so the hint goes on the
  // domain the site and API share. Locally that's none: host-only cookies are shared across ports.
  domain: sharedDomain(env.SITE_URL, env.API_URL),
};

export function clearSessionCookies(res: Response) {
  res.clearCookie(REFRESH_COOKIE, refreshCookieOptions);
  res.clearCookie(SIGNED_IN_COOKIE, signedInCookieOptions);
}

export function toUserDto(u: DbUser): User {
  return {
    id: u.id,
    email: u.email,
    emailVerified: !!u.emailVerifiedAt,
    name: u.name,
    timezone: u.timezone,
    leadDays: u.leadDays,
    digestEnabled: u.digestEnabled,
    dashboardRange: u.dashboardRange,
    hasPassword: !!u.passwordHash,
    isAdmin: !!u.emailVerifiedAt && adminEmails.has(u.emailNormalized),
  };
}

/** Why a refresh token can't be used (audit reason), or null if it can. */
function refreshFailure(row: { revokedAt: Date | null; expiresAt: Date } | null) {
  if (!row) return 'unknown_token';
  if (row.revokedAt) return 'revoked_token';
  if (row.expiresAt < new Date()) return 'expired_token';
  return null;
}

/** Why a login failed, for the audit log. */
function loginFailure(user: { passwordHash: string | null } | null) {
  if (!user) return 'unknown_email';
  if (!user.passwordHash) return 'no_password_google_account';
  return 'wrong_password';
}

/** Why an emailed link's token can't be used (audit reason), or null if it can. */
function emailTokenFailure(row: { purpose: string; usedAt: Date | null; expiresAt: Date } | null, purpose: 'verify' | 'reset') {
  if (!row) return 'unknown_token';
  if (row.purpose !== purpose) return 'wrong_token_type';
  if (row.usedAt) return 'already_used';
  if (row.expiresAt < new Date()) return 'expired';
  return null;
}

@Injectable()
export class AuthService {
  private dummyHash?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly mail: MailService,
    private readonly emailPolicy: EmailPolicyService,
    private readonly log: PinoLogger,
  ) {}

  /**
   * Puts the outcome of an auth action on this request's log line. The client only ever sees a
   * generic message; the real reason lives here, so on-call can answer "why couldn't I sign in?".
   */
  private audit(action: string, outcome: 'success' | 'failure', fields: Record<string, unknown> = {}) {
    this.log.assign({ auth: { action, outcome, ...fields } });
  }

  private who(email: string) {
    return { email: maskEmail(email), emailHash: emailHash(email, env.JWT_SECRET) };
  }

  // ---------- sessions ----------

  /** Issue a refresh cookie + access token, and record today's activity (DAU/WAU/MAU). */
  async startSession(user: DbUser, res: Response): Promise<AuthResponse> {
    const token = newToken();
    await this.prisma.refreshToken.create({
      data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
    });
    res.cookie(REFRESH_COOKIE, token, { ...refreshCookieOptions, maxAge: REFRESH_TTL_MS });
    res.cookie(SIGNED_IN_COOKIE, '1', { ...signedInCookieOptions, maxAge: REFRESH_TTL_MS });
    await this.prisma.userActivity.upsert({
      where: { userId_day: { userId: user.id, day: new Date(todayIn(user.timezone)) } },
      create: { userId: user.id, day: new Date(todayIn(user.timezone)) },
      update: {},
    });
    return { accessToken: await this.jwt.signAsync({ sub: user.id }), user: toUserDto(user) };
  }

  async refresh(token: string | undefined, res: Response): Promise<AuthResponse> {
    if (!token) {
      clearSessionCookies(res); // no session, so drop a stale "signed in" hint too
      this.audit('refresh', 'failure', { reason: 'no_session_cookie' }); // normal for a signed-out visitor
      throw new UnauthorizedException();
    }
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    const reason = refreshFailure(row);
    if (reason) {
      clearSessionCookies(res);
      this.audit('refresh', 'failure', { reason, userId: row?.userId });
      throw new UnauthorizedException();
    }

    if (row!.rotatedAt && Date.now() - row!.rotatedAt.getTime() > ROTATION_GRACE_MS) {
      // A rotated token came back long after rotation: assume it was stolen. Kill every session.
      await this.revokeAll(row!.userId);
      clearSessionCookies(res);
      this.audit('refresh', 'failure', { reason: 'reuse_detected', userId: row!.userId });
      this.log.warn({ userId: row!.userId }, 'refresh token reuse detected: all sessions revoked');
      throw new UnauthorizedException();
    }
    if (!row!.rotatedAt) {
      await this.prisma.refreshToken.update({ where: { id: row!.id }, data: { rotatedAt: new Date() } });
    }
    this.audit('refresh', 'success', { userId: row!.userId, ...(row!.rotatedAt && { note: 'within_rotation_grace' }) });
    return this.startSession(row!.user, res);
  }

  async logout(token: string | undefined, res: Response): Promise<void> {
    if (token) {
      await this.prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(token), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    clearSessionCookies(res);
  }

  revokeAll(userId: string) {
    return this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  // ---------- email + password ----------

  async register(dto: RegisterRequest, res: Response): Promise<AuthResponse> {
    this.audit('register', 'failure', this.who(dto.email)); // overwritten on success
    const emailNormalized = this.normalizeOrThrow(dto.email);
    await this.emailPolicy.assertAllowedForSignup(dto.email);
    if (await this.prisma.user.findUnique({ where: { emailNormalized } })) {
      this.audit('register', 'failure', { ...this.who(dto.email), reason: 'email_taken' });
      throw new ConflictException('Email already registered');
    }
    const user = await createUserWithDefaults(this.prisma, {
      email: dto.email,
      emailNormalized,
      name: dto.name,
      timezone: dto.timezone,
      passwordHash: await argon2.hash(dto.password),
    })
      .catch((err: { code?: string }) => {
        if (err.code === 'P2002') throw new ConflictException('Email already registered'); // signup race
        throw err;
      });
    await this.sendVerification(user);
    this.audit('register', 'success', { ...this.who(dto.email), userId: user.id });
    return this.startSession(user, res);
  }

  async login(dto: LoginRequest, res: Response): Promise<AuthResponse> {
    const emailNormalized = normalizeEmail(dto.email);
    const user = emailNormalized ? await this.prisma.user.findUnique({ where: { emailNormalized } }) : null;
    // Always run one argon2 verify so response time doesn't reveal whether the account exists.
    this.dummyHash ??= argon2.hash('timing-equaliser');
    const ok = await argon2.verify(user?.passwordHash ?? (await this.dummyHash), dto.password);
    if (!user?.passwordHash || !ok) {
      const reason = loginFailure(user);
      this.audit('login', 'failure', { ...this.who(dto.email), reason, userId: user?.id });
      throw new UnauthorizedException('Invalid email or password');
    }
    this.audit('login', 'success', { ...this.who(dto.email), userId: user.id });
    return this.startSession(user, res);
  }

  async sendVerification(user: DbUser): Promise<void> {
    if (user.emailVerifiedAt) return;
    const token = await this.createEmailToken(user.id, 'verify', VERIFY_TTL_MS);
    await this.mail.sendQuietly(templates.verifyEmail(user.email, user.name, token));
  }

  async verifyEmail(token: string): Promise<void> {
    const row = await this.consumeEmailToken(token, 'verify');
    await this.prisma.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: new Date() } });
    this.audit('verify_email', 'success', { userId: row.userId });
  }

  /** Always succeeds from the caller's view, so it can't be used to discover accounts. */
  async forgotPassword(email: string): Promise<void> {
    const emailNormalized = normalizeEmail(email);
    const user = emailNormalized ? await this.prisma.user.findUnique({ where: { emailNormalized } }) : null;
    this.audit('forgot_password', 'success', { ...this.who(email), accountFound: !!user, userId: user?.id });
    if (!user) return;
    const token = await this.createEmailToken(user.id, 'reset', RESET_TTL_MS);
    await this.mail.sendQuietly(templates.resetPassword(user.email, user.name, token));
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const row = await this.consumeEmailToken(token, 'reset');
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: row.userId },
        // Receiving the reset email proves ownership, so the address is verified too.
        data: { passwordHash: await argon2.hash(password), emailVerifiedAt: row.user.emailVerifiedAt ?? new Date() },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: row.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    this.audit('reset_password', 'success', { userId: row.userId });
  }

  // ---------- helpers ----------

  normalizeOrThrow(email: string): string {
    const n = normalizeEmail(email);
    if (!n) throw new BadRequestException([{ path: 'email', message: 'Invalid email address' }]);
    return n;
  }

  private async createEmailToken(userId: string, purpose: 'verify' | 'reset', ttlMs: number) {
    const token = newToken();
    await this.prisma.emailToken.create({
      data: { userId, purpose, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + ttlMs) },
    });
    return token;
  }

  private async consumeEmailToken(token: string, purpose: 'verify' | 'reset') {
    const row = await this.prisma.emailToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    const reason = emailTokenFailure(row, purpose);
    if (reason) {
      this.audit(purpose === 'verify' ? 'verify_email' : 'reset_password', 'failure', { reason, userId: row?.userId });
      throw new BadRequestException('This link is invalid or has expired');
    }
    // Conditional update makes the token single-use even under concurrent requests.
    const { count } = await this.prisma.emailToken.updateMany({
      where: { id: row!.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (count === 0) throw new BadRequestException('This link is invalid or has expired');
    return row!;
  }
}
