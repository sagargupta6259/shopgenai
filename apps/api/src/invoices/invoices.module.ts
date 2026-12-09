import { Module } from '@nestjs/common';
import { InvoiceWebhookController } from './invoice-webhook.controller';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';
import { PaymentRecoveryQueueService } from './payment-recovery-queue.service';
import { WhatsappAccountsController } from './whatsapp-accounts.controller';
import { WhatsappService } from './whatsapp.service';
import { WhatsappWebhookController } from './whatsapp-webhook.controller';

@Module({
  controllers: [
    InvoicesController,
    WhatsappWebhookController,
    WhatsappAccountsController,
    InvoiceWebhookController,
  ],
  providers: [InvoicesService, WhatsappService, PaymentRecoveryQueueService],
  exports: [InvoicesService, WhatsappService, PaymentRecoveryQueueService],
})
export class InvoicesModule {}
