import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AppSettings, DomainOverrideRequest, normalizeDomain } from 'shared';
import { ZodPipe } from '../common/zod.pipe';
import { EmailPolicyService } from '../email-policy/email-policy.service';
import { PrismaService } from '../prisma/prisma.service';
import { AdminGuard } from './admin.guard';

@Controller('admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailPolicy: EmailPolicyService,
  ) {}

  @Get('settings')
  async getSettings(): Promise<AppSettings> {
    const s = await this.prisma.appSettings.findUniqueOrThrow({ where: { id: 1 } });
    return { allowDisposableEmails: s.allowDisposableEmails };
  }

  @Patch('settings')
  async updateSettings(@Body(new ZodPipe(AppSettings)) body: AppSettings): Promise<AppSettings> {
    const s = await this.prisma.appSettings.update({ where: { id: 1 }, data: body });
    return { allowDisposableEmails: s.allowDisposableEmails };
  }

  @Get('email-domains')
  async listDomains() {
    const rows = await this.prisma.emailDomainOverride.findMany({ orderBy: { domain: 'asc' } });
    return rows.map((r) => ({ domain: r.domain, action: r.action, createdAt: r.createdAt.toISOString() }));
  }

  // Declared before :domain routes so "check" isn't captured as a domain.
  @Get('email-domains/check')
  check(@Query('email') email = '') {
    return this.emailPolicy.check(email);
  }

  @Post('email-domains')
  async upsertDomain(@Body(new ZodPipe(DomainOverrideRequest)) body: { domain: string; action: 'block' | 'allow' }) {
    const domain = normalizeDomain(body.domain);
    if (!domain || !domain.includes('.')) throw new BadRequestException([{ path: 'domain', message: 'Invalid domain' }]);
    const r = await this.prisma.emailDomainOverride.upsert({
      where: { domain },
      create: { domain, action: body.action },
      update: { action: body.action },
    });
    return { domain: r.domain, action: r.action, createdAt: r.createdAt.toISOString() };
  }

  @Delete('email-domains/:domain')
  @HttpCode(204)
  async deleteDomain(@Param('domain') domain: string) {
    await this.prisma.emailDomainOverride.deleteMany({ where: { domain: normalizeDomain(domain) ?? '' } });
  }
}
