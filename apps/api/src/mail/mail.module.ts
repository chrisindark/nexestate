import { Global, Module } from '@nestjs/common';
import { MailService } from './mail.service.js';

/**
 * Global so any feature module (platform access now; billing, support,
 * notifications later) can inject MailService without re-importing.
 */
@Global()
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
