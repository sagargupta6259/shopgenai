import { Module } from '@nestjs/common';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';
import { WhatsappService } from './whatsapp.service';
import { WhatsappWebhookController } from './whatsapp-webhook.controller';

@Module({
  controllers: [InvoicesController, WhatsappWebhookController],
  providers: [InvoicesService, WhatsappService],
  exports: [InvoicesService, WhatsappService],
})
export class InvoicesModule {}
