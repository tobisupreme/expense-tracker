import { z } from 'zod';
import { DashboardRange } from './dashboard.js';
import { normalizeDomain } from './email.js';

const emailFormat = z.email();
/**
 * Validated on the punycode form of the domain, so internationalised domains (user@bücher.de)
 * pass exactly as normalizeEmail() treats them. The value itself is kept as typed.
 */
export const Email = z
  .string()
  .trim()
  .max(254)
  .refine((v) => {
    const at = v.lastIndexOf('@');
    const domain = at > 0 ? normalizeDomain(v.slice(at + 1)) : null;
    return !!domain && emailFormat.safeParse(`${v.slice(0, at)}@${domain}`).success;
  }, 'Invalid email address');
export const Password = z.string().min(10, 'Use at least 10 characters').max(200);
export const Timezone = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, 'Unknown timezone');
const TurnstileToken = z.string().min(1).max(4096);

export const RegisterRequest = z.object({
  email: Email,
  password: Password,
  name: z.string().trim().min(1).max(100),
  timezone: Timezone,
  turnstileToken: TurnstileToken,
});
export type RegisterRequest = z.infer<typeof RegisterRequest>;

export const LoginRequest = z.object({
  email: Email,
  password: z.string().min(1).max(200),
  turnstileToken: TurnstileToken,
});
export type LoginRequest = z.infer<typeof LoginRequest>;

export const ForgotPasswordRequest = z.object({ email: Email, turnstileToken: TurnstileToken });
export const ResendVerificationRequest = z.object({ turnstileToken: TurnstileToken });
export const TokenRequest = z.object({ token: z.string().min(1).max(200) });
export const ResetPasswordRequest = z.object({ token: z.string().min(1).max(200), password: Password });

export const User = z.object({
  id: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  name: z.string(),
  timezone: z.string(),
  leadDays: z.number().int(),
  digestEnabled: z.boolean(),
  dashboardRange: DashboardRange,
  hasPassword: z.boolean(),
  isAdmin: z.boolean(),
});
export type User = z.infer<typeof User>;

export const AuthResponse = z.object({ accessToken: z.string(), user: User });
export type AuthResponse = z.infer<typeof AuthResponse>;

export const UpdateMeRequest = z
  .object({
    name: z.string().trim().min(1).max(100),
    timezone: Timezone,
    leadDays: z.number().int().min(0).max(30),
    digestEnabled: z.boolean(),
    dashboardRange: DashboardRange,
  })
  .partial();
export type UpdateMeRequest = z.infer<typeof UpdateMeRequest>;

export const ChangePasswordRequest = z.object({
  currentPassword: z.string().max(200).optional(),
  newPassword: Password,
});
export const DeleteMeRequest = z.object({ confirm: z.literal('DELETE') });

// Admin (docs/spec/email-policy.md)
export const AppSettings = z.object({ allowDisposableEmails: z.boolean() });
export type AppSettings = z.infer<typeof AppSettings>;
export const DomainOverrideRequest = z.object({
  domain: z.string().trim().min(1).max(253),
  action: z.enum(['block', 'allow']),
});
export const DomainOverride = DomainOverrideRequest.extend({ createdAt: z.string() });
export type DomainOverride = z.infer<typeof DomainOverride>;
export const EmailCheckResult = z.object({
  normalized: z.string().nullable(),
  disposable: z.boolean(),
  matchedBy: z.enum(['bundled', 'override']).nullable(),
});
export type EmailCheckResult = z.infer<typeof EmailCheckResult>;
