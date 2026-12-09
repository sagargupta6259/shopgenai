import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InvoiceStatus, TenantRole } from '@prisma/client';
import { Response } from 'express';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
  Roles,
} from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, SubscriptionGuard } from '../auth/guards';
import { InvoicesService } from './invoices.service';
import { PaymentRecoveryQueueService } from './payment-recovery-queue.service';
import { WhatsappService } from './whatsapp.service';

@Controller('invoices')
@UseGuards(JwtAuthGuard, RolesGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class InvoicesController {
  constructor(
    private readonly invoicesService: InvoicesService,
    private readonly whatsappService: WhatsappService,
    private readonly paymentRecoveryQueue: PaymentRecoveryQueueService,
  ) {}

  @Get('automation/status')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  getAutomationStatus(@CurrentUser() user: RequestUser) {
    return this.paymentRecoveryQueue.getAutomationStatus(user);
  }

  @Patch('automation/policy')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  updateAutomationPolicy(
    @CurrentUser() user: RequestUser,
    @Body()
    dto: {
      isEnabled?: boolean;
      intervalHours?: number;
      maxReminders?: number;
      requiresApproval?: boolean;
      simulationMode?: boolean;
      schedules?: {
        before3Days?: boolean;
        onDueDate?: boolean;
        after3Days?: boolean;
        after7Days?: boolean;
        customFollowUpDays?: number[];
      };
      sendingHours?: {
        startHour?: number;
        endHour?: number;
        timezone?: string;
      };
    },
  ) {
    return this.paymentRecoveryQueue.updateOrganizationPolicy(user, dto || {});
  }

  @Get('merchant-payment-config')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.ACCOUNTANT,
  )
  listMerchantPaymentConfigs(@CurrentUser() user: RequestUser) {
    return this.invoicesService.listMerchantPaymentConfigs(user);
  }

  @Patch('merchant-payment-config/:businessId')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  updateMerchantPaymentConfig(
    @CurrentUser() user: RequestUser,
    @Param('businessId') businessId: string,
    @Body()
    dto: {
      merchantUpiId?: string;
      merchantPayeeName?: string;
      razorpayKeyId?: string;
      razorpayKeySecret?: string;
      razorpayWebhookSecret?: string;
      paymentProviderMode?: 'UPI_VPA' | 'RAZORPAY_MERCHANT' | 'NOT_CONFIGURED';
    },
  ) {
    return this.invoicesService.updateMerchantPaymentConfig(user, businessId, dto || {});
  }

  @Post('automation/scan')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  scanOverdueInvoices(@CurrentUser() user: RequestUser) {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    return this.paymentRecoveryQueue.scanOrganizationOverdueInvoices(
      user.organizationId,
      user,
    );
  }

  @Get('whatsapp/status')
  getWhatsAppStatus() {
    return this.whatsappService.getConfigStatus();
  }

  @Get('whatsapp/messages')
  listWhatsAppMessages(
    @CurrentUser() user: RequestUser,
    @Query('invoiceId') invoiceId?: string,
  ) {
    return this.whatsappService.listMessages(user.organizationId!, invoiceId);
  }

  @Patch('customers/:customerId/whatsapp-opt-in')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.ACCOUNTANT,
  )
  updateCustomerOptIn(
    @CurrentUser() user: RequestUser,
    @Param('customerId') customerId: string,
    @Body('whatsappOptIn') whatsappOptIn: boolean,
  ) {
    return this.invoicesService.updateCustomerOptIn(
      user,
      customerId,
      Boolean(whatsappOptIn),
    );
  }

  @Patch(':id/reminders-pause')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  setRemindersPaused(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body('paused') paused: boolean,
  ) {
    return this.invoicesService.setInvoiceRemindersPaused(
      user,
      id,
      Boolean(paused),
    );
  }

  @Post('upload')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  uploadAndExtract(
    @CurrentUser() user: RequestUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('rawText') rawText?: string,
  ) {
    return this.invoicesService.extractAndStageInvoice(user, file, rawText);
  }

  @Get()
  listInvoices(
    @CurrentUser() user: RequestUser,
    @Query('status') status?: InvoiceStatus,
    @Query('storeId') storeId?: string,
    @Query('businessId') businessId?: string,
    @Query('customerId') customerId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.invoicesService.listInvoices(user, {
      status,
      storeId,
      businessId,
      customerId,
      from,
      to,
    });
  }

  @Post()
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  createInvoice(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.invoicesService.createInvoice(user, body);
  }

  @Post(':id/payment')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  recordPayment(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: { amount: number; method?: string; notes?: string },
  ) {
    return this.invoicesService.recordInvoicePayment(user, id, body);
  }

  @Post(':id/reminders')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.ACCOUNTANT,
  )
  sendReminder(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: { channel: 'WHATSAPP' | 'EMAIL'; ownerApproved: boolean; customMessage?: string },
  ) {
    return this.invoicesService.createOrSendReminder(user, id, body);
  }

  @Post(':id/schedule-reminder')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.ACCOUNTANT,
  )
  scheduleReminder(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body()
    dto: {
      delayMs?: number;
      scheduledAt?: string;
      ownerApproved?: boolean;
      idempotencyKey?: string;
      customMessage?: string;
      cycleKey?: string;
      scheduleRule?: string;
      respectSendingHours?: boolean;
    },
  ) {
    return this.paymentRecoveryQueue.scheduleReminderForInvoice(user, id, dto || {});
  }

  @Post(':id/payment-link')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  createPaymentLink(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
  ) {
    return this.invoicesService.createInvoicePaymentLink(user, id);
  }

  @Post(':id/share-whatsapp')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.ACCOUNTANT,
  )
  shareInvoiceWhatsapp(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body('toPhone') toPhone?: string,
  ) {
    return this.invoicesService.shareInvoiceViaWhatsapp(user, id, toPhone);
  }

  @Get(':id/pdf')
  async downloadInvoicePdf(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const { buffer, invoiceNumber } = await this.invoicesService.generateInvoicePdf(
      user,
      id,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="Invoice-${invoiceNumber.replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf"`,
    );
    return res.send(buffer);
  }

  @Get(':id/payments/:paymentId/receipt.pdf')
  async downloadPaymentReceiptPdf(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Param('paymentId') paymentId: string,
    @Res() res: Response,
  ) {
    const { buffer, filename } =
      await this.invoicesService.generatePaymentReceiptPdf(user, id, paymentId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    return res.send(buffer);
  }

  @Patch(':id/cancel')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  cancelInvoice(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body('reason') reason?: string,
  ) {
    return this.invoicesService.cancelInvoice(user, id, reason);
  }

  @Post('reminders/:reminderId/approve')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  approveReminder(
    @CurrentUser() user: RequestUser,
    @Param('reminderId') reminderId: string,
  ) {
    return this.invoicesService.approveAndSendReminder(user, reminderId);
  }

  @Post('reminders/:reminderId/cancel')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  cancelReminder(
    @CurrentUser() user: RequestUser,
    @Param('reminderId') reminderId: string,
  ) {
    return this.invoicesService.cancelReminder(user, reminderId);
  }

  @Post('reminders/:reminderId/review')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  markReplyReviewed(
    @CurrentUser() user: RequestUser,
    @Param('reminderId') reminderId: string,
  ) {
    return this.invoicesService.markReplyReviewed(user, reminderId);
  }

  @Post('reminders/:reminderId/classify-reply')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  classifyReply(
    @CurrentUser() user: RequestUser,
    @Param('reminderId') reminderId: string,
    @Body('replyText') replyText: string,
  ) {
    return this.invoicesService.classifyCustomerReply(user, reminderId, replyText);
  }
}
