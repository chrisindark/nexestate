import { Module } from '@nestjs/common';
import { BusinessesModule } from '../businesses/businesses.module.js';
import { DormitoryModule } from '../dormitory/dormitory.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { LodgeModule } from '../lodge/lodge.module.js';
import { PropertiesModule } from '../properties/properties.module.js';
import { RentModule } from '../rent/rent.module.js';
import { SpacesModule } from '../spaces/spaces.module.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

@Module({
  imports: [
    PropertiesModule,
    BusinessesModule,
    SpacesModule,
    RentModule,
    FinanceModule,
    LodgeModule,
    DormitoryModule,
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
  exports: [DashboardService],
})
export class DashboardModule {}
