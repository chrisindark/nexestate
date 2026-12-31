import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppConfigModule } from './config/config.module.js';
import { CacheModule } from './cache/cache.module.js';
import { AuditModule } from './audit/audit.module.js';
import { PiiCryptoModule } from './common/crypto/pii-crypto.module.js';
import { FunnelModule } from './funnel/funnel.module.js';
import { ThrottlerGuard } from './common/throttle/throttle.guard.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { ModuleAccessGuard } from './auth/module-access.guard.js';
import { SupabaseAuthGuard } from './auth/supabase-auth.guard.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { InvitationsModule } from './invitations/invitations.module.js';
import { MembersModule } from './members/members.module.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { PlatformAccessModule } from './platform-access/platform-access.module.js';
import { UserModule } from './user/user.module.js';
import { PropertiesModule } from './properties/properties.module.js';
import { BuildingsModule } from './buildings/buildings.module.js';
import { FloorsModule } from './floors/floors.module.js';
import { SpacesModule } from './spaces/spaces.module.js';
import { BusinessesModule } from './businesses/businesses.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { PosModule } from './pos/pos.module.js';
import { ExpensesModule } from './expenses/expenses.module.js';
import { TenantsModule } from './tenants/tenants.module.js';
import { TwoFactorModule } from './two-factor/two-factor.module.js';
import { ImpersonationModule } from './impersonation/impersonation.module.js';
import { TwoFactorGuard } from './two-factor/two-factor.guard.js';
import { LeasesModule } from './leases/leases.module.js';
import { RentModule } from './rent/rent.module.js';
import { FinanceModule } from './finance/finance.module.js';
import { LodgeModule } from './lodge/lodge.module.js';
import { DormitoryModule } from './dormitory/dormitory.module.js';
import { QuotasModule } from './quotas/quotas.module.js';
import { MailModule } from './mail/mail.module.js';
import { SupportModule } from './support/support.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { ExportsModule } from './exports/exports.module.js';
import { DemoModule } from './demo/demo.module.js';
import { DocumentsModule } from './documents/documents.module.js';
import { ImportsModule } from './imports/imports.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { AccountingModule } from './accounting/accounting.module.js';
import { FeatureFlagsModule } from './feature-flags/feature-flags.module.js';
import { MaintenanceModule } from './maintenance/maintenance.module.js';
import { UtilitiesModule } from './utilities/utilities.module.js';
import { PaymentLinksModule } from './payment-links/payment-links.module.js';
import { PortalModule } from './portal/portal.module.js';
import { DigestsModule } from './digests/digests.module.js';
import { SearchModule } from './search/search.module.js';

@Module({
  imports: [
    AppConfigModule,
    CacheModule,
    DatabaseModule,
    PiiCryptoModule,
    AuditModule,
    FunnelModule,
    AuthModule,
    OrganizationsModule,
    PlatformAccessModule,
    ImpersonationModule,
    MembersModule,
    InvitationsModule,
    HealthModule,
    UserModule,
    PropertiesModule,
    BuildingsModule,
    FloorsModule,
    SpacesModule,
    BusinessesModule,
    DashboardModule,
    TenantsModule,
    TwoFactorModule,
    LeasesModule,
    RentModule,
    FinanceModule,
    LodgeModule,
    DormitoryModule,
    InventoryModule,
    PosModule,
    ExpensesModule,
    QuotasModule,
    MailModule,
    SupportModule,
    JobsModule,
    ExportsModule,
    DemoModule,
    DocumentsModule,
    ImportsModule,
    NotificationsModule,
    AccountingModule,
    FeatureFlagsModule,
    MaintenanceModule,
    UtilitiesModule,
    PaymentLinksModule,
    PortalModule,
    DigestsModule,
    SearchModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: SupabaseAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: TwoFactorGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ModuleAccessGuard,
    },
  ],
})
export class AppModule {}
