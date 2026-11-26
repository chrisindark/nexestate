import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { DatabaseModule } from './database/database.module.js';
import { PropertiesModule } from './properties/properties.module.js';
import { BuildingsModule } from './buildings/buildings.module.js';
import { FloorsModule } from './floors/floors.module.js';
import { SpacesModule } from './spaces/spaces.module.js';
import { BusinessesModule } from './businesses/businesses.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { PosModule } from './pos/pos.module.js';
import { ExpensesModule } from './expenses/expenses.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    DatabaseModule,
    PropertiesModule,
    BuildingsModule,
    FloorsModule,
    SpacesModule,
    BusinessesModule,
    DashboardModule,
    InventoryModule,
    PosModule,
    ExpensesModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
