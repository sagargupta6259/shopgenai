import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { SubscriptionStatus, Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import PDFDocument = require('pdfkit');
import Razorpay = require('razorpay');
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestUser } from '../auth/auth.types';
import { generateSecureToken, sha256 } from '../common/crypto.util';
import { notifyFounders } from '../common/founder-notify.util';
import { IntegrationDiagnosticsService } from '../integrations/integrations.service';

export const SUBSCRIPTION_AMOUNT_PAISE = 29900; // Exact ₹299.00
export const SUBSCRIPTION_AMOUNT_INR_STR = '299.00';
export const DEFAULT_INSTAMOJO_PAYMENT_PAGE_URL =
  'https://shopgenai.mojo.page/shopgenai-subscription';
export const DYNAMIC_QR_EXPIRY_SECONDS = 900; // 15 minutes

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional() private readonly integrations?: IntegrationDiagnosticsService,
  ) {}

  protected getRazorpayPublicKeyId(): string | null {
    const keyId =
      process.env.RAZORPAY_KEY_ID?.trim() ||
      process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID?.trim() ||
      '';
    if (!keyId) return null;
    if (keyId.startsWith('rzp_live_') && process.env.RAZORPAY_LIVE_MODE !== 'true') {
      throw new ForbiddenException(
        'Razorpay Live Mode keys (rzp_live_*) are disabled. Use Razorpay Test Mode keys (rzp_test_*).',
      );
    }
    return keyId;
  }

  protected createRazorpayClient(): Razorpay | null {
    const keyId = this.getRazorpayPublicKeyId();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) return null;
    return new Razorpay({ key_id: keyId, key_secret: keySecret });
  }

  protected getInstamojoConfig() {
    const apiKey = process.env.INSTAMOJO_API_KEY?.trim() || '';
    const authToken = process.env.INSTAMOJO_AUTH_TOKEN?.trim() || '';
    const privateSalt = process.env.INSTAMOJO_PRIVATE_SALT?.trim() || '';
    const baseUrl = (
      process.env.INSTAMOJO_BASE_URL?.trim() || 'https://www.instamojo.com/api/1.1'
    ).replace(/\/$/, '');
    const paymentPageUrl =
      process.env.INSTAMOJO_PAYMENT_PAGE_URL?.trim() || DEFAULT_INSTAMOJO_PAYMENT_PAGE_URL;
    const liveEnabled = process.env.INSTAMOJO_LIVE_ENABLED === 'true';
    const mockMode =
      process.env.INSTAMOJO_MOCK_MODE === 'true' && process.env.NODE_ENV !== 'production';
    const isLiveEndpoint =
      /instamojo\.com/i.test(baseUrl) && !/test\.instamojo\.com/i.test(baseUrl);
    const hasCredentials = Boolean(apiKey && authToken);
    const webhookConfigured = Boolean(privateSalt);
    const readyForCheckout =
      mockMode || (hasCredentials && (!isLiveEndpoint || liveEnabled));
    const mode: 'MOCK_TEST' | 'LIVE' | 'SANDBOX' | 'LIVE_DISABLED_PENDING_APPROVAL' | 'UNCONFIGURED' =
      mockMode
        ? 'MOCK_TEST'
        : !hasCredentials
          ? 'UNCONFIGURED'
          : isLiveEndpoint
            ? liveEnabled
              ? 'LIVE'
              : 'LIVE_DISABLED_PENDING_APPROVAL'
            : 'SANDBOX';

    return {
      apiKey,
      authToken,
      privateSalt,
      baseUrl,
      paymentPageUrl,
      liveEnabled,
      mockMode,
      isLiveEndpoint,
      hasCredentials,
      webhookConfigured,
      readyForCheckout,
      mode,
    };
  }

  private getWebOrigin(): string {
    return (process.env.CORS_ORIGIN || 'http://localhost:3000').split(',')[0].trim().replace(/\/$/, '');
  }

  computeInstamojoMac(fields: Record<string, any>, privateSalt: string): string {
    const keys = Object.keys(fields || {})
      .filter((k) => k.toLowerCase() !== 'mac')
      .sort((a, b) => {
        const al = a.toLowerCase();
        const bl = b.toLowerCase();
        return al < bl ? -1 : al > bl ? 1 : 0;
      });
    const message = keys.map((k) => String(fields[k] ?? '')).join('|');
    return crypto.createHmac('sha1', privateSalt).update(message, 'utf8').digest('hex');
  }

  async getPlan() {
    const plan = await this.prisma.plan.upsert({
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
    return {
      ...plan,
      baseAmountInr: 299,
      baseAmountPaise: SUBSCRIPTION_AMOUNT_PAISE,
      taxIncluded: true,
      taxNote: 'All-inclusive ₹299/month INR (applicable taxes included; no hidden surcharge)',
      trialDays: 10,
      singlePlanOnly: true,
    };
  }

  async getSubscriptionStatus(user: RequestUser) {
    const publicKeyId = this.getRazorpayPublicKeyId();
    const razorpayReady = Boolean(this.createRazorpayClient());
    const instamojoCfg = this.getInstamojoConfig();
    const gatewayConfigured = razorpayReady || instamojoCfg.readyForCheckout;
    const razorpayMode = publicKeyId?.startsWith('rzp_test_')
      ? 'TEST'
      : publicKeyId?.startsWith('rzp_live_')
        ? 'LIVE'
        : 'UNCONFIGURED';

    if (user.globalRole === 'FOUNDER_SUPER_ADMIN') {
      return {
        isFounder: true,
        status: SubscriptionStatus.ACTIVE,
        plan: { name: 'Founder Super Admin Permanent Access', priceInr: 0, currency: 'INR' },
        trialDaysRemaining: null,
        payments: [],
        gatewayConfigured,
        razorpayConfigured: razorpayReady,
        razorpayMode,
        instamojoConfigured: instamojoCfg.readyForCheckout,
        instamojoMode: instamojoCfg.mode,
        instamojoLiveEnabled: instamojoCfg.liveEnabled,
        instamojoMockMode: instamojoCfg.mockMode,
        instamojoPaymentPageUrl: instamojoCfg.paymentPageUrl,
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
        trialStartDate: sub?.trialStartDate ?? org?.trialStartsAt ?? null,
        trialEndDate: sub?.trialEndDate ?? org?.trialEndsAt ?? null,
        currentPeriodStart: sub?.currentPeriodStart ?? null,
        currentPeriodEnd: sub?.currentPeriodEnd ?? null,
        nextBillingAt: sub?.nextBillingAt ?? sub?.currentPeriodEnd ?? null,
        autoRenewEnabled: Boolean(sub?.autoRenewEnabled),
        lastFailureReason: sub?.lastFailureReason ?? null,
        lastFailureAt: sub?.lastFailureAt ?? null,
        complimentaryExpiresAt: sub?.complimentaryExpiresAt ?? null,
        plan,
        activePendingOrder,
        payments,
        gatewayConfigured,
        razorpayConfigured: razorpayReady,
        razorpayKeyId: publicKeyId,
        razorpayMode,
        instamojoConfigured: instamojoCfg.readyForCheckout,
        instamojoCredentialsPresent: instamojoCfg.hasCredentials,
        instamojoWebhookConfigured: instamojoCfg.webhookConfigured,
        instamojoMode: instamojoCfg.mode,
        instamojoLiveEnabled: instamojoCfg.liveEnabled,
        instamojoMockMode: instamojoCfg.mockMode,
        instamojoPaymentPageUrl: instamojoCfg.paymentPageUrl,
        renewalMode: sub?.autoRenewEnabled ? 'AUTO_RENEW' : 'MANUAL_MONTHLY',
        taxIncluded: true,
        taxNote: '₹299/month INR (taxes included)',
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

    let qr: { id: string; image_url: string } | null = null;
    try {
      const createdQr = await razorpay.qrCode.create({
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
      qr = { id: createdQr.id, image_url: createdQr.image_url };
    } catch {
      // Razorpay Test Mode accounts often disable QR Codes API; fall back cleanly to standard Razorpay Order Checkout
      qr = null;
    }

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
          qrCodeId: qr?.id ?? null,
          qrImageUrl: qr?.image_url ?? null,
          expiresAt,
          status: 'PENDING',
          notes: qr
            ? `Single-use Dynamic UPI QR created (${qr.id}) for ₹299`
            : `Razorpay Checkout Order created (${rzpOrder.id}) for ₹299`,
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
        qrCodeId: qr?.id ?? null,
        amountPaise: SUBSCRIPTION_AMOUNT_PAISE,
        expiresAt,
      },
    });

    return {
      orderId: internalOrderId,
      razorpayOrderId: rzpOrder.id,
      qrCodeId: qr?.id ?? null,
      qrImageUrl: qr?.image_url ?? null,
      amountPaise: SUBSCRIPTION_AMOUNT_PAISE,
      amountInr: 299,
      currency: 'INR',
      expiresAt,
      status: 'PENDING',
      razorpayKeyId: this.getRazorpayPublicKeyId(),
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
        duplicate: true,
      };
    }

    if (payment.status === 'CAPTURED' && payment.providerPaymentId && payment.providerPaymentId !== rzpPayment.id) {
      throw new ConflictException('Order has already been paid and activated');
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
      await this.prisma.withTenantContext(payment.organizationId, false, (tx) =>
        tx.payment.update({
          where: { id: payment.id },
          data: {
            status: 'FAILED',
            notes: `Rejected: customer organization mismatch (${noteOrgId})`,
          },
        }),
      );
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
      await this.prisma.withTenantContext(payment.organizationId, false, (tx) =>
        tx.payment.update({
          where: { id: payment.id },
          data: {
            status: 'FAILED',
            notes: `Rejected: expected ₹299 (29900 paise), received ${receivedPaise} paise`,
          },
        }),
      );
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
    const duplicate = await this.prisma.withFounderContext((tx) =>
      tx.payment.findUnique({
        where: { providerPaymentId: rzpPayment.id },
      }),
    );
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
      ? await this.prisma.withTenantContext(payment.organizationId, false, (tx) =>
          tx.subscription.findUnique({ where: { id: payment.subscriptionId! } }),
        )
      : null;
    const baseStart =
      existingSub?.currentPeriodEnd &&
      existingSub.currentPeriodEnd > now &&
      existingSub.status === SubscriptionStatus.ACTIVE
        ? existingSub.currentPeriodEnd
        : now;
    const periodEnd = new Date(baseStart);
    periodEnd.setMonth(periodEnd.getMonth() + 1);

    const receiptNumber = `SG-RCP-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-${payment.id.slice(0, 6).toUpperCase()}`;

    let claimed = false;
    try {
      claimed = await this.prisma.withTenantContext(
        payment.organizationId,
        false,
        async (tx): Promise<boolean> => {
        const claimRes = await tx.payment.updateMany({
          where: { id: payment.id, status: { not: 'CAPTURED' } },
          data: {
            providerPaymentId: rzpPayment.id,
            ...(signature ? { providerSignature: signature } : {}),
            status: 'CAPTURED',
            paidAt: now,
            receiptNumber,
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
              nextBillingAt: periodEnd,
              lastFailureReason: null,
              lastFailureAt: null,
              complimentaryExpiresAt: null,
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

    if (this.integrations && payment.submittedByUserId) {
      const payer = await this.prisma.user
        .findUnique({ where: { id: payment.submittedByUserId }, select: { email: true, fullName: true } })
        .catch(() => null);
      if (payer?.email) {
        await this.integrations
          .sendTransactionalEmailIfReady({
            to: payer.email,
            subject: `ShopGen AI Payment Receipt (${receiptNumber}) — ₹299/month`,
            html: `<p>Namaste ${payer.fullName},</p><p>Your ₹299.00 INR payment (<code>${rzpPayment.id}</code>) for ShopGen AI All Access is verified. Receipt: <strong>${receiptNumber}</strong>. Active until ${periodEnd.toDateString()}.</p>`,
            text: `ShopGen AI receipt ${receiptNumber}: Rs 299.00 verified (${rzpPayment.id}). Active until ${periodEnd.toDateString()}.`,
          })
          .catch(() => {});
      }
    }

    return {
      status: 'CAPTURED',
      subscriptionStatus: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: periodEnd,
      gatewayPaymentId: rzpPayment.id,
      receiptNumber,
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

  async createRecurringSubscription(
    user: RequestUser,
    consentGiven: boolean,
    autoRenewConsent: boolean,
  ) {
    if (user.globalRole === 'FOUNDER_SUPER_ADMIN') {
      throw new BadRequestException('Founder Super Admin has permanent free access');
    }
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    if (!consentGiven || !autoRenewConsent) {
      throw new BadRequestException(
        'Explicit customer consent and auto-renewal authorization are required before enabling monthly recurring billing (₹299/month).',
      );
    }

    const razorpay = this.createRazorpayClient();
    if (!razorpay) {
      throw new ServiceUnavailableException({
        code: 'GATEWAY_NOT_CONFIGURED',
        gatewayConfigured: false,
        message:
          'Razorpay merchant API credentials (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET) are not configured on the server.',
      });
    }

    const plan = await this.getPlan();
    const sub = await this.prisma.subscription.findFirst({
      where: { organizationId: user.organizationId },
      orderBy: { createdAt: 'desc' },
    });
    if (!sub) throw new NotFoundException('Subscription record not found');

    let rzpPlanId = process.env.RAZORPAY_PLAN_ID?.trim() || sub.razorpayPlanId || '';
    if (!rzpPlanId) {
      const createdPlan = await razorpay.plans.create({
        period: 'monthly',
        interval: 1,
        item: {
          name: 'ShopGen AI All Access (Monthly)',
          amount: SUBSCRIPTION_AMOUNT_PAISE,
          currency: 'INR',
          description: 'ShopGen AI single-plan monthly subscription (₹299 INR, taxes included)',
        },
      });
      rzpPlanId = createdPlan.id;
    }

    const now = new Date();
    const internalOrderId = `SG-SUB-${Date.now()}-${generateSecureToken(3).toUpperCase()}`;
    const rzpSub = await razorpay.subscriptions.create({
      plan_id: rzpPlanId,
      total_count: 120,
      quantity: 1,
      customer_notify: 1,
      notes: {
        organizationId: user.organizationId,
        subscriptionId: sub.id,
        internalOrderId,
        planCode: plan.code,
        consentAt: now.toISOString(),
      },
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.payment.updateMany({
        where: {
          organizationId: user.organizationId!,
          method: 'RAZORPAY_SUBSCRIPTION',
          status: 'PENDING',
        },
        data: {
          status: 'EXPIRED',
          notes: 'Superseded by new recurring subscription authorization',
        },
      });
      await tx.subscription.update({
        where: { id: sub.id },
        data: {
          razorpayPlanId: rzpPlanId,
          razorpaySubscriptionId: rzpSub.id,
          autoRenewEnabled: true,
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
          method: 'RAZORPAY_SUBSCRIPTION',
          provider: 'RAZORPAY',
          internalOrderId,
          providerOrderId: rzpSub.id,
          status: 'PENDING',
          notes: `Monthly auto-renew subscription checkout initiated (${rzpSub.id}) for ₹299`,
        },
      });
    });

    await this.auditService.log({
      organizationId: user.organizationId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'RAZORPAY_RECURRING_SUBSCRIPTION_CREATED',
      entityType: 'Subscription',
      entityId: sub.id,
      afterJson: {
        razorpaySubscriptionId: rzpSub.id,
        razorpayPlanId: rzpPlanId,
        amountPaise: SUBSCRIPTION_AMOUNT_PAISE,
      },
    });

    return {
      orderId: internalOrderId,
      razorpaySubscriptionId: rzpSub.id,
      razorpayPlanId: rzpPlanId,
      razorpayKeyId: this.getRazorpayPublicKeyId(),
      amountPaise: SUBSCRIPTION_AMOUNT_PAISE,
      amountInr: 299,
      currency: 'INR',
      autoRenewEnabled: true,
      shortUrl: (rzpSub as any).short_url || null,
    };
  }

  async verifyRecurringSubscriptionPayment(
    user: RequestUser,
    dto: { razorpaySubscriptionId: string; razorpayPaymentId: string; razorpaySignature: string },
  ) {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
    const razorpay = this.createRazorpayClient();
    if (!secret || !razorpay) {
      throw new ServiceUnavailableException('Razorpay merchant credentials are not configured');
    }

    const sub = await this.prisma.subscription.findFirst({
      where: {
        organizationId: user.organizationId,
        razorpaySubscriptionId: dto.razorpaySubscriptionId,
      },
    });
    if (!sub) {
      throw new NotFoundException('Subscription authorization record not found');
    }

    // Official Razorpay Subscription checkout signature: HMAC_SHA256(razorpay_payment_id|razorpay_subscription_id)
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${dto.razorpayPaymentId}|${dto.razorpaySubscriptionId}`)
      .digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(dto.razorpaySignature || '', 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new BadRequestException('Invalid Razorpay subscription signature');
    }

    const payment = await this.prisma.payment.findFirst({
      where: {
        organizationId: user.organizationId,
        subscriptionId: sub.id,
        OR: [{ providerOrderId: dto.razorpaySubscriptionId }, { status: 'PENDING' }],
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!payment) {
      throw new NotFoundException('Pending subscription payment record not found');
    }

    const rzpPayment = await razorpay.payments.fetch(dto.razorpayPaymentId);
    const result = await this.activateVerifiedPayment(
      payment,
      rzpPayment,
      'RAZORPAY_SUBSCRIPTION_SIGNATURE',
      dto.razorpaySignature,
    );

    await this.prisma.subscription.update({
      where: { id: sub.id },
      data: { autoRenewEnabled: true, consentGiven: true },
    });

    return {
      status: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: result.currentPeriodEnd,
      receiptNumber: result.receiptNumber,
      autoRenewEnabled: true,
    };
  }

  async generateSubscriptionReceiptPdf(
    user: RequestUser,
    paymentId: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }

    const payment = await this.prisma.payment.findFirst({
      where: {
        id: paymentId,
        organizationId: user.organizationId,
        subscriptionId: { not: null },
      },
      include: {
        organization: { select: { name: true } },
        subscription: { include: { plan: true } },
      },
    });
    if (!payment) {
      throw new NotFoundException('Subscription payment receipt not found');
    }
    if (!['CAPTURED', 'REFUNDED'].includes(payment.status)) {
      throw new BadRequestException('Receipts are available only for verified or refunded payments');
    }

    const receiptNo =
      payment.receiptNumber ||
      `SG-RCP-${payment.createdAt.getFullYear()}-${payment.id.slice(0, 6).toUpperCase()}`;

    const buffer = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ margin: 48, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(20).fillColor('#064e3b').text('ShopGen AI — Subscription Receipt');
      doc.moveDown(0.3);
      doc.fontSize(10).fillColor('#475569').text('AI Business Operating System • Official SaaS Tax Receipt');
      doc.moveDown(1);

      doc.fontSize(11).fillColor('#0f172a');
      doc.text(`Receipt Number: ${receiptNo}`);
      doc.text(`Organization: ${payment.organization?.name || 'Customer Organization'}`);
      doc.text(`Plan: ${payment.subscription?.plan?.name || 'ShopGen AI All Access'} (Single Plan)`);
      doc.text(`Billing Amount: Rs ${Number(payment.amount).toFixed(2)} INR (All taxes included)`);
      doc.text(`Payment Status: ${payment.status}`);
      doc.text(`Method: ${payment.method}`);
      doc.text(`Internal Order ID: ${payment.internalOrderId || '—'}`);
      doc.text(`Gateway Payment ID: ${payment.providerPaymentId || '—'}`);
      doc.text(`Paid On: ${(payment.paidAt || payment.createdAt).toISOString()}`);
      if (payment.status === 'REFUNDED') {
        doc.moveDown(0.5).fillColor('#be123c').text(`Refunded: ${payment.refundReason || payment.notes || 'Processed'}`);
      }

      doc.moveDown(1.5).fontSize(9).fillColor('#64748b').text(
        'Generated automatically by ShopGen AI. SaaS subscription collections are strictly separate from customer invoice payments.',
      );
      doc.end();
    });

    return {
      buffer,
      filename: `${receiptNo.replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf`,
    };
  }

  async getBillingSummaryExport(user: RequestUser) {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    const status = await this.getSubscriptionStatus(user);
    return {
      exportedAt: new Date().toISOString(),
      organizationId: user.organizationId,
      planPriceInr: 299,
      subscriptionStatus: status.status,
      trialDaysRemaining: status.trialDaysRemaining,
      currentPeriodEnd: status.currentPeriodEnd,
      payments: status.payments.map((p: any) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        amountInr: Number(p.amount),
        currency: p.currency,
        method: p.method,
        status: p.status,
        internalOrderId: p.internalOrderId,
        providerPaymentId: p.providerPaymentId,
        paidAt: p.paidAt,
        createdAt: p.createdAt,
      })),
    };
  }

  async cancelSubscription(user: RequestUser, reason?: string) {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    const now = new Date();

    const latestSub = await this.prisma.subscription.findFirst({
      where: { organizationId: user.organizationId },
      orderBy: { createdAt: 'desc' },
    });

    if (latestSub?.razorpaySubscriptionId) {
      const razorpay = this.createRazorpayClient();
      if (razorpay) {
        try {
          await razorpay.subscriptions.cancel(latestSub.razorpaySubscriptionId, false);
        } catch {
          // Proceed cleanly if already cancelled or cancelled outside gateway sandbox
        }
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: user.organizationId! },
        data: { subscriptionStatus: SubscriptionStatus.CANCELLED },
      });
      await tx.subscription.updateMany({
        where: { organizationId: user.organizationId! },
        data: {
          status: SubscriptionStatus.CANCELLED,
          autoRenewEnabled: false,
          cancelledAt: now,
          notes: reason || 'Cancelled by owner',
        },
      });
      await tx.notification.create({
        data: {
          organizationId: user.organizationId!,
          userId: user.id,
          type: 'SUBSCRIPTION_CANCELLED',
          title: 'Subscription Cancelled',
          message:
            'Your ₹299/month ShopGen AI subscription has been cancelled. Your business data stays safely preserved and exportable.',
          actionUrl: '/dashboard/subscription',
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

    await notifyFounders(this.prisma, {
      type: 'FOUNDER_SUBSCRIPTION_CANCELLED',
      title: 'Customer Subscription Cancelled',
      message: `Organization ${user.organizationId} cancelled its ₹299/month plan (${reason || 'owner request'}).`,
      actionUrl: '/founder/subscriptions',
    });

    return { status: SubscriptionStatus.CANCELLED, cancelledAt: now };
  }

  async recordClientCheckoutEvent(
    user: RequestUser,
    dto: {
      orderOrSubscriptionId: string;
      outcome: 'FAILED' | 'CANCELLED';
      reason?: string;
      gatewayPaymentId?: string;
    },
  ) {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    const refId = (dto.orderOrSubscriptionId || '').trim();
    if (!refId) {
      throw new BadRequestException('orderOrSubscriptionId is required');
    }
    if (!['FAILED', 'CANCELLED'].includes(dto.outcome)) {
      throw new BadRequestException('Invalid checkout outcome');
    }

    const payment = await this.prisma.payment.findFirst({
      where: {
        organizationId: user.organizationId,
        OR: [{ providerOrderId: refId }, { internalOrderId: refId }],
      },
    });
    if (!payment) {
      throw new NotFoundException('Payment order not found for this organization');
    }

    if (payment.status === 'CAPTURED') {
      return {
        status: 'CAPTURED',
        unchanged: true,
        message: 'Payment was already captured and verified on server.',
      };
    }

    const nextStatus = dto.outcome === 'CANCELLED' ? 'CANCELLED' : 'FAILED';
    const noteText =
      dto.reason?.trim().slice(0, 240) ||
      (dto.outcome === 'CANCELLED'
        ? 'Customer closed Razorpay Checkout before completing payment'
        : 'Payment failed in Razorpay Checkout');

    await this.prisma.withTenantContext(user.organizationId, false, async (tx) => {
      await tx.payment.updateMany({
        where: { id: payment.id, status: { not: 'CAPTURED' } },
        data: {
          status: nextStatus,
          notes: noteText,
        },
      });
      if (dto.outcome === 'FAILED' && payment.subscriptionId) {
        await tx.subscription.update({
          where: { id: payment.subscriptionId },
          data: {
            lastFailureReason: noteText,
            lastFailureAt: new Date(),
          },
        });
      }
    });

    await this.auditService.log({
      organizationId: user.organizationId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action:
        dto.outcome === 'CANCELLED'
          ? 'CHECKOUT_CANCELLED_BY_USER'
          : 'CHECKOUT_PAYMENT_FAILED',
      entityType: 'Payment',
      entityId: payment.id,
      afterJson: {
        orderOrSubscriptionId: refId,
        outcome: nextStatus,
        reason: noteText,
        gatewayPaymentId: dto.gatewayPaymentId || null,
      },
    });

    return {
      status: nextStatus,
      orderId: payment.internalOrderId || payment.providerOrderId,
      canRetry: true,
      message: noteText,
    };
  }

  async createInstamojoPaymentRequest(user: RequestUser, consentGiven: boolean) {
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

    const cfg = this.getInstamojoConfig();
    if (!cfg.mockMode && !cfg.hasCredentials) {
      throw new ServiceUnavailableException({
        code: 'INSTAMOJO_NOT_CONFIGURED',
        instamojoConfigured: false,
        message:
          'Instamojo API credentials (INSTAMOJO_API_KEY and INSTAMOJO_AUTH_TOKEN) are not configured on the server.',
      });
    }
    if (!cfg.mockMode && cfg.isLiveEndpoint && !cfg.liveEnabled) {
      throw new ForbiddenException(
        'Instamojo live payments are disabled until production activation is approved (INSTAMOJO_LIVE_ENABLED=false).',
      );
    }

    const [plan, sub, payer] = await Promise.all([
      this.getPlan(),
      this.prisma.subscription.findFirst({
        where: { organizationId: user.organizationId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.findUnique({
        where: { id: user.id },
        select: { id: true, email: true, fullName: true, phone: true },
      }),
    ]);
    if (!sub) throw new NotFoundException('Subscription record not found');

    const internalOrderId = `SG-IMOJO-${Date.now()}-${generateSecureToken(3).toUpperCase()}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + DYNAMIC_QR_EXPIRY_SECONDS * 1000);
    const webOrigin = this.getWebOrigin();
    const redirectUrl = `${webOrigin}/dashboard/subscription?gateway=instamojo&orderId=${encodeURIComponent(internalOrderId)}`;
    const purpose = `ShopGen AI All Access (1 Month) - ${internalOrderId}`;

    let paymentRequestId = '';
    let checkoutUrl = '';

    if (cfg.mockMode) {
      paymentRequestId = `PR_MOCK_${generateSecureToken(8)}`;
      checkoutUrl = `${webOrigin}/dashboard/subscription?gateway=instamojo&mockCheckout=1&orderId=${encodeURIComponent(internalOrderId)}&payment_request_id=${encodeURIComponent(paymentRequestId)}`;
    } else {
      const form = new URLSearchParams();
      form.set('purpose', purpose);
      form.set('amount', SUBSCRIPTION_AMOUNT_INR_STR);
      form.set('buyer_name', (payer?.fullName || user.fullName || 'ShopGen AI Customer').slice(0, 75));
      if (payer?.email || user.email) {
        form.set('email', (payer?.email || user.email).trim());
      }
      const digitsPhone = (payer?.phone || '').replace(/\D/g, '');
      if (digitsPhone.length >= 10) {
        form.set('phone', digitsPhone.slice(-10));
      }
      form.set('redirect_url', redirectUrl);
      form.set('send_email', 'False');
      form.set('send_sms', 'False');
      form.set('allow_repeated_payments', 'False');

      const publicWebhookBase = process.env.PUBLIC_API_URL?.trim()?.replace(/\/$/, '');
      if (publicWebhookBase && /^https:\/\//i.test(publicWebhookBase)) {
        form.set('webhook', `${publicWebhookBase}/api/webhooks/instamojo`);
      }

      const res = await fetch(`${cfg.baseUrl}/payment-requests/`, {
        method: 'POST',
        headers: {
          'X-Api-Key': cfg.apiKey,
          'X-Auth-Token': cfg.authToken,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: AbortSignal.timeout(12000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.payment_request?.id || !data?.payment_request?.longurl) {
        throw new BadRequestException(
          typeof data?.message === 'string'
            ? data.message
            : 'Instamojo could not create payment request',
        );
      }
      paymentRequestId = String(data.payment_request.id);
      checkoutUrl = String(data.payment_request.longurl);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.payment.updateMany({
        where: {
          organizationId: user.organizationId!,
          provider: 'INSTAMOJO',
          status: 'PENDING',
        },
        data: {
          status: 'EXPIRED',
          notes: 'Superseded by new Instamojo payment request',
        },
      });
      await tx.subscription.update({
        where: { id: sub.id },
        data: {
          autoRenewEnabled: false,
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
          method: 'INSTAMOJO',
          provider: 'INSTAMOJO',
          internalOrderId,
          providerOrderId: paymentRequestId,
          expiresAt,
          status: 'PENDING',
          notes: `Instamojo 1-month subscription request (${paymentRequestId}) for ₹299`,
        },
      });
    });

    await this.auditService.log({
      organizationId: user.organizationId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'INSTAMOJO_PAYMENT_REQUEST_CREATED',
      entityType: 'Payment',
      entityId: internalOrderId,
      afterJson: {
        internalOrderId,
        paymentRequestId,
        amountPaise: SUBSCRIPTION_AMOUNT_PAISE,
        renewalMode: 'MANUAL_MONTHLY',
        mockMode: cfg.mockMode,
      },
    });

    return {
      orderId: internalOrderId,
      paymentRequestId,
      checkoutUrl,
      paymentPageUrl: cfg.paymentPageUrl,
      amountPaise: SUBSCRIPTION_AMOUNT_PAISE,
      amountInr: 299,
      currency: 'INR',
      expiresAt,
      status: 'PENDING',
      renewalMode: 'MANUAL_MONTHLY',
      mockMode: cfg.mockMode,
    };
  }

  async verifyInstamojoPayment(
    user: RequestUser,
    dto: {
      paymentRequestId: string;
      paymentId: string;
      mockOutcome?: 'Credit' | 'Failed';
      mockAmountInr?: number;
    },
  ) {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    const prId = (dto.paymentRequestId || '').trim();
    const payId = (dto.paymentId || '').trim();
    if (!prId || !payId) {
      throw new BadRequestException('paymentRequestId and paymentId are required');
    }

    const cfg = this.getInstamojoConfig();
    if (!cfg.mockMode && !cfg.hasCredentials) {
      throw new ServiceUnavailableException(
        'Instamojo API credentials are not configured on the server.',
      );
    }
    if (!cfg.mockMode && cfg.isLiveEndpoint && !cfg.liveEnabled) {
      throw new ForbiddenException(
        'Instamojo live payments are disabled until production activation is approved (INSTAMOJO_LIVE_ENABLED=false).',
      );
    }

    const payment = await this.prisma.payment.findFirst({
      where: {
        organizationId: user.organizationId,
        provider: 'INSTAMOJO',
        providerOrderId: prId,
      },
    });
    if (!payment) {
      throw new NotFoundException('Instamojo payment request not found for this organization');
    }

    if (payment.status === 'CAPTURED' && payment.providerPaymentId === payId) {
      const sub = payment.subscriptionId
        ? await this.prisma.subscription.findUnique({ where: { id: payment.subscriptionId } })
        : null;
      return {
        status: SubscriptionStatus.ACTIVE,
        duplicate: true,
        currentPeriodEnd: sub?.currentPeriodEnd ?? null,
        renewalMode: 'MANUAL_MONTHLY',
        message: 'Payment already verified. Subscription is active.',
      };
    }

    if (payment.status === 'CAPTURED' && payment.providerPaymentId && payment.providerPaymentId !== payId) {
      throw new ConflictException('Order has already been paid and activated');
    }

    let remoteStatus = '';
    let remoteAmountPaise = 0;
    let remoteCurrency = 'INR';

    if (cfg.mockMode) {
      remoteStatus = dto.mockOutcome === 'Failed' ? 'Failed' : 'Credit';
      const amtInr = dto.mockAmountInr !== undefined ? Number(dto.mockAmountInr) : 299;
      remoteAmountPaise = Math.round(amtInr * 100);
      remoteCurrency = 'INR';
    } else {
      const res = await fetch(
        `${cfg.baseUrl}/payment-requests/${encodeURIComponent(prId)}/${encodeURIComponent(payId)}/`,
        {
          method: 'GET',
          headers: {
            'X-Api-Key': cfg.apiKey,
            'X-Auth-Token': cfg.authToken,
          },
          signal: AbortSignal.timeout(12000),
        },
      );
      const data: any = await res.json().catch(() => ({}));
      const remoteReq = data?.payment_request;
      const remotePay = remoteReq?.payment;
      if (!res.ok || !data?.success || !remotePay) {
        throw new BadRequestException('Unable to verify payment status with Instamojo gateway');
      }
      if (String(remoteReq.id) !== prId || String(remotePay.payment_id) !== payId) {
        throw new BadRequestException('Instamojo payment request or payment ID mismatch');
      }
      remoteStatus = String(remotePay.status || '');
      remoteAmountPaise = Math.round(Number(remotePay.amount) * 100);
      remoteCurrency = String(remotePay.currency || 'INR');
    }

    if (remoteStatus !== 'Credit') {
      const failReason = `Instamojo payment not credited (status: ${remoteStatus || 'Failed'})`;
      await this.prisma.withTenantContext(user.organizationId, false, async (tx) => {
        await tx.payment.updateMany({
          where: { id: payment.id, status: { not: 'CAPTURED' } },
          data: { status: 'FAILED', notes: failReason },
        });
        if (payment.subscriptionId) {
          await tx.subscription.update({
            where: { id: payment.subscriptionId },
            data: { lastFailureReason: failReason, lastFailureAt: new Date() },
          });
        }
      });
      throw new BadRequestException(failReason);
    }

    const result = await this.activateVerifiedPayment(
      payment,
      {
        id: payId,
        amount: remoteAmountPaise,
        currency: remoteCurrency,
        status: 'captured',
        order_id: prId,
        notes: { organizationId: payment.organizationId },
      },
      cfg.mockMode ? 'INSTAMOJO_MOCK_VERIFICATION' : 'INSTAMOJO_SERVER_VERIFICATION',
    );

    if (payment.subscriptionId) {
      await this.prisma.withTenantContext(user.organizationId, false, (tx) =>
        tx.subscription.update({
          where: { id: payment.subscriptionId! },
          data: { autoRenewEnabled: false },
        }),
      );
    }

    return {
      status: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: result.currentPeriodEnd,
      receiptNumber: result.receiptNumber,
      renewalMode: 'MANUAL_MONTHLY',
      message: 'Instamojo payment verified! One month of ShopGen AI All Access is now active.',
    };
  }

  async handleInstamojoWebhook(payload: Record<string, any>, rawBody?: string) {
    const cfg = this.getInstamojoConfig();
    if (!cfg.privateSalt) {
      throw new BadRequestException('INSTAMOJO_PRIVATE_SALT not configured');
    }
    const providedMac = typeof payload?.mac === 'string' ? payload.mac.trim() : '';
    if (!providedMac) {
      throw new UnauthorizedException('Missing Instamojo webhook MAC signature');
    }

    const expectedMac = this.computeInstamojoMac(payload, cfg.privateSalt);
    const a = Buffer.from(expectedMac.toLowerCase(), 'utf8');
    const b = Buffer.from(providedMac.toLowerCase(), 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      await this.auditService.log({
        actorRole: 'SYSTEM',
        action: 'WEBHOOK_SIGNATURE_INVALID',
        entityType: 'BillingWebhookEvent',
        afterJson: { provider: 'INSTAMOJO' },
      });
      throw new UnauthorizedException('Invalid Instamojo webhook MAC signature');
    }

    const paymentId = String(payload.payment_id || '').trim();
    const paymentRequestId = String(payload.payment_request_id || '').trim();
    const status = String(payload.status || '').trim();
    const purpose = String(payload.purpose || '');
    const eventType = `instamojo.payment.${(status || 'unknown').toLowerCase()}`;
    const eventKey = paymentId
      ? `instamojo:${paymentId}:${status.toLowerCase()}`
      : `instamojo:${sha256(rawBody || JSON.stringify(payload))}`;

    const existingEvent = await this.prisma.billingWebhookEvent.findUnique({
      where: { eventKey },
    });
    if (existingEvent && existingEvent.status === 'PROCESSED') {
      return { received: true, duplicate: true, event: eventType };
    }

    const orderRefMatch = purpose.match(/\b(SG-IMOJO-[A-Z0-9-]+)\b/);
    const lookupOr: Array<Record<string, any>> = [];
    if (paymentRequestId) lookupOr.push({ providerOrderId: paymentRequestId });
    if (orderRefMatch?.[1]) lookupOr.push({ internalOrderId: orderRefMatch[1] });

    const payment =
      lookupOr.length > 0
        ? await this.prisma.withFounderContext((tx) =>
            tx.payment.findFirst({
              where: { provider: 'INSTAMOJO', OR: lookupOr },
            }),
          )
        : null;

    const resolvedOrgId = payment?.organizationId ?? null;

    try {
      if (payment) {
        if (status === 'Credit') {
          if (!paymentId) {
            throw new BadRequestException('Missing payment_id in Instamojo Credit webhook');
          }
          const amountPaise = Math.round(Number(payload.amount) * 100);
          await this.activateVerifiedPayment(
            payment,
            {
              id: paymentId,
              amount: amountPaise,
              currency: String(payload.currency || 'INR'),
              status: 'captured',
              order_id: paymentRequestId || payment.providerOrderId,
              notes: { organizationId: payment.organizationId },
            },
            'INSTAMOJO_WEBHOOK:Credit',
            providedMac,
          );
          if (payment.subscriptionId) {
            await this.prisma.withTenantContext(payment.organizationId, false, (tx) =>
              tx.subscription.update({
                where: { id: payment.subscriptionId! },
                data: { autoRenewEnabled: false },
              }),
            );
          }
        } else {
          const reason = `Instamojo payment failed (status: ${status || 'Failed'})`;
          await this.prisma.withTenantContext(payment.organizationId, false, async (tx) => {
            await tx.payment.updateMany({
              where: { id: payment.id, status: { not: 'CAPTURED' } },
              data: { status: 'FAILED', notes: reason },
            });
            if (payment.subscriptionId) {
              await tx.subscription.update({
                where: { id: payment.subscriptionId },
                data: { lastFailureReason: reason, lastFailureAt: new Date() },
              });
            }
            await tx.organization.update({
              where: { id: payment.organizationId },
              data: { subscriptionStatus: SubscriptionStatus.PAYMENT_FAILED },
            });
            await tx.notification.create({
              data: {
                organizationId: payment.organizationId,
                type: 'PAYMENT_FAILED',
                title: 'Instamojo Subscription Payment Failed',
                message: `Your ₹299/month Instamojo payment attempt did not succeed (${status || 'Failed'}). Retry safely from Subscription & Billing.`,
                actionUrl: '/dashboard/subscription',
              },
            });
          });
        }
      }
    } catch (err: any) {
      await this.prisma.billingWebhookEvent.upsert({
        where: { eventKey },
        update: { status: 'REJECTED', errorMessage: err?.message || 'Instamojo webhook rejected' },
        create: {
          eventKey,
          eventType,
          paymentId: payment?.id ?? null,
          organizationId: resolvedOrgId,
          status: 'REJECTED',
          errorMessage: err?.message || 'Instamojo webhook rejected',
        },
      });
      throw err;
    }

    await this.prisma.billingWebhookEvent.upsert({
      where: { eventKey },
      update: { status: 'PROCESSED', errorMessage: null },
      create: {
        eventKey,
        eventType,
        paymentId: payment?.id ?? null,
        organizationId: resolvedOrgId,
        status: 'PROCESSED',
      },
    });

    return { received: true, duplicate: false, event: eventType };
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
    const subEntity = event.payload?.subscription?.entity;
    const refundEntity = event.payload?.refund?.entity;

    const orderOrQrMatches = [
      ...(qrEntity?.id ? [{ qrCodeId: qrEntity.id }] : []),
      ...(paymentEntity?.order_id ? [{ providerOrderId: paymentEntity.order_id }] : []),
      ...(eventType === 'refund.processed' && refundEntity?.payment_id
        ? [{ providerPaymentId: refundEntity.payment_id }]
        : []),
    ];

    let payment =
      orderOrQrMatches.length > 0
        ? await this.prisma.withFounderContext((tx) =>
            tx.payment.findFirst({
              where: { OR: orderOrQrMatches },
            }),
          )
        : null;

    const matchedSub = subEntity?.id
      ? await this.prisma.withFounderContext((tx) =>
          tx.subscription.findFirst({
            where: { razorpaySubscriptionId: subEntity.id },
            orderBy: { createdAt: 'desc' },
          }),
        )
      : null;

    let resolvedOrgId: string | null = payment?.organizationId ?? matchedSub?.organizationId ?? null;

    try {
      if (eventType === 'subscription.charged') {
        if (!paymentEntity || !matchedSub) {
          throw new BadRequestException('Missing subscription or payment entity for renewal charge');
        }
        if (!payment) {
          // Monthly recurring renewal charge: stage pending record first so activateVerifiedPayment validates ₹299 + unique ref
          const internalOrderId = `SG-REN-${Date.now()}-${generateSecureToken(3).toUpperCase()}`;
          payment = await this.prisma.withTenantContext(matchedSub.organizationId, false, (tx) =>
            tx.payment.create({
              data: {
                organizationId: matchedSub.organizationId,
                subscriptionId: matchedSub.id,
                amount: 299.0,
                currency: 'INR',
                method: 'RAZORPAY_SUBSCRIPTION',
                provider: 'RAZORPAY',
                internalOrderId,
                providerOrderId: paymentEntity.order_id || subEntity.id,
                status: 'PENDING',
                notes: `Monthly auto-renewal charge webhook (${subEntity.id})`,
              },
            }),
          );
          resolvedOrgId = matchedSub.organizationId;
        }
        await this.activateVerifiedPayment(payment, paymentEntity, `RAZORPAY_WEBHOOK:${eventType}`);
      } else if (eventType === 'subscription.authenticated' || eventType === 'subscription.activated') {
        if (matchedSub) {
          await this.prisma.withTenantContext(matchedSub.organizationId, false, (tx) =>
            tx.subscription.update({
              where: { id: matchedSub.id },
              data: { autoRenewEnabled: true, consentGiven: true },
            }),
          );
        }
      } else if (eventType === 'subscription.pending' || eventType === 'subscription.halted') {
        if (matchedSub) {
          const nextStatus =
            eventType === 'subscription.halted'
              ? SubscriptionStatus.SUSPENDED
              : SubscriptionStatus.PAST_DUE;
          const failReason =
            paymentEntity?.error_description ||
            (eventType === 'subscription.halted'
              ? 'Recurring subscription halted after repeated renewal failures'
              : 'Recurring payment past due — update payment method or pay manually');
          await this.prisma.withTenantContext(matchedSub.organizationId, false, async (tx) => {
            await tx.subscription.update({
              where: { id: matchedSub.id },
              data: {
                status: nextStatus,
                lastFailureReason: failReason,
                lastFailureAt: new Date(),
              },
            });
            await tx.organization.update({
              where: { id: matchedSub.organizationId },
              data: { subscriptionStatus: nextStatus },
            });
            await tx.notification.create({
              data: {
                organizationId: matchedSub.organizationId,
                type: 'PAYMENT_FAILED',
                title: nextStatus === SubscriptionStatus.SUSPENDED ? 'Subscription Suspended' : 'Subscription Payment Past Due',
                message: failReason,
                actionUrl: '/dashboard/subscription',
              },
            });
          });
          await notifyFounders(this.prisma, {
            type: 'FOUNDER_PAYMENT_FAILED',
            title: `Subscription ${nextStatus}`,
            message: `${matchedSub.organizationId} transitioned to ${nextStatus}: ${failReason}`,
            actionUrl: '/founder/subscriptions',
          });
        }
      } else if (eventType === 'subscription.cancelled') {
        if (matchedSub) {
          await this.prisma.withTenantContext(matchedSub.organizationId, false, async (tx) => {
            await tx.subscription.update({
              where: { id: matchedSub.id },
              data: {
                status: SubscriptionStatus.CANCELLED,
                autoRenewEnabled: false,
                cancelledAt: new Date(),
              },
            });
            await tx.organization.update({
              where: { id: matchedSub.organizationId },
              data: { subscriptionStatus: SubscriptionStatus.CANCELLED },
            });
          });
        }
      } else if (eventType === 'refund.processed' && payment) {
        await this.prisma.withTenantContext(payment.organizationId, false, async (tx) => {
          await tx.payment.update({
            where: { id: payment!.id },
            data: {
              status: 'REFUNDED',
              refundedAt: new Date(),
              refundReason: refundEntity?.notes?.reason || 'Refund processed by Razorpay',
              notes: `Razorpay refund processed (${refundEntity?.id || 'webhook'})`,
            },
          });
          await tx.notification.create({
            data: {
              organizationId: payment!.organizationId,
              type: 'PAYMENT_REFUNDED',
              title: 'Subscription Payment Refunded',
              message: `Refund processed for ₹${Number(payment!.amount).toFixed(2)} (${refundEntity?.id || payment!.providerPaymentId || ''}).`,
              actionUrl: '/dashboard/subscription',
            },
          });
        });
      } else if (payment) {
        if (eventType === 'qr_code.credited' || eventType === 'payment.captured') {
          if (!paymentEntity) {
            throw new BadRequestException('Missing payment entity in webhook payload');
          }
          await this.activateVerifiedPayment(payment, paymentEntity, `RAZORPAY_WEBHOOK:${eventType}`);
        } else if (eventType === 'payment.failed') {
          const reason = paymentEntity?.error_description || 'Payment failed';
          await this.prisma.withTenantContext(payment.organizationId, false, async (tx) => {
            await tx.payment.update({
              where: { id: payment!.id },
              data: { status: 'FAILED', notes: reason },
            });
            if (payment!.subscriptionId) {
              await tx.subscription.update({
                where: { id: payment!.subscriptionId },
                data: { lastFailureReason: reason, lastFailureAt: new Date() },
              });
            }
            await tx.organization.update({
              where: { id: payment!.organizationId },
              data: { subscriptionStatus: SubscriptionStatus.PAYMENT_FAILED },
            });
            await tx.notification.create({
              data: {
                organizationId: payment!.organizationId,
                type: 'PAYMENT_FAILED',
                title: 'Subscription Payment Failed',
                message: `Your ₹299/month payment attempt failed (${reason}). Retry checkout safely from Subscription & Billing.`,
                actionUrl: '/dashboard/subscription',
              },
            });
          });
          await notifyFounders(this.prisma, {
            type: 'FOUNDER_PAYMENT_FAILED',
            title: 'Subscription Payment Failed',
            message: `Payment failed for order ${payment.internalOrderId || payment.providerOrderId}: ${reason}.`,
            actionUrl: '/founder/revenue',
          });
        } else if (eventType === 'qr_code.closed' && payment.status === 'PENDING') {
          await this.prisma.withTenantContext(payment.organizationId, false, (tx) =>
            tx.payment.update({
              where: { id: payment!.id },
              data: { status: 'EXPIRED', notes: `QR closed (${qrEntity?.close_reason || 'expired'})` },
            }),
          );
        }
      }
    } catch (err: any) {
      await this.prisma.billingWebhookEvent.upsert({
        where: { eventKey },
        update: { status: 'REJECTED', errorMessage: err?.message || 'Webhook rejected' },
        create: {
          eventKey,
          eventType,
          paymentId: payment?.id ?? null,
          organizationId: resolvedOrgId,
          status: 'REJECTED',
          errorMessage: err?.message || 'Webhook rejected',
        },
      });
      throw err;
    }

    await this.prisma.billingWebhookEvent.upsert({
      where: { eventKey },
      update: { status: 'PROCESSED', errorMessage: null },
      create: {
        eventKey,
        eventType,
        paymentId: payment?.id ?? null,
        organizationId: resolvedOrgId,
        status: 'PROCESSED',
      },
    });

    return { received: true, duplicate: false, event: eventType };
  }
}
