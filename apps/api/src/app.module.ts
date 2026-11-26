import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { DatabaseModule } from './database/database.module.js';
import { BusinessesModule } from './businesses/businesses.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { PosModule } from './pos/pos.module.js';
import { ExpensesModule } from './expenses/expenses.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
    }),
    DatabaseModule,
    BusinessesModule,
    InventoryModule,
    PosModule,
    ExpensesModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
