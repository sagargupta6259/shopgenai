import { Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { BillingLifecycleService } from './billing-lifecycle.service';

@Module({
  controllers: [BillingController],
  providers: [BillingService, BillingLifecycleService],
  exports: [BillingService, BillingLifecycleService],
})
export class BillingModule {}
