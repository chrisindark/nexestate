import { Global, Module } from '@nestjs/common';
import { PiiCryptoService } from './pii-crypto.service.js';

@Global()
@Module({
  providers: [PiiCryptoService],
  exports: [PiiCryptoService],
})
export class PiiCryptoModule {}
