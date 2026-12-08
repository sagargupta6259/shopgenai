import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InvoiceStatus, TenantRole } from '@prisma/client';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
  Roles,
} from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, SubscriptionGuard } from '../auth/guards';
import { InvoicesService } from './invoices.service';
import { WhatsappService } from './whatsapp.service';

@Controller('invoices')
@UseGuards(JwtAuthGuard, RolesGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class InvoicesController {
  constructor(
    private readonly invoicesService: InvoicesService,
    private readonly whatsappService: WhatsappService,
  ) {}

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
  ) {
    return this.invoicesService.listInvoices(user, { status, storeId });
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

  @Post('reminders/:reminderId/approve')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  approveReminder(
    @CurrentUser() user: RequestUser,
    @Param('reminderId') reminderId: string,
  ) {
    return this.invoicesService.approveAndSendReminder(user, reminderId);
  }

  @Post('reminders/:reminderId/classify-reply')
  classifyReply(
    @CurrentUser() user: RequestUser,
    @Param('reminderId') reminderId: string,
    @Body('replyText') replyText: string,
  ) {
    return this.invoicesService.classifyCustomerReply(user, reminderId, replyText);
  }
}
