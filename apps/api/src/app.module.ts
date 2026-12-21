import { resolve } from 'node:path';
import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { RequestContextMiddleware } from './common/middleware/request-context.middleware';
import { SecurityModule } from './common/security/security.module';
import { validateEnv } from './config/env.validation';
import { AdminModule } from './modules/admin/admin.module';
import { AddressBookModule } from './modules/address-book/address-book.module';
import { AiModule } from './modules/ai/ai.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { BillingModule } from './modules/billing/billing.module';
import { ConnectionRequestsModule } from './modules/connection-requests/connection-requests.module';
import { DeveloperPlatformModule } from './modules/developer-platform/developer-platform.module';
import { DeviceGroupsModule } from './modules/device-groups/device-groups.module';
import { DevicesModule } from './modules/devices/devices.module';
import { HealthModule } from './modules/health/health.module';
import { MetricsModule } from './modules/metrics/metrics.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { PresenceModule } from './modules/presence/presence.module';
import { RelayModule } from './modules/relay/relay.module';
import { SessionsModule } from './modules/sessions/sessions.module';
import { SignalingModule } from './modules/signaling/signaling.module';
import { SupabaseModule } from './modules/supabase/supabase.module';
import { UnattendedAccessModule } from './modules/unattended-access/unattended-access.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        '.env',
        resolve(__dirname, '..', '.env'),
        'apps/api/.env',
        resolve(__dirname, '..', '..', '..', '.env'),
        '../../.env',
      ],
      validate: validateEnv,
    }),
    SecurityModule,
    MetricsModule,
    SupabaseModule,
    HealthModule,
    AuditModule,
    OrganizationsModule,
    NotificationsModule,
    PresenceModule,
    RelayModule,
    AuthModule,
    UsersModule,
    DevicesModule,
    DeviceGroupsModule,
    ConnectionRequestsModule,
    SessionsModule,
    UnattendedAccessModule,
    AiModule,
    AddressBookModule,
    BillingModule,
    AdminModule,
    DeveloperPlatformModule,
    SignalingModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}
