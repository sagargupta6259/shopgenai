import {
  Controller,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { InvoicesService } from './invoices.service';

@Controller('webhooks/razorpay-invoices')
export class InvoiceWebhookController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @Post(':businessId')
  @HttpCode(200)
  handleBusinessInvoiceWebhook(
    @Param('businessId') businessId: string,
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-razorpay-signature') signature?: string,
    @Headers('x-razorpay-event-id') eventId?: string,
  ) {
    const rawBody = req.rawBody
      ? req.rawBody.toString('utf8')
      : JSON.stringify(req.body || {});
    return this.invoicesService.handleBusinessRazorpayWebhook(
      businessId,
      rawBody,
      signature,
      eventId,
    );
  }
}
