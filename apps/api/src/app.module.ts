import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { APP_CONFIG, type AppConfig } from './config';
import { AiModule } from './ai/ai.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { DbModule } from './db/db.module';
import { HealthController } from './health/health.controller';
import { RolesController } from './roles/roles.controller';
import { TenancyModule } from './tenancy/tenancy.module';
import { TenantsController } from './tenants/tenants.controller';
import { MembersModule } from './members/members.module';
import { OutboxModule } from './outbox/outbox.module';
import { RateLimitGuard } from './ratelimit/rate-limit.guard';
import { RedisModule } from './redis/redis.module';
import { SecretsModule } from './secrets/secrets.module';
import { WorkflowsModule } from './workflows/workflows.module';
import { ConnectorsModule } from './connectors/connectors.module';
import { PluginsModule } from './plugins/plugins.module';
import { DevicesModule } from './devices/devices.module';
import { ContentModule } from './content/content.module';
import { MetaModule } from './meta/meta.module';
import { CrmModule } from './crm/crm.module';
import { GoogleModule } from './google/google.module';
import { TiktokModule } from './tiktok/tiktok.module';
import { CommerceModule } from './commerce/commerce.module';
import { WebModule } from './web/web.module';
import { AdsModule } from './ads/ads.module';
import { FinanceModule } from './finance/finance.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DevModule } from './dev/dev.module';
import { LicenseModule } from './license/license.module';
import { UpdatesModule } from './updates/updates.module';
import { DemoModule } from './demo/demo.module';
import { B2bModule } from './b2b/b2b.module';

@Module({})
export class AppModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [DbModule, RedisModule, AuditModule, OutboxModule, LicenseModule, AuthModule, TenancyModule, MembersModule, SecretsModule, AiModule, ConnectorsModule, WorkflowsModule, PluginsModule, DevicesModule, ContentModule, MetaModule, CrmModule, GoogleModule, TiktokModule, CommerceModule, WebModule, AdsModule, FinanceModule, DashboardModule, DevModule, UpdatesModule, DemoModule, B2bModule],
      controllers: [HealthController, TenantsController, RolesController],
      providers: [{ provide: APP_CONFIG, useValue: config }, { provide: APP_GUARD, useClass: RateLimitGuard }],
      exports: [APP_CONFIG],
    };
  }
}
