import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { SubscriptionStatus, Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import Razorpay = require('razorpay');
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestUser } from '../auth/auth.types';
import { generateSecureToken, sha256 } from '../common/crypto.util';
import { notifyFounders } from '../common/founder-notify.util';

export const SUBSCRIPTION_AMOUNT_PAISE = 29900; // Exact ₹299.00
export const DYNAMIC_QR_EXPIRY_SECONDS = 900; // 15 minutes

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  protected createRazorpayClient(): Razorpay | null {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) return null;
    return new Razorpay({ key_id: keyId, key_secret: keySecret });
  }

  async getPlan() {
    return this.prisma.plan.upsert({
      where: { code: 'ALL_ACCESS' },
      update: { priceInr: 299.0 },
      create: {
        code: 'ALL_ACCESS',
        name: 'ShopGen AI All Access',
        description: 'Everything your business needs, in one simple plan.',
        priceInr: 299.0,
        currency: 'INR',
        trialDays: 10,
        isActive: true,
        featuresJson: [
          'All business management features',
          'Multi-store management',
          'Sales and billing',
          'Inventory management',
          'Smart Profit Tracker',
          'AI Payment Recovery',
          'AI Advertising Manager',
          'AI Business Advisor',
          'Reports and analytics',
          'Customer management',
        ],
      },
    });
  }

  async getSubscriptionStatus(user: RequestUser) {
    const gatewayConfigured = Boolean(this.createRazorpayClient());

    if (user.globalRole === 'FOUNDER_SUPER_ADMIN') {
      return {
        isFounder: true,
        status: SubscriptionStatus.ACTIVE,
        plan: { name: 'Founder Super Admin Permanent Access', priceInr: 0, currency: 'INR' },
        trialDaysRemaining: null,
        payments: [],
        gatewayConfigured,
        razorpayConfigured: gatewayConfigured,
      };
    }

    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }

    const [org, plan, payments] = await Promise.all([
      this.prisma.organization.findUnique({
        where: { id: user.organizationId },
        include: {
          subscriptions: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      }),
      this.getPlan(),
      this.prisma.payment.findMany({
        where: { organizationId: user.organizationId, subscriptionId: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    const sub = org?.subscriptions[0] || null;
    let trialDaysRemaining: number | null = null;
    const trialEnd = sub?.trialEndDate ?? org?.trialEndsAt;
    if ((sub?.status ?? org?.subscriptionStatus) === SubscriptionStatus.TRIAL_ACTIVE && trialEnd) {
      trialDaysRemaining = Math.max(
        0,
        Math.ceil((trialEnd.getTime() - Date.now()) / (1000 * 60 * 60 * 24)),
      );
    }

    // Expire stale pending dynamic orders whose close_by passed
    await this.prisma.payment.updateMany({
      where: {
        organizationId: user.organizationId,
        method: 'DYNAMIC_UPI_QR',
        status: 'PENDING',
        expiresAt: { lt: new Date() },
      },
      data: { status: 'EXPIRED', notes: 'Dynamic UPI QR order expired' },
    });

    const activePendingOrder = await this.prisma.payment.findFirst({
      where: {
        organizationId: user.organizationId,
        method: 'DYNAMIC_UPI_QR',
        status: 'PENDING',
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      isFounder: false,
      organizationId: user.organizationId,
      subscription: sub,
      status: user.subscriptionStatus ?? sub?.status ?? org?.subscriptionStatus,
      trialDaysRemaining,
      currentPeriodStart: sub?.currentPeriodStart ?? null,
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      plan,
      activePendingOrder,
      payments,
      gatewayConfigured,
      razorpayConfigured: gatewayConfigured,
      razorpayKeyId: process.env.RAZORPAY_KEY_ID || null,
    };
  }

  async createDynamicUpiOrder(user: RequestUser, consentGiven: boolean) {
    if (user.globalRole === 'FOUNDER_SUPER_ADMIN') {
      throw new BadRequestException('Founder Super Admin has permanent free access');
    }
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    if (!consentGiven) {
      throw new BadRequestException(
        'Explicit customer consent is required before initiating ₹299/month subscription payment',
      );
    }

    const razorpay = this.createRazorpayClient();
    if (!razorpay) {
      throw new ServiceUnavailableException({
        code: 'GATEWAY_NOT_CONFIGURED',
        gatewayConfigured: false,
        message:
          'Razorpay merchant API credentials (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET) are not configured on the server. Dynamic UPI QR generation requires an active Razorpay merchant gateway.',
      });
    }

    const plan = await this.getPlan();
    const sub = await this.prisma.subscription.findFirst({
      where: { organizationId: user.organizationId },
      orderBy: { createdAt: 'desc' },
    });
    if (!sub) throw new NotFoundException('Subscription record not found');

    // Close any previous pending dynamic QR orders for this org before issuing a new one
    const prevPending = await this.prisma.payment.findMany({
      where: {
        organizationId: user.organizationId,
        method: 'DYNAMIC_UPI_QR',
        status: 'PENDING',
      },
    });
    for (const prev of prevPending) {
      if (prev.qrCodeId) {
        try {
          await razorpay.qrCode.close(prev.qrCodeId);
        } catch {
          // Best-effort close if already closed on gateway
        }
      }
      await this.prisma.payment.update({
        where: { id: prev.id },
        data: { status: 'EXPIRED', notes: 'Superseded by new Dynamic UPI order' },
      });
    }

    const internalOrderId = `SG-ORD-${Date.now()}-${generateSecureToken(3).toUpperCase()}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + DYNAMIC_QR_EXPIRY_SECONDS * 1000);
    const closeByUnix = Math.floor(expiresAt.getTime() / 1000);

    const rzpOrder = await razorpay.orders.create({
      amount: SUBSCRIPTION_AMOUNT_PAISE,
      currency: 'INR',
      receipt: internalOrderId,
      notes: {
        organizationId: user.organizationId,
        subscriptionId: sub.id,
        internalOrderId,
        planCode: plan.code,
      },
    });

    const qr = await razorpay.qrCode.create({
      type: 'upi_qr',
      name: 'ShopGen AI',
      usage: 'single_use',
      fixed_amount: true,
      payment_amount: SUBSCRIPTION_AMOUNT_PAISE,
      description: `ShopGen AI All Access ₹299 - ${internalOrderId}`,
      close_by: closeByUnix,
      notes: {
        organizationId: user.organizationId,
        subscriptionId: sub.id,
        internalOrderId,
        razorpayOrderId: rzpOrder.id,
      },
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.subscription.update({
        where: { id: sub.id },
        data: {
          razorpayOrderId: rzpOrder.id,
          consentGiven: true,
          consentAt: now,
        },
      });
      await tx.payment.create({
        data: {
          organizationId: user.organizationId!,
          subscriptionId: sub.id,
          submittedByUserId: user.id,
          amount: plan.priceInr,
          currency: 'INR',
          method: 'DYNAMIC_UPI_QR',
          provider: 'RAZORPAY',
          internalOrderId,
          providerOrderId: rzpOrder.id,
          qrCodeId: qr.id,
          qrImageUrl: qr.image_url,
          expiresAt,
          status: 'PENDING',
          notes: `Single-use Dynamic UPI QR created (${qr.id}) for ₹299`,
        },
      });
    });

    await this.auditService.log({
      organizationId: user.organizationId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'DYNAMIC_UPI_ORDER_CREATED',
      entityType: 'Payment',
      entityId: internalOrderId,
      afterJson: {
        internalOrderId,
        razorpayOrderId: rzpOrder.id,
        qrCodeId: qr.id,
        amountPaise: SUBSCRIPTION_AMOUNT_PAISE,
        expiresAt,
      },
    });

    return {
      orderId: internalOrderId,
      razorpayOrderId: rzpOrder.id,
      qrCodeId: qr.id,
      qrImageUrl: qr.image_url,
      amountPaise: SUBSCRIPTION_AMOUNT_PAISE,
      amountInr: 299,
      currency: 'INR',
      expiresAt,
      status: 'PENDING',
      razorpayKeyId: process.env.RAZORPAY_KEY_ID || null,
      gatewayConfigured: true,
    };
  }

  private async activateVerifiedPayment(
    payment: {
      id: string;
      organizationId: string;
      subscriptionId: string | null;
      submittedByUserId: string | null;
      internalOrderId: string | null;
      providerOrderId: string | null;
      providerPaymentId: string | null;
      status: string;
    },
    rzpPayment: {
      id: string;
      amount: number | string;
      currency: string;
      status: string;
      order_id?: string | null;
      notes?: Record<string, any> | null;
    },
    source: string,
    signature?: string,
  ) {
    // Idempotent if this exact payment ID already activated this record
    if (payment.status === 'CAPTURED' && payment.providerPaymentId === rzpPayment.id) {
      const sub = payment.subscriptionId
        ? await this.prisma.subscription.findUnique({ where: { id: payment.subscriptionId } })
        : null;
      return {
        status: 'CAPTURED',
        subscriptionStatus: SubscriptionStatus.ACTIVE,
        currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      };
    }

    if (rzpPayment.status !== 'captured') {
      throw new BadRequestException(`Payment is not captured (status: ${rzpPayment.status})`);
    }

    if ((rzpPayment.currency || 'INR').toUpperCase() !== 'INR') {
      throw new BadRequestException(`Invalid currency: ${rzpPayment.currency}`);
    }

    if (
      rzpPayment.order_id &&
      payment.providerOrderId &&
      rzpPayment.order_id !== payment.providerOrderId
    ) {
      throw new BadRequestException('Payment order mismatch');
    }

    const notesMap = (rzpPayment.notes && typeof rzpPayment.notes === 'object'
      ? rzpPayment.notes
      : {}) as Record<string, any>;
    const noteOrgId = notesMap.organizationId || notesMap.orgId;
    if (noteOrgId && noteOrgId !== payment.organizationId) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: 'FAILED',
          notes: `Rejected: customer organization mismatch (${noteOrgId})`,
        },
      });
      await this.auditService.log({
        organizationId: payment.organizationId,
        actorRole: 'SYSTEM',
        action: 'INVALID_CUSTOMER_IDENTITY_REJECTED',
        entityType: 'Payment',
        entityId: payment.id,
        afterJson: {
          expectedOrgId: payment.organizationId,
          receivedOrgId: noteOrgId,
          gatewayPaymentId: rzpPayment.id,
          source,
        },
      });
      throw new BadRequestException('Payment customer identity mismatch');
    }

    const receivedPaise = Number(rzpPayment.amount);
    if (receivedPaise !== SUBSCRIPTION_AMOUNT_PAISE) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: 'FAILED',
          notes: `Rejected: expected ₹299 (29900 paise), received ${receivedPaise} paise`,
        },
      });
      await this.auditService.log({
        organizationId: payment.organizationId,
        actorRole: 'SYSTEM',
        action: 'UNDERPAYMENT_OR_AMOUNT_MISMATCH_REJECTED',
        entityType: 'Payment',
        entityId: payment.id,
        afterJson: {
          expectedPaise: SUBSCRIPTION_AMOUNT_PAISE,
          receivedPaise,
          gatewayPaymentId: rzpPayment.id,
          source,
        },
      });
      throw new BadRequestException(
        `Invalid payment amount: expected ₹299 (29900 paise), received ₹${(receivedPaise / 100).toFixed(2)}`,
      );
    }

    // Prevent duplicate transaction / payment reference reuse across orders
    const duplicate = await this.prisma.payment.findUnique({
      where: { providerPaymentId: rzpPayment.id },
    });
    if (duplicate && duplicate.id !== payment.id) {
      await this.auditService.log({
        organizationId: payment.organizationId,
        actorRole: 'SYSTEM',
        action: 'DUPLICATE_PAYMENT_REFERENCE_REJECTED',
        entityType: 'Payment',
        entityId: payment.id,
        afterJson: { gatewayPaymentId: rzpPayment.id, existingPaymentId: duplicate.id, source },
      });
      throw new ConflictException('Duplicate gateway payment transaction rejected');
    }

    const now = new Date();
    const existingSub = payment.subscriptionId
      ? await this.prisma.subscription.findUnique({ where: { id: payment.subscriptionId } })
      : null;
    const baseStart =
      existingSub?.currentPeriodEnd &&
      existingSub.currentPeriodEnd > now &&
      existingSub.status === SubscriptionStatus.ACTIVE
        ? existingSub.currentPeriodEnd
        : now;
    const periodEnd = new Date(baseStart);
    periodEnd.setMonth(periodEnd.getMonth() + 1);

    let claimed = false;
    try {
      claimed = await this.prisma.$transaction(async (tx): Promise<boolean> => {
        const claimRes = await tx.payment.updateMany({
          where: { id: payment.id, status: { not: 'CAPTURED' } },
          data: {
            providerPaymentId: rzpPayment.id,
            ...(signature ? { providerSignature: signature } : {}),
            status: 'CAPTURED',
            paidAt: now,
            notes: `Verified via ${source} (${rzpPayment.id})`,
          },
        });
        if (claimRes.count === 0) {
          return false;
        }

        if (payment.subscriptionId) {
          await tx.subscription.update({
            where: { id: payment.subscriptionId },
            data: {
              status: SubscriptionStatus.ACTIVE,
              razorpayOrderId: payment.providerOrderId,
              razorpayPaymentId: rzpPayment.id,
              currentPeriodStart: now,
              currentPeriodEnd: periodEnd,
              notes: `Activated via ${source} (${rzpPayment.id})`,
            },
          });
        }

        await tx.organization.update({
          where: { id: payment.organizationId },
          data: { subscriptionStatus: SubscriptionStatus.ACTIVE },
        });

        await tx.notification.create({
          data: {
            organizationId: payment.organizationId,
            userId: payment.submittedByUserId,
            type: 'SUBSCRIPTION_ACTIVATED',
            title: 'ShopGen AI All Access Activated',
            message: `Your ₹299/month payment (${rzpPayment.id}) is verified. Subscription is active until ${periodEnd.toDateString()}.`,
            actionUrl: '/dashboard/subscription',
          },
        });

        return true;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Duplicate gateway payment transaction rejected');
      }
      throw err;
    }

    if (!claimed) {
      const sub = payment.subscriptionId
        ? await this.prisma.subscription.findUnique({ where: { id: payment.subscriptionId } })
        : null;
      return {
        status: 'CAPTURED',
        subscriptionStatus: SubscriptionStatus.ACTIVE,
        currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      };
    }

    await this.auditService.log({
      organizationId: payment.organizationId,
      actorId: payment.submittedByUserId,
      actorRole: 'SYSTEM',
      action: 'SUBSCRIPTION_PAYMENT_VERIFIED',
      entityType: 'Payment',
      entityId: payment.id,
      afterJson: {
        internalOrderId: payment.internalOrderId,
        providerOrderId: payment.providerOrderId,
        gatewayPaymentId: rzpPayment.id,
        amountPaise: receivedPaise,
        periodEnd,
        source,
      },
    });

    await notifyFounders(this.prisma, {
      type: 'FOUNDER_PAYMENT_VERIFIED',
      title: 'Verified ₹299 Subscription Payment',
      message: `Order ${payment.internalOrderId || payment.providerOrderId} verified (${rzpPayment.id}). Subscription active until ${periodEnd.toDateString()}.`,
      actionUrl: '/founder/revenue',
    });

    return {
      status: 'CAPTURED',
      subscriptionStatus: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: periodEnd,
      gatewayPaymentId: rzpPayment.id,
    };
  }

  async checkDynamicUpiOrderStatus(user: RequestUser, orderId: string) {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }

    const payment = await this.prisma.payment.findFirst({
      where: {
        organizationId: user.organizationId,
        OR: [{ internalOrderId: orderId }, { providerOrderId: orderId }],
      },
      include: { subscription: true },
    });

    if (!payment) {
      throw new NotFoundException('Payment order not found');
    }

    if (payment.status === 'CAPTURED') {
      return {
        orderId: payment.internalOrderId || payment.providerOrderId,
        status: 'CAPTURED',
        subscriptionStatus: SubscriptionStatus.ACTIVE,
        currentPeriodEnd: payment.subscription?.currentPeriodEnd ?? null,
        gatewayPaymentId: payment.providerPaymentId,
      };
    }

    if (
      payment.status === 'EXPIRED' ||
      (payment.status === 'PENDING' && payment.expiresAt && new Date() > payment.expiresAt)
    ) {
      if (payment.status === 'PENDING') {
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: { status: 'EXPIRED', notes: 'Payment window expired' },
        });
      }
      return {
        orderId: payment.internalOrderId || payment.providerOrderId,
        status: 'EXPIRED',
        canRetry: true,
        message: 'Payment order expired. Generate a new Dynamic UPI QR order.',
      };
    }

    if (payment.status === 'FAILED') {
      return {
        orderId: payment.internalOrderId || payment.providerOrderId,
        status: 'FAILED',
        canRetry: true,
        message: payment.notes || 'Payment failed. Generate a new payment order.',
      };
    }

    const razorpay = this.createRazorpayClient();
    if (!razorpay) {
      throw new ServiceUnavailableException('Razorpay gateway is not configured');
    }

    let gatewayPayments: Array<any> = [];
    if (payment.qrCodeId) {
      const qrPayments = await razorpay.qrCode.fetchAllPayments(payment.qrCodeId);
      gatewayPayments = qrPayments.items || [];
    } else if (payment.providerOrderId) {
      const orderPayments = await razorpay.orders.fetchPayments(payment.providerOrderId);
      gatewayPayments = orderPayments.items || [];
    }

    const captured = gatewayPayments.find((p) => p.status === 'captured');
    if (captured) {
      const result = await this.activateVerifiedPayment(
        payment,
        captured,
        'RAZORPAY_QR_STATUS_POLL',
      );
      return {
        orderId: payment.internalOrderId || payment.providerOrderId,
        ...result,
      };
    }

    const failed = gatewayPayments.find((p) => p.status === 'failed');
    if (failed) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'FAILED', notes: failed.error_description || 'Payment failed on gateway' },
      });
      return {
        orderId: payment.internalOrderId || payment.providerOrderId,
        status: 'FAILED',
        canRetry: true,
        message: failed.error_description || 'Payment failed. Please generate a new order.',
      };
    }

    return {
      orderId: payment.internalOrderId || payment.providerOrderId,
      status: 'PENDING',
      expiresAt: payment.expiresAt,
      canRetry: false,
    };
  }

  verifySignature(orderId: string, paymentId: string, signature: string, secret: string): boolean {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signature || '', 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  async verifyRazorpayPayment(
    user: RequestUser,
    dto: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string },
  ) {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');

    const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
    const razorpay = this.createRazorpayClient();
    if (!secret || !razorpay) {
      throw new ServiceUnavailableException(
        'Razorpay merchant credentials are not configured on the server.',
      );
    }

    const payment = await this.prisma.payment.findFirst({
      where: {
        organizationId: user.organizationId,
        providerOrderId: dto.razorpayOrderId,
      },
    });
    if (!payment) {
      throw new NotFoundException('Payment order not found for this organization');
    }

    const isValid = this.verifySignature(
      dto.razorpayOrderId,
      dto.razorpayPaymentId,
      dto.razorpaySignature,
      secret,
    );

    if (!isValid) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'FAILED', notes: 'Invalid Razorpay signature' },
      });
      throw new BadRequestException('Invalid Razorpay payment signature');
    }

    const rzpPayment = await razorpay.payments.fetch(dto.razorpayPaymentId);
    if (rzpPayment.order_id && rzpPayment.order_id !== dto.razorpayOrderId) {
      throw new BadRequestException('Payment order mismatch');
    }

    const result = await this.activateVerifiedPayment(
      payment,
      rzpPayment,
      'RAZORPAY_CHECKOUT_SIGNATURE',
      dto.razorpaySignature,
    );

    return {
      status: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: result.currentPeriodEnd,
      message: 'Payment verified and subscription activated.',
    };
  }

  async cancelSubscription(user: RequestUser, reason?: string) {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: user.organizationId! },
        data: { subscriptionStatus: SubscriptionStatus.CANCELLED },
      });
      await tx.subscription.updateMany({
        where: { organizationId: user.organizationId! },
        data: {
          status: SubscriptionStatus.CANCELLED,
          cancelledAt: now,
          notes: reason || 'Cancelled by owner',
        },
      });
    });

    await this.auditService.log({
      organizationId: user.organizationId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'SUBSCRIPTION_CANCELLED',
      entityType: 'Organization',
      entityId: user.organizationId,
      afterJson: { reason: reason || null },
    });

    return { status: SubscriptionStatus.CANCELLED, cancelledAt: now };
  }

  async handleRazorpayWebhook(
    rawBody: string,
    signature: string | undefined,
    eventIdHeader?: string,
  ) {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      throw new BadRequestException('RAZORPAY_WEBHOOK_SECRET not configured');
    }
    if (!signature) {
      throw new UnauthorizedException('Missing Razorpay webhook signature');
    }

    const expected = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signature, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      await this.auditService.log({
        actorRole: 'SYSTEM',
        action: 'WEBHOOK_SIGNATURE_INVALID',
        entityType: 'BillingWebhookEvent',
        afterJson: { provider: 'RAZORPAY' },
      });
      throw new UnauthorizedException('Invalid Razorpay webhook signature');
    }

    const event = JSON.parse(rawBody);
    const eventType = event.event as string;
    const eventKey = eventIdHeader?.trim() || sha256(rawBody);

    const existingEvent = await this.prisma.billingWebhookEvent.findUnique({
      where: { eventKey },
    });
    if (existingEvent && existingEvent.status === 'PROCESSED') {
      return { received: true, duplicate: true, event: eventType };
    }

    const paymentEntity = event.payload?.payment?.entity;
    const qrEntity = event.payload?.qr_code?.entity;

    const payment = await this.prisma.payment.findFirst({
      where: {
        OR: [
          ...(qrEntity?.id ? [{ qrCodeId: qrEntity.id }] : []),
          ...(paymentEntity?.order_id ? [{ providerOrderId: paymentEntity.order_id }] : []),
        ],
      },
    });

    if (payment) {
      try {
        if (eventType === 'qr_code.credited' || eventType === 'payment.captured') {
          if (!paymentEntity) {
            throw new BadRequestException('Missing payment entity in webhook payload');
          }
          await this.activateVerifiedPayment(payment, paymentEntity, `RAZORPAY_WEBHOOK:${eventType}`);
        } else if (eventType === 'payment.failed') {
          await this.prisma.$transaction(async (tx) => {
            await tx.payment.update({
              where: { id: payment.id },
              data: {
                status: 'FAILED',
                notes: paymentEntity?.error_description || 'Payment failed',
              },
            });
            await tx.organization.update({
              where: { id: payment.organizationId },
              data: { subscriptionStatus: SubscriptionStatus.PAYMENT_FAILED },
            });
          });
          await notifyFounders(this.prisma, {
            type: 'FOUNDER_PAYMENT_FAILED',
            title: 'Subscription Payment Failed',
            message: `Payment failed for order ${payment.internalOrderId || payment.providerOrderId}: ${paymentEntity?.error_description || 'Gateway declined'}.`,
            actionUrl: '/founder/revenue',
          });
        } else if (eventType === 'qr_code.closed' && payment.status === 'PENDING') {
          await this.prisma.payment.update({
            where: { id: payment.id },
            data: { status: 'EXPIRED', notes: `QR closed (${qrEntity?.close_reason || 'expired'})` },
          });
        }
      } catch (err: any) {
        await this.prisma.billingWebhookEvent.upsert({
          where: { eventKey },
          update: { status: 'REJECTED', errorMessage: err?.message || 'Webhook rejected' },
          create: {
            eventKey,
            eventType,
            paymentId: payment.id,
            organizationId: payment.organizationId,
            status: 'REJECTED',
            errorMessage: err?.message || 'Webhook rejected',
          },
        });
        throw err;
      }
    }

    await this.prisma.billingWebhookEvent.upsert({
      where: { eventKey },
      update: { status: 'PROCESSED', errorMessage: null },
      create: {
        eventKey,
        eventType,
        paymentId: payment?.id ?? null,
        organizationId: payment?.organizationId ?? null,
        status: 'PROCESSED',
      },
    });

    return { received: true, duplicate: false, event: eventType };
  }
}
