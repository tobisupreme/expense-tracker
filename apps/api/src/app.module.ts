import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { AdminController } from './admin/admin.controller';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { GoogleService } from './auth/google.service';
import { JwtGuard } from './auth/jwt.guard';
import { env } from './config';
import { EmailPolicyService } from './email-policy/email-policy.service';
import { ExpensesController } from './expenses/expenses.controller';
import { ExpensesService } from './expenses/expenses.service';
import { PaymentsController } from './expenses/payments.controller';
import { CategoriesController, PaymentMethodsController } from './taxonomy/taxonomy.controller';
import { HealthController } from './health/health.controller';
import { MailService } from './mail/mail.service';
import { PrismaModule } from './prisma/prisma.module';
import { MeController } from './users/me.controller';

// ponytail: one flat module; split into feature modules if this file stops fitting on a screen.
@Module({
  imports: [
    PrismaModule,
    JwtModule.register({ global: true, secret: env.JWT_SECRET, signOptions: { expiresIn: '15m' } }),
    // In-memory counters: correct only with ONE API instance (docs/spec/architecture.md#storage-decisions).
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }]),
  ],
  controllers: [
    HealthController,
    AuthController,
    MeController,
    AdminController,
    ExpensesController,
    PaymentsController,
    CategoriesController,
    PaymentMethodsController,
  ],
  providers: [{ provide: APP_GUARD, useClass: JwtGuard }, AuthService, GoogleService, MailService, EmailPolicyService, ExpensesService],
})
export class AppModule {}
