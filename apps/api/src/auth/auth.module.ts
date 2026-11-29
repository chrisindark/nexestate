import { Global, Module } from '@nestjs/common';
import { AppConfigModule } from '../config/config.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { SupabaseAuthGuard } from './supabase-auth.guard.js';
import { SupabaseAuthService } from './supabase-auth.service.js';

@Global()
@Module({
  imports: [AppConfigModule, OrganizationsModule],
  providers: [SupabaseAuthService, SupabaseAuthGuard],
  exports: [SupabaseAuthService, SupabaseAuthGuard],
})
export class AuthModule {}
