import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { TenantRole } from '@prisma/client';
import { Request, Response } from 'express';
import { CurrentUser, RequestUser, Roles } from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard } from '../auth/guards';
import { BillingService } from './billing.service';

@Controller()
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @Get('billing/plan')
  getPlan() {
    return this.billingService.getPlan();
  }

  @Get('billing/subscription')
  @UseGuards(JwtAuthGuard)
  getSubscription(@CurrentUser() user: RequestUser) {
    return this.billingService.getSubscriptionStatus(user);
  }

  @Post('billing/subscribe')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER)
  subscribe(
    @CurrentUser() user: RequestUser,
    @Body('consentGiven') consentGiven: boolean,
  ) {
    return this.billingService.createDynamicUpiOrder(user, Boolean(consentGiven));
  }

  @Post('billing/dynamic-upi/order')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER)
  createDynamicUpiOrder(
    @CurrentUser() user: RequestUser,
    @Body('consentGiven') consentGiven: boolean,
  ) {
    return this.billingService.createDynamicUpiOrder(user, Boolean(consentGiven));
  }

  @Post('billing/recurring-subscription')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER)
  createRecurringSubscription(
    @CurrentUser() user: RequestUser,
    @Body() body: { consentGiven: boolean; autoRenewConsent: boolean },
  ) {
    return this.billingService.createRecurringSubscription(
      user,
      Boolean(body?.consentGiven),
      Boolean(body?.autoRenewConsent),
    );
  }

  @Post('billing/verify-subscription')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER)
  @HttpCode(200)
  verifyRecurringSubscription(
    @CurrentUser() user: RequestUser,
    @Body()
    body: {
      razorpaySubscriptionId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    },
  ) {
    return this.billingService.verifyRecurringSubscriptionPayment(user, body);
  }

  @Get('billing/dynamic-upi/order/:orderId/status')
  @UseGuards(JwtAuthGuard)
  checkDynamicUpiOrderStatus(
    @CurrentUser() user: RequestUser,
    @Param('orderId') orderId: string,
  ) {
    return this.billingService.checkDynamicUpiOrderStatus(user, orderId);
  }

  @Post('billing/verify-payment')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER)
  @HttpCode(200)
  verifyPayment(
    @CurrentUser() user: RequestUser,
    @Body()
    body: {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    },
  ) {
    return this.billingService.verifyRazorpayPayment(user, body);
  }

  @Get('billing/payments/:paymentId/receipt.pdf')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN, TenantRole.ACCOUNTANT)
  async downloadPaymentReceipt(
    @CurrentUser() user: RequestUser,
    @Param('paymentId') paymentId: string,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.billingService.generateSubscriptionReceiptPdf(
      user,
      paymentId,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    return res.send(buffer);
  }

  @Get('billing/export-summary')
  @UseGuards(JwtAuthGuard)
  exportBillingSummary(@CurrentUser() user: RequestUser) {
    return this.billingService.getBillingSummaryExport(user);
  }

  @Post('billing/cancel')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER)
  @HttpCode(200)
  cancelSubscription(
    @CurrentUser() user: RequestUser,
    @Body('reason') reason?: string,
  ) {
    return this.billingService.cancelSubscription(user, reason);
  }

  @Post('billing/checkout-event')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER)
  @HttpCode(200)
  recordCheckoutEvent(
    @CurrentUser() user: RequestUser,
    @Body()
    body: {
      orderOrSubscriptionId: string;
      outcome: 'FAILED' | 'CANCELLED';
      reason?: string;
      gatewayPaymentId?: string;
    },
  ) {
    return this.billingService.recordClientCheckoutEvent(user, body);
  }

  @Post('webhooks/razorpay')
  @HttpCode(200)
  razorpayWebhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-razorpay-signature') signature?: string,
    @Headers('x-razorpay-event-id') eventId?: string,
  ) {
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body);
    return this.billingService.handleRazorpayWebhook(rawBody, signature, eventId);
  }

  @Post('billing/instamojo/payment-request')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER)
  createInstamojoPaymentRequest(
    @CurrentUser() user: RequestUser,
    @Body('consentGiven') consentGiven: boolean,
  ) {
    return this.billingService.createInstamojoPaymentRequest(user, Boolean(consentGiven));
  }

  @Post('billing/instamojo/verify')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER)
  @HttpCode(200)
  verifyInstamojoPayment(
    @CurrentUser() user: RequestUser,
    @Body()
    body: {
      paymentRequestId: string;
      paymentId: string;
      mockOutcome?: 'Credit' | 'Failed';
      mockAmountInr?: number;
    },
  ) {
    return this.billingService.verifyInstamojoPayment(user, body);
  }

  @Post('webhooks/instamojo')
  @HttpCode(200)
  instamojoWebhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Body() body: Record<string, any>,
  ) {
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : undefined;
    return this.billingService.handleInstamojoWebhook(body || {}, rawBody);
  }
}
