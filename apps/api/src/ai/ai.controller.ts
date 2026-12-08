import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
} from '../auth/auth.types';
import { JwtAuthGuard, SubscriptionGuard } from '../auth/guards';
import { InvoicesService } from '../invoices/invoices.service';
import { AiService } from './ai.service';

@Controller()
@UseGuards(JwtAuthGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class AiController {
  constructor(
    private readonly aiService: AiService,
    private readonly invoicesService: InvoicesService,
  ) {}

  @Post('ai/ask')
  askAdvisor(
    @CurrentUser() user: RequestUser,
    @Body()
    body: { question: string; language?: 'en' | 'hi'; businessId?: string; storeId?: string },
  ) {
    return this.aiService.askAdvisor(user, body);
  }

  @Get('ai/conversations')
  listConversations(@CurrentUser() user: RequestUser) {
    return this.aiService.listConversations(user);
  }

  @Post('ai/conversations/:id/feedback')
  setFeedback(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body('feedback') feedback: 'UP' | 'DOWN',
  ) {
    return this.aiService.setFeedback(user, id, feedback);
  }

  @Post('ai/extract-invoice')
  @UseInterceptors(FileInterceptor('file'))
  extractInvoice(
    @CurrentUser() user: RequestUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('rawText') rawText?: string,
  ) {
    return this.invoicesService.extractAndStageInvoice(user, file, rawText);
  }

  @Get('notifications')
  listNotifications(@CurrentUser() user: RequestUser) {
    return this.aiService.listNotifications(user);
  }

  @Patch('notifications/:id/read')
  markRead(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.aiService.markNotificationRead(user, id);
  }

  @Get('automation-rules')
  listRules(@CurrentUser() user: RequestUser) {
    return this.aiService.listAutomationRules(user);
  }

  @Post('automation-rules')
  createRule(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.aiService.createAutomationRule(user, body);
  }
}
