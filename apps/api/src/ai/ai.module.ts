import { Module } from '@nestjs/common';
import { BusinessesModule } from '../businesses/businesses.module';
import { InventoryModule } from '../inventory/inventory.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { ReportsModule } from '../reports/reports.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { AiDailySummaryService } from './ai-daily-summary.service';

@Module({
  imports: [ReportsModule, InventoryModule, BusinessesModule, InvoicesModule],
  controllers: [AiController],
  providers: [AiService, AiDailySummaryService],
  exports: [AiService, AiDailySummaryService],
})
export class AiModule {}
