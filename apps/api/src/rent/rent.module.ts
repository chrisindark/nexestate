import { Module } from '@nestjs/common';
import { RentController } from './rent.controller.js';
import { RentService } from './rent.service.js';

@Module({
  controllers: [RentController],
  providers: [RentService],
  exports: [RentService],
})
export class RentModule {}
