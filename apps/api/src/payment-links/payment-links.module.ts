import { Module } from '@nestjs/common';
import { DormitoryModule } from '../dormitory/dormitory.module.js';
import { LodgeModule } from '../lodge/lodge.module.js';
import { RentModule } from '../rent/rent.module.js';
import { PaymentLinksController } from './payment-links.controller.js';
import { PaymentLinksService } from './payment-links.service.js';

@Module({
  imports: [RentModule, LodgeModule, DormitoryModule],
  controllers: [PaymentLinksController],
  providers: [PaymentLinksService],
  exports: [PaymentLinksService],
})
export class PaymentLinksModule {}
