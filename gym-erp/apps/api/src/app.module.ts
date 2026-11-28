import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthGuard } from './auth/auth.guard';
import { AuthModule } from './auth/auth.module';
import { TenantGuard } from './auth/tenant.guard';
import { PgExceptionFilter } from './common/filters/pg-exception.filter';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard';
import { requestContextMiddleware } from './common/logging/request-context';
import { RequestLoggingInterceptor } from './common/logging/request-logging.interceptor';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module';
import { BranchesModule } from './modules/branches/branches.module';
import { ContentModule } from './modules/content/content.module';
import { DevicesModule } from './modules/devices/devices.module';
import { GymAccessModule } from './modules/gym-access/gym-access.module';
import { GymsModule } from './modules/gyms/gyms.module';
import { MemberInvoicesModule } from './modules/member-invoices/member-invoices.module';
import { MemberPaymentsModule } from './modules/member-payments/member-payments.module';
import { MembersModule } from './modules/members/members.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { PlansModule } from './modules/plans/plans.module';
import { PlatformModule } from './modules/platform/platform.module';
import { ProvidersModule } from './modules/providers/providers.module';
import { SaasBillingModule } from './modules/saas-billing/saas-billing.module';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module';
import { TrainersModule } from './modules/trainers/trainers.module';
import { UsersModule } from './modules/users/users.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
    }),
    DatabaseModule,
    AuthModule,
    HealthModule,
    AuditLogsModule,
    OnboardingModule,
    OrganizationsModule,
    GymsModule,
    BranchesModule,
    UsersModule,
    GymAccessModule,
    MembersModule,
    PlansModule,
    PlatformModule,
    SubscriptionsModule,
    TrainersModule,
    DevicesModule,
    AttendanceModule,
    WebhooksModule,
    MemberInvoicesModule,
    MemberPaymentsModule,
    SaasBillingModule,
    ProvidersModule,
    ContentModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: PgExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: RequestLoggingInterceptor,
    },
    {
      provide: APP_GUARD,
      useClass: AppThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: TenantGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(requestContextMiddleware).forRoutes('*');
  }
}
