import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { normalizeEmail, Timezone } from 'shared';
import { env } from '../config';
import { EmailPolicyService } from '../email-policy/email-policy.service';
import { PrismaService } from '../prisma/prisma.service';
import { createUserWithDefaults } from '../users/users';
import { AuthService } from './auth.service';
import { newToken } from './tokens';

// ponytail: hand-rolled OAuth code flow (3 HTTP calls) instead of passport, which needs
// server sessions for the `state` check. State lives in a short-lived httpOnly cookie instead.
const STATE_COOKIE = 'g_state';
const stateCookie: CookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'lax', // must survive the top-level redirect back from Google
  path: '/v1/auth/google',
  maxAge: 10 * 60 * 1000,
};
const redirectUri = `${env.API_URL}/v1/auth/google/callback`;

type GoogleUser = { sub: string; email: string; email_verified: boolean; name?: string };

/** The state and timezone set when sign-in started; empty if the cookie is missing or unreadable. */
function savedState(req: Request): { state?: string; tz?: string } {
  try {
    return JSON.parse((req.cookies as Record<string, string>)[STATE_COOKIE] ?? '{}');
  } catch {
    return {}; // treated as missing
  }
}

@Injectable()
export class GoogleService {
  private readonly log = new Logger(GoogleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly emailPolicy: EmailPolicyService,
    private readonly pino: PinoLogger,
  ) {}

  start(timezone: string | undefined, res: Response): void {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      throw new ServiceUnavailableException("Google sign-in isn't configured");
    }
    const state = newToken();
    // Carry the browser's timezone through the round trip so new Google users get the right one.
    const tz = Timezone.safeParse(timezone).success ? timezone! : 'UTC';
    res.cookie(STATE_COOKIE, JSON.stringify({ state, tz }), stateCookie);
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    }).toString();
    res.redirect(url.toString());
  }

  async callback(req: Request, res: Response): Promise<void> {
    const fail = (message: string, reason: string) => {
      this.pino.assign({ auth: { action: 'google_callback', outcome: 'failure', reason } });
      res.clearCookie(STATE_COOKIE, stateCookie);
      res.redirect(`${env.WEB_ORIGIN}/login?error=${encodeURIComponent(message)}`);
    };
    const saved = savedState(req);
    const { code, state, error } = req.query as Record<string, string | undefined>;
    if (error) return fail('Google sign-in was cancelled', `google_error:${error}`);
    if (!code || !state || state !== saved.state) return fail('Sign-in expired, please try again', !saved.state ? 'state_cookie_missing' : 'state_mismatch');

    let profile: GoogleUser;
    try {
      profile = await this.fetchProfile(code);
    } catch (err) {
      this.log.error(`Google exchange failed: ${(err as Error).message}`);
      return fail('Google sign-in failed, please try again', 'token_exchange_failed');
    }
    if (!profile.email_verified) return fail('Your Google email address is not verified', 'google_email_unverified');
    const emailNormalized = normalizeEmail(profile.email);
    if (!emailNormalized) return fail('Google returned an unusable email address', 'unusable_email');

    const user =
      (await this.prisma.user.findUnique({ where: { googleSub: profile.sub } })) ??
      (await this.linkOrCreate(profile, emailNormalized, saved.tz));
    if (!user) return fail("Disposable email addresses aren't allowed", 'disposable_email');

    res.clearCookie(STATE_COOKIE, stateCookie);
    this.pino.assign({ auth: { action: 'google_callback', outcome: 'success', userId: user.id } });
    await this.auth.startSession(user, res); // sets the refresh cookie; the SPA calls /auth/refresh next
    res.redirect(`${env.WEB_ORIGIN}/auth/callback`);
  }

  /** A first Google sign-in: link the account with this email, or create one. Null: the address isn't allowed. */
  private async linkOrCreate(profile: GoogleUser, emailNormalized: string, timezone: string | undefined) {
    const existing = await this.prisma.user.findUnique({ where: { emailNormalized } });
    if (existing) {
      // Link (D7). If the existing account was never verified, someone else may have registered
      // this address with a password first ("pre-account takeover"): Google just proved who owns
      // the inbox, so drop that password and end its sessions.
      const verified = !!existing.emailVerifiedAt;
      const user = await this.prisma.user.update({
        where: { id: existing.id },
        data: {
          googleSub: profile.sub,
          emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
          ...(verified ? {} : { passwordHash: null }),
        },
      });
      if (!verified) await this.auth.revokeAll(user.id);
      return user;
    }
    try {
      await this.emailPolicy.assertAllowedForSignup(profile.email);
    } catch {
      return null;
    }
    return createUserWithDefaults(this.prisma, {
      email: profile.email,
      emailNormalized,
      emailVerifiedAt: new Date(),
      googleSub: profile.sub,
      name: profile.name ?? profile.email.split('@')[0],
      timezone: timezone ?? 'UTC',
    });
  }

  private async fetchProfile(code: string): Promise<GoogleUser> {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID!,
        client_secret: env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!tokenRes.ok) throw new Error(`token endpoint ${tokenRes.status}`);
    const { access_token } = (await tokenRes.json()) as { access_token: string };
    // Userinfo over TLS from Google is authoritative, so we skip verifying the id_token signature ourselves.
    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${access_token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!infoRes.ok) throw new Error(`userinfo ${infoRes.status}`);
    return (await infoRes.json()) as GoogleUser;
  }
}
