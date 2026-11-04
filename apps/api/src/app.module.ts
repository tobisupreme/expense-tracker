import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { LoggerModule } from 'nestjs-pino';
import { ThrottlerModule } from '@nestjs/throttler';
import { AdminController } from './admin/admin.controller';
import { MetricsController } from './admin/metrics.controller';
import { AnalyticsController } from './analytics/analytics.controller';
import { AuthController } from './auth/auth.controller';
import { CalendarController } from './calendar/calendar.controller';
import { CalendarService } from './calendar/calendar.service';
import { DashboardController } from './dashboard/dashboard.controller';
import { DevController } from './reminders/dev.controller';
import { ExportController } from './import/export.controller';
import { ImportController } from './import/import.controller';
import { RemindersService } from './reminders/reminders.service';
import { AuthService } from './auth/auth.service';
import { GoogleService } from './auth/google.service';
import { JwtGuard } from './auth/jwt.guard';
import { DiagnosticExceptionFilter } from './common/exception.filter';
import { env } from './config';
import { EmailPolicyService } from './email-policy/email-policy.service';
import { ExpensesController } from './expenses/expenses.controller';
import { ExpensesService } from './expenses/expenses.service';
import { PaymentsController } from './expenses/payments.controller';
import { CategoriesController, PaymentMethodsController } from './taxonomy/taxonomy.controller';
import { HealthController } from './health/health.controller';
import { MailService } from './mail/mail.service';
import { PrismaModule } from './prisma/prisma.module';
import { httpLogging } from './logger';
import { MeController } from './users/me.controller';

// ponytail: one flat module; split into feature modules if this file stops fitting on a screen.
@Module({
  imports: [
    // assignResponse: fields added with PinoLogger.assign() also land on the request's completion line.
    LoggerModule.forRoot({ pinoHttp: httpLogging, assignResponse: true }),
    PrismaModule,
    JwtModule.register({ global: true, secret: env.JWT_SECRET, signOptions: { expiresIn: '15m' } }),
    // In-memory counters: correct only with ONE API instance (docs/spec/architecture.md#storage-decisions).
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }]),
    ScheduleModule.forRoot(),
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
    DashboardController,
    CalendarController,
    DevController,
    ImportController,
    ExportController,
    AnalyticsController,
    MetricsController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtGuard },
    { provide: APP_FILTER, useClass: DiagnosticExceptionFilter },
    AuthService, GoogleService, MailService, EmailPolicyService, ExpensesService, CalendarService, RemindersService],
})
export class AppModule {}
