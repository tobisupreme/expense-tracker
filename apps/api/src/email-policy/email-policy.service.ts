import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { normalizeEmail } from 'shared';
import { withDiagnostics } from '../common/diag';
import { PrismaService } from '../prisma/prisma.service';
import { bundledDomains, checkDisposable } from './disposable';

@Injectable()
export class EmailPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  /** Admin "address checker"; also the core of assertAllowed. */
  async check(email: string) {
    const normalized = normalizeEmail(email);
    if (!normalized) return { normalized: null, disposable: false, matchedBy: null };
    // No cache on purpose: one indexed query per signup, and admin changes apply instantly on every instance.
    const overrides = await this.prisma.emailDomainOverride.findMany();
    return { normalized, ...checkDisposable(normalized.split('@')[1], bundledDomains(), overrides) };
  }

  /** Throws 422 when disposable addresses are disallowed and this one is disposable. Only for NEW accounts. */
  async assertAllowedForSignup(email: string): Promise<void> {
    const settings = await this.prisma.appSettings.findUniqueOrThrow({ where: { id: 1 } });
    if (settings.allowDisposableEmails) return;
    const { disposable, matchedBy, normalized } = await this.check(email);
    if (!disposable) return;
    await this.prisma.securityEvent.create({ data: { kind: 'disposable_reject' } });
    throw withDiagnostics(
      new UnprocessableEntityException("Disposable email addresses aren't allowed. Please use a permanent address."),
      { emailPolicy: { rule: 'disposable', domain: normalized?.split('@')[1], matchedBy } },
    );
  }
}
