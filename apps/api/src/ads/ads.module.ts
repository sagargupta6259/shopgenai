import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { ReportsModule } from '../reports/reports.module';
import { AdsController } from './ads.controller';
import { AdsService } from './ads.service';
import { AdsIntegrationsService } from './ads-integrations.service';
import { AdsAutomationService } from './ads-automation.service';

@Module({
  imports: [InventoryModule, ReportsModule],
  controllers: [AdsController],
  providers: [AdsService, AdsIntegrationsService, AdsAutomationService],
  exports: [AdsService, AdsIntegrationsService, AdsAutomationService],
})
export class AdsModule {}
