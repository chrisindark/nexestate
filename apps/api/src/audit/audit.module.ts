import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service.js';

/**
 * Global so every feature module (auth, quotas, admin, exports, support, and
 * Wave 2+ modules) can inject AuditService without re-importing.
 */
@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
