import { Global, Module } from '@nestjs/common';
import { AppConfigModule } from '../config/config.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { PlatformAccessModule } from '../platform-access/platform-access.module.js';
import { ImpersonationModule } from '../impersonation/impersonation.module.js';
import { ModuleAccessGuard } from './module-access.guard.js';
import { SessionsController } from './sessions.controller.js';
import { SessionsService } from './sessions.service.js';
import { SupabaseAuthGuard } from './supabase-auth.guard.js';
import { SupabaseAuthService } from './supabase-auth.service.js';

@Global()
@Module({
  imports: [
    AppConfigModule,
    OrganizationsModule,
    PlatformAccessModule,
    ImpersonationModule,
  ],
  controllers: [SessionsController],
  providers: [
    SupabaseAuthService,
    SupabaseAuthGuard,
    ModuleAccessGuard,
    SessionsService,
  ],
  exports: [
    SupabaseAuthService,
    SupabaseAuthGuard,
    ModuleAccessGuard,
    SessionsService,
  ],
})
export class AuthModule {}
