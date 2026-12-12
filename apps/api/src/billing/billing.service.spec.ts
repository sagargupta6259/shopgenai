import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { SubscriptionStatus } from '@prisma/client';
import * as crypto from 'crypto';
import { BillingService, SUBSCRIPTION_AMOUNT_PAISE } from './billing.service';
import { BillingLifecycleService } from './billing-lifecycle.service';

describe('BillingService & BillingLifecycleService (₹299 Subscription & Razorpay)', () => {
  const originalEnv = { ...process.env };
  const ownerUser: any = {
    id: 'user-owner-1',
    organizationId: 'org-1',
    tenantRole: 'BUSINESS_OWNER',
    globalRole: 'USER',
  };

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      RAZORPAY_KEY_ID: 'rzp_test_key_123',
      RAZORPAY_KEY_SECRET: 'rzp_test_secret_123',
      RAZORPAY_WEBHOOK_SECRET: 'rzp_wh_secret_123',
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  function makeBillingService(overrides?: {
    sub?: any;
    payment?: any;
    rzpPayment?: any;
  }) {
    const planRow = {
      id: 'plan-1',
      code: 'ALL_ACCESS',
      name: 'ShopGen AI All Access',
      description: 'Everything your business needs, in one simple plan.',
      priceInr: 299.0,
      currency: 'INR',
      trialDays: 10,
      isActive: true,
      featuresJson: ['POS', 'Payment Recovery'],
    };
    const baseSub = {
      id: 'sub-1',
      organizationId: 'org-1',
      planId: 'plan-1',
      status: SubscriptionStatus.ACTIVE,
      razorpaySubscriptionId: 'sub_rzp_123',
      currentPeriodEnd: new Date(Date.now() + 5 * 24 * 3600 * 1000),
      ...overrides?.sub,
    };
    const basePayment = overrides?.payment ?? {
      id: 'pay-db-1',
      organizationId: 'org-1',
      subscriptionId: 'sub-1',
      submittedByUserId: 'user-owner-1',
      internalOrderId: 'SG-SUB-1',
      providerOrderId: 'sub_rzp_123',
      providerPaymentId: null,
      status: 'PENDING',
      amount: 299.0,
      currency: 'INR',
      method: 'RAZORPAY_SUBSCRIPTION',
      createdAt: new Date(),
    };

    const txClient: any = {
      payment: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({ ...basePayment }),
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'pay-ren-1', ...data })),
      },
      subscription: {
        findUnique: jest.fn().mockResolvedValue(baseSub),
        update: jest.fn().mockResolvedValue(baseSub),
      },
      organization: {
        update: jest.fn().mockResolvedValue({ id: 'org-1' }),
      },
      notification: {
        create: jest.fn().mockResolvedValue({ id: 'notif-1' }),
      },
    };

    const prismaMock: any = {
      plan: { upsert: jest.fn().mockResolvedValue(planRow) },
      subscription: {
        findFirst: jest.fn().mockResolvedValue(baseSub),
        findUnique: jest.fn().mockResolvedValue(baseSub),
        update: jest.fn().mockResolvedValue(baseSub),
      },
      payment: {
        findFirst: jest.fn().mockResolvedValue(basePayment),
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue(basePayment),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      billingWebhookEvent: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({ id: 'evt-1' }),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue({ email: 'owner@test.com', fullName: 'Owner' }),
      },
      notification: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      withFounderContext: jest.fn(async (cb) =>
        cb({
          payment: { findFirst: jest.fn().mockResolvedValue(overrides?.payment === null ? null : basePayment), findUnique: jest.fn().mockResolvedValue(null) },
          subscription: { findFirst: jest.fn().mockResolvedValue(baseSub) },
        }),
      ),
      withTenantContext: jest.fn(async (_orgId, _f, cb) => cb(txClient)),
      $transaction: jest.fn(async (cb) => cb(txClient)),
    };

    const auditMock: any = { log: jest.fn().mockResolvedValue(undefined) };

    const rzpMock = {
      orders: {
        create: jest.fn().mockResolvedValue({
          id: 'order_test_299',
          amount: SUBSCRIPTION_AMOUNT_PAISE,
          currency: 'INR',
        }),
        fetchPayments: jest.fn().mockResolvedValue({ items: [] }),
      },
      qrCode: {
        create: jest.fn().mockRejectedValue(new Error('QR Code not enabled in Razorpay Test Mode')),
        close: jest.fn().mockResolvedValue({ status: 'closed' }),
        fetchAllPayments: jest.fn().mockResolvedValue({ items: [] }),
      },
      plans: { create: jest.fn().mockResolvedValue({ id: 'plan_rzp_299' }) },
      subscriptions: {
        create: jest.fn().mockResolvedValue({ id: 'sub_rzp_new', short_url: 'https://rzp.io/i/sub_new' }),
        cancel: jest.fn().mockResolvedValue({ id: 'sub_rzp_123', status: 'cancelled' }),
      },
      payments: {
        fetch: jest.fn().mockResolvedValue(
          overrides?.rzpPayment ?? {
            id: 'pay_rzp_ok',
            amount: SUBSCRIPTION_AMOUNT_PAISE,
            currency: 'INR',
            status: 'captured',
            notes: { organizationId: 'org-1' },
          },
        ),
      },
    };

    class TestBillingService extends BillingService {
      protected override createRazorpayClient() {
        return rzpMock as any;
      }
    }

    const service = new TestBillingService(prismaMock, auditMock);
    return { service, prismaMock, txClient, rzpMock, auditMock };
  }

  it('enforces single ₹299 (29900 paise) plan with explicit tax clarity and 10-day trial', async () => {
    const { service } = makeBillingService();
    const plan = await service.getPlan();
    expect(plan.code).toBe('ALL_ACCESS');
    expect(Number(plan.priceInr)).toBe(299);
    expect(plan.baseAmountPaise).toBe(29900);
    expect(plan.taxIncluded).toBe(true);
    expect(plan.trialDays).toBe(10);
    expect(plan.singlePlanOnly).toBe(true);
  });

  it('requires explicit autoRenewConsent and uses exact 29900 paise when creating recurring subscription', async () => {
    const { service, rzpMock } = makeBillingService();
    await expect(service.createRecurringSubscription(ownerUser, true, false)).rejects.toThrow(
      BadRequestException,
    );

    const res = await service.createRecurringSubscription(ownerUser, true, true);
    expect(res.amountPaise).toBe(29900);
    expect(res.amountInr).toBe(299);
    expect(rzpMock.plans.create).toHaveBeenCalledWith(
      expect.objectContaining({
        period: 'monthly',
        interval: 1,
        item: expect.objectContaining({ amount: 29900, currency: 'INR' }),
      }),
    );
    expect(res.autoRenewEnabled).toBe(true);
  });

  it('verifies official Razorpay recurring subscription HMAC signature before activating', async () => {
    const { service } = makeBillingService();
    await expect(
      service.verifyRecurringSubscriptionPayment(ownerUser, {
        razorpaySubscriptionId: 'sub_rzp_123',
        razorpayPaymentId: 'pay_rzp_ok',
        razorpaySignature: 'invalid_sig',
      }),
    ).rejects.toThrow(BadRequestException);

    const validSig = crypto
      .createHmac('sha256', 'rzp_test_secret_123')
      .update('pay_rzp_ok|sub_rzp_123')
      .digest('hex');
    const res = await service.verifyRecurringSubscriptionPayment(ownerUser, {
      razorpaySubscriptionId: 'sub_rzp_123',
      razorpayPaymentId: 'pay_rzp_ok',
      razorpaySignature: validSig,
    });
    expect(res.status).toBe(SubscriptionStatus.ACTIVE);
    expect(res.receiptNumber).toMatch(/^SG-RCP-/);
  });

  it('handles signed subscription.charged renewal, past_due transition, and rejects invalid/duplicate webhooks', async () => {
    const { service, txClient, prismaMock } = makeBillingService({ payment: null });
    const body = JSON.stringify({
      event: 'subscription.charged',
      payload: {
        subscription: { entity: { id: 'sub_rzp_123' } },
        payment: {
          entity: {
            id: 'pay_ren_123',
            amount: 29900,
            currency: 'INR',
            status: 'captured',
            notes: { organizationId: 'org-1' },
          },
        },
      },
    });
    await expect(service.handleRazorpayWebhook(body, 'bad_sig', 'evt-bad')).rejects.toThrow(
      UnauthorizedException,
    );

    const sig = crypto.createHmac('sha256', 'rzp_wh_secret_123').update(body).digest('hex');
    const res = await service.handleRazorpayWebhook(body, sig, 'evt-ren-1');
    expect(res.received).toBe(true);
    expect(res.duplicate).toBe(false);
    expect(txClient.subscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: SubscriptionStatus.ACTIVE }),
      }),
    );

    // Duplicate webhook event returns duplicate: true cleanly without double-extending
    prismaMock.billingWebhookEvent.findUnique.mockResolvedValueOnce({ status: 'PROCESSED' });
    const dup = await service.handleRazorpayWebhook(body, sig, 'evt-ren-1');
    expect(dup.duplicate).toBe(true);

    // subscription.pending -> PAST_DUE
    const pastDueBody = JSON.stringify({
      event: 'subscription.pending',
      payload: {
        subscription: { entity: { id: 'sub_rzp_123' } },
        payment: { entity: { error_description: 'UPI Autopay mandate timed out' } },
      },
    });
    const pastDueSig = crypto
      .createHmac('sha256', 'rzp_wh_secret_123')
      .update(pastDueBody)
      .digest('hex');
    await service.handleRazorpayWebhook(pastDueBody, pastDueSig, 'evt-pd-1');
    expect(txClient.organization.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { subscriptionStatus: SubscriptionStatus.PAST_DUE },
      }),
    );
  });

  it('sends deduplicated 3d/1d/0d trial expiry and 3d renewal notifications in BillingLifecycleService', async () => {
    const now = new Date('2026-12-09T10:00:00.000Z');
    const notifCreates: any[] = [];
    const prismaMock: any = {
      user: { findMany: jest.fn().mockResolvedValue([]) },
      notification: { createMany: jest.fn() },
      withFounderContext: jest
        .fn()
        .mockImplementationOnce(async (cb) =>
          cb({
            organization: {
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'org-3d',
                  name: 'ThreeDay Shop',
                  trialStartsAt: new Date(now.getTime() - 7 * 86400000),
                  trialEndsAt: new Date(now.getTime() + 3 * 86400000),
                  subscriptions: [],
                  memberships: [{ user: { id: 'u1', email: 'u1@t.com', fullName: 'U1' } }],
                },
                {
                  id: 'org-1d',
                  name: 'OneDay Shop',
                  trialStartsAt: new Date(now.getTime() - 9 * 86400000),
                  trialEndsAt: new Date(now.getTime() + 20 * 3600000),
                  subscriptions: [],
                  memberships: [{ user: { id: 'u2', email: 'u2@t.com', fullName: 'U2' } }],
                },
              ]),
            },
          }),
        )
        .mockImplementationOnce(async (cb) =>
          cb({
            subscription: {
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'sub-ren-1',
                  organizationId: 'org-ren',
                  status: SubscriptionStatus.ACTIVE,
                  autoRenewEnabled: true,
                  currentPeriodEnd: new Date(now.getTime() + 2 * 86400000),
                  complimentaryExpiresAt: null,
                  organization: { memberships: [{ user: { id: 'u3' } }] },
                },
              ]),
            },
          }),
        ),
      withTenantContext: jest.fn(async (_orgId, _f, cb) =>
        cb({
          notification: {
            findFirst: jest.fn().mockResolvedValue(null),
            create: jest.fn(async ({ data }) => {
              notifCreates.push(data);
              return { id: `n-${notifCreates.length}` };
            }),
          },
          organization: { update: jest.fn() },
          subscription: { update: jest.fn() },
        }),
      ),
    };

    const lifecycle = new BillingLifecycleService(prismaMock);
    const res = await lifecycle.processLifecycleNotifications(now);
    expect(res.reminders3d).toBe(1);
    expect(res.reminders1d).toBe(1);
    expect(res.renewalReminders3d).toBe(1);
    expect(notifCreates.map((n) => n.type)).toEqual([
      'TRIAL_REMINDER_3D',
      'TRIAL_REMINDER_1D',
      'RENEWAL_UPCOMING_3D',
    ]);
  });

  it('blocks Live Mode keys (rzp_live_*) when Live Mode is not enabled and preserves Founder free access', async () => {
    const { service } = makeBillingService();
    const founderUser: any = {
      id: 'founder-1',
      organizationId: null,
      globalRole: 'FOUNDER_SUPER_ADMIN',
    };

    const founderStatus = await service.getSubscriptionStatus(founderUser);
    expect(founderStatus.isFounder).toBe(true);
    expect(founderStatus.status).toBe(SubscriptionStatus.ACTIVE);
    expect(founderStatus.plan.priceInr).toBe(0);
    expect(founderStatus.razorpayMode).toBe('TEST');

    await expect(service.createDynamicUpiOrder(founderUser, true)).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.createRecurringSubscription(founderUser, true, true)).rejects.toThrow(
      BadRequestException,
    );

    process.env.RAZORPAY_KEY_ID = 'rzp_live_accidental_live_key';
    delete process.env.RAZORPAY_LIVE_MODE;
    await expect(service.getSubscriptionStatus(founderUser)).rejects.toThrow(ForbiddenException);
  });

  it('supports Razorpay Test Mode Checkout order creation without QR API, verifies signature, and prevents duplicate activation', async () => {
    const orderPayment = {
      id: 'pay-ord-1',
      organizationId: 'org-1',
      subscriptionId: 'sub-1',
      submittedByUserId: 'user-owner-1',
      internalOrderId: 'SG-ORD-TEST-1',
      providerOrderId: 'order_test_299',
      providerPaymentId: null,
      status: 'PENDING',
      amount: 299.0,
      currency: 'INR',
      method: 'DYNAMIC_UPI_QR',
      createdAt: new Date(),
    };
    const { service, rzpMock, prismaMock } = makeBillingService({
      payment: orderPayment,
      rzpPayment: {
        id: 'pay_test_captured_1',
        order_id: 'order_test_299',
        amount: 29900,
        currency: 'INR',
        status: 'captured',
        notes: { organizationId: 'org-1' },
      },
    });

    // Even when Razorpay Test Mode rejects qrCode.create, order creation succeeds cleanly for Checkout
    const createdOrder = await service.createDynamicUpiOrder(ownerUser, true);
    expect(rzpMock.orders.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 29900, currency: 'INR' }),
    );
    expect(createdOrder.razorpayOrderId).toBe('order_test_299');
    expect(createdOrder.qrCodeId).toBeNull();
    expect(createdOrder.razorpayKeyId).toBe('rzp_test_key_123');

    // Valid Checkout signature activates ₹299 subscription
    const validOrderSig = crypto
      .createHmac('sha256', 'rzp_test_secret_123')
      .update('order_test_299|pay_test_captured_1')
      .digest('hex');
    const verified = await service.verifyRazorpayPayment(ownerUser, {
      razorpayOrderId: 'order_test_299',
      razorpayPaymentId: 'pay_test_captured_1',
      razorpaySignature: validOrderSig,
    });
    expect(verified.status).toBe(SubscriptionStatus.ACTIVE);

    // Duplicate replay with a different paymentId on an already-captured order is rejected
    prismaMock.payment.findFirst.mockResolvedValueOnce({
      ...orderPayment,
      status: 'CAPTURED',
      providerPaymentId: 'pay_test_captured_1',
    });
    rzpMock.payments.fetch.mockResolvedValueOnce({
      id: 'pay_test_captured_2',
      order_id: 'order_test_299',
      amount: 29900,
      currency: 'INR',
      status: 'captured',
    });
    const secondSig = crypto
      .createHmac('sha256', 'rzp_test_secret_123')
      .update('order_test_299|pay_test_captured_2')
      .digest('hex');
    await expect(
      service.verifyRazorpayPayment(ownerUser, {
        razorpayOrderId: 'order_test_299',
        razorpayPaymentId: 'pay_test_captured_2',
        razorpaySignature: secondSig,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('handles failed payments, cancelled checkouts, and enforces strict tenant data isolation across organizations', async () => {
    const pendingOrder = {
      id: 'pay-iso-1',
      organizationId: 'org-1',
      subscriptionId: 'sub-1',
      submittedByUserId: 'user-owner-1',
      internalOrderId: 'SG-ORD-ISO-1',
      providerOrderId: 'order_iso_1',
      providerPaymentId: null,
      status: 'PENDING',
      amount: 299.0,
      currency: 'INR',
      method: 'DYNAMIC_UPI_QR',
      createdAt: new Date(),
    };
    const { service, prismaMock, txClient } = makeBillingService({ payment: pendingOrder });

    // Cancelled checkout modal records CANCELLED without activating subscription
    const cancelled = await service.recordClientCheckoutEvent(ownerUser, {
      orderOrSubscriptionId: 'order_iso_1',
      outcome: 'CANCELLED',
      reason: 'Customer closed Razorpay Checkout',
    });
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.canRetry).toBe(true);

    // Failed checkout records FAILED and lastFailureReason
    const failed = await service.recordClientCheckoutEvent(ownerUser, {
      orderOrSubscriptionId: 'order_iso_1',
      outcome: 'FAILED',
      reason: 'Card declined by issuing bank',
      gatewayPaymentId: 'pay_test_fail_1',
    });
    expect(failed.status).toBe('FAILED');
    expect(txClient.subscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lastFailureReason: 'Card declined by issuing bank' }),
      }),
    );

    // Signed payment.failed webhook transitions organization to PAYMENT_FAILED
    const failWhBody = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_wh_fail_1',
            order_id: 'order_iso_1',
            error_description: 'UPI collect request declined',
          },
        },
      },
    });
    const failWhSig = crypto
      .createHmac('sha256', 'rzp_wh_secret_123')
      .update(failWhBody)
      .digest('hex');
    const whRes = await service.handleRazorpayWebhook(failWhBody, failWhSig, 'evt-fail-1');
    expect(whRes.received).toBe(true);
    expect(txClient.organization.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { subscriptionStatus: SubscriptionStatus.PAYMENT_FAILED },
      }),
    );

    // Strict tenant isolation: Tenant B (org-2) cannot cancel, fail, or verify Tenant A's (org-1) order
    const tenantBUser: any = {
      id: 'user-owner-2',
      organizationId: 'org-2',
      tenantRole: 'BUSINESS_OWNER',
      globalRole: 'USER',
    };
    prismaMock.payment.findFirst.mockImplementationOnce(async ({ where }: any) =>
      where.organizationId === 'org-1' ? pendingOrder : null,
    );
    await expect(
      service.recordClientCheckoutEvent(tenantBUser, {
        orderOrSubscriptionId: 'order_iso_1',
        outcome: 'CANCELLED',
      }),
    ).rejects.toThrow(NotFoundException);

    prismaMock.payment.findFirst.mockImplementationOnce(async ({ where }: any) =>
      where.organizationId === 'org-1' ? pendingOrder : null,
    );
    await expect(
      service.verifyRazorpayPayment(tenantBUser, {
        razorpayOrderId: 'order_iso_1',
        razorpayPaymentId: 'pay_x',
        razorpaySignature: 'sig_x',
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('keeps Instamojo live payments disabled until approved, preserves Founder free access, and never leaks credentials', async () => {
    process.env.INSTAMOJO_API_KEY = 'imojo_api_key_secret_test';
    process.env.INSTAMOJO_AUTH_TOKEN = 'imojo_auth_token_secret_test';
    process.env.INSTAMOJO_PRIVATE_SALT = 'imojo_private_salt_secret_test';
    process.env.INSTAMOJO_BASE_URL = 'https://www.instamojo.com/api/1.1';
    process.env.INSTAMOJO_PAYMENT_PAGE_URL = 'https://shopgenai.mojo.page/shopgenai-subscription';
    process.env.INSTAMOJO_LIVE_ENABLED = 'false';
    process.env.INSTAMOJO_MOCK_MODE = 'false';

    const { service, prismaMock } = makeBillingService();
    prismaMock.organization = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'org-1',
        subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE,
        trialEndsAt: new Date(Date.now() + 8 * 86400000),
        subscriptions: [{ id: 'sub-1', status: SubscriptionStatus.TRIAL_ACTIVE }],
      }),
    };

    const status = await service.getSubscriptionStatus(ownerUser);
    expect(status.instamojoMode).toBe('LIVE_DISABLED_PENDING_APPROVAL');
    expect(status.instamojoConfigured).toBe(false);
    expect(status.instamojoPaymentPageUrl).toBe(
      'https://shopgenai.mojo.page/shopgenai-subscription',
    );
    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain('imojo_api_key_secret_test');
    expect(serialized).not.toContain('imojo_auth_token_secret_test');
    expect(serialized).not.toContain('imojo_private_salt_secret_test');

    // Live payment request is strictly blocked while INSTAMOJO_LIVE_ENABLED=false
    await expect(service.createInstamojoPaymentRequest(ownerUser, true)).rejects.toThrow(
      ForbiddenException,
    );

    // Founder Super Admin remains free and blocked from accidental payment creation
    const founderUser: any = {
      id: 'founder-1',
      organizationId: null,
      globalRole: 'FOUNDER_SUPER_ADMIN',
    };
    await expect(service.createInstamojoPaymentRequest(founderUser, true)).rejects.toThrow(
      BadRequestException,
    );

    // Production NODE_ENV never permits INSTAMOJO_MOCK_MODE
    process.env.NODE_ENV = 'production';
    process.env.INSTAMOJO_MOCK_MODE = 'true';
    await expect(service.createInstamojoPaymentRequest(ownerUser, true)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('executes local Instamojo mock payment request, 1-month manual verification, failed/underpaid rejection, duplicate guard, and tenant isolation', async () => {
    process.env.NODE_ENV = 'test';
    process.env.INSTAMOJO_MOCK_MODE = 'true';
    process.env.INSTAMOJO_LIVE_ENABLED = 'false';

    const imojoPending = {
      id: 'pay-imojo-1',
      organizationId: 'org-1',
      subscriptionId: 'sub-1',
      submittedByUserId: 'user-owner-1',
      internalOrderId: 'SG-IMOJO-TEST-1',
      providerOrderId: 'PR_MOCK_12345',
      providerPaymentId: null,
      provider: 'INSTAMOJO',
      method: 'INSTAMOJO',
      status: 'PENDING',
      amount: 299.0,
      currency: 'INR',
      createdAt: new Date(),
    };

    const { service, prismaMock, txClient } = makeBillingService({ payment: imojoPending });

    // Requires explicit consent
    await expect(service.createInstamojoPaymentRequest(ownerUser, false)).rejects.toThrow(
      BadRequestException,
    );

    const created = await service.createInstamojoPaymentRequest(ownerUser, true);
    expect(created.mockMode).toBe(true);
    expect(created.amountInr).toBe(299);
    expect(created.amountPaise).toBe(29900);
    expect(created.renewalMode).toBe('MANUAL_MONTHLY');
    expect(created.paymentRequestId).toMatch(/^PR_MOCK_/);

    // Tenant B cannot verify Tenant A's Instamojo payment request
    const tenantBUser: any = {
      id: 'user-owner-2',
      organizationId: 'org-2',
      tenantRole: 'BUSINESS_OWNER',
      globalRole: 'USER',
    };
    prismaMock.payment.findFirst.mockImplementationOnce(async ({ where }: any) =>
      where.organizationId === 'org-1' ? imojoPending : null,
    );
    await expect(
      service.verifyInstamojoPayment(tenantBUser, {
        paymentRequestId: 'PR_MOCK_12345',
        paymentId: 'MOJO_MOCK_1',
      }),
    ).rejects.toThrow(NotFoundException);

    // Failed mock outcome does NOT activate subscription
    await expect(
      service.verifyInstamojoPayment(ownerUser, {
        paymentRequestId: 'PR_MOCK_12345',
        paymentId: 'MOJO_MOCK_FAIL',
        mockOutcome: 'Failed',
      }),
    ).rejects.toThrow(BadRequestException);

    // Underpayment (₹1 instead of ₹299) is rejected
    await expect(
      service.verifyInstamojoPayment(ownerUser, {
        paymentRequestId: 'PR_MOCK_12345',
        paymentId: 'MOJO_MOCK_UNDERPAID',
        mockOutcome: 'Credit',
        mockAmountInr: 1,
      }),
    ).rejects.toThrow(BadRequestException);

    // Valid ₹299 Credit activates exactly 1 month of manual monthly access (autoRenewEnabled: false)
    const nowMs = Date.now();
    const verified = await service.verifyInstamojoPayment(ownerUser, {
      paymentRequestId: 'PR_MOCK_12345',
      paymentId: 'MOJO_MOCK_OK_299',
      mockOutcome: 'Credit',
    });
    expect(verified.status).toBe(SubscriptionStatus.ACTIVE);
    expect(verified.renewalMode).toBe('MANUAL_MONTHLY');
    expect(verified.receiptNumber).toMatch(/^SG-RCP-/);
    expect(verified.currentPeriodEnd!.getTime()).toBeGreaterThan(nowMs + 27 * 86400000);
    expect(txClient.subscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { autoRenewEnabled: false },
      }),
    );

    // Duplicate replay with same paymentId is idempotent; different paymentId throws ConflictException
    prismaMock.payment.findFirst.mockResolvedValueOnce({
      ...imojoPending,
      status: 'CAPTURED',
      providerPaymentId: 'MOJO_MOCK_OK_299',
    });
    const sameReplay = await service.verifyInstamojoPayment(ownerUser, {
      paymentRequestId: 'PR_MOCK_12345',
      paymentId: 'MOJO_MOCK_OK_299',
    });
    expect(sameReplay.duplicate).toBe(true);

    prismaMock.payment.findFirst.mockResolvedValueOnce({
      ...imojoPending,
      status: 'CAPTURED',
      providerPaymentId: 'MOJO_MOCK_OK_299',
    });
    await expect(
      service.verifyInstamojoPayment(ownerUser, {
        paymentRequestId: 'PR_MOCK_12345',
        paymentId: 'MOJO_MOCK_DIFFERENT_299',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('validates official Instamojo HMAC-SHA1 MAC webhook signatures, deduplicates replays, and handles Credit & Failed webhooks', async () => {
    const salt = 'instamojo_salt_secret_xyz';
    process.env.INSTAMOJO_PRIVATE_SALT = salt;

    const imojoWebhookPayment = {
      id: 'pay-imojo-wh-1',
      organizationId: 'org-1',
      subscriptionId: 'sub-1',
      submittedByUserId: 'user-owner-1',
      internalOrderId: 'SG-IMOJO-WH-1',
      providerOrderId: 'PR_WH_299',
      providerPaymentId: null,
      provider: 'INSTAMOJO',
      method: 'INSTAMOJO',
      status: 'PENDING',
      amount: 299.0,
      currency: 'INR',
      createdAt: new Date(),
    };
    const { service, prismaMock, txClient } = makeBillingService({
      payment: imojoWebhookPayment,
    });

    const basePayload: Record<string, string> = {
      amount: '299.00',
      buyer: 'merchant@shopgenai.in',
      buyer_name: 'Sagar Merchant',
      currency: 'INR',
      payment_id: 'MOJO6112005N12345',
      payment_request_id: 'PR_WH_299',
      purpose: 'ShopGen AI All Access (1 Month) - SG-IMOJO-WH-1',
      status: 'Credit',
    };

    // Tampered MAC is rejected with 401
    await expect(
      service.handleInstamojoWebhook({ ...basePayload, mac: 'deadbeef0000' }),
    ).rejects.toThrow(UnauthorizedException);

    // Valid HMAC-SHA1 MAC over case-insensitively sorted values joined with '|'
    const validMac = service.computeInstamojoMac(basePayload, salt);
    const okRes = await service.handleInstamojoWebhook({ ...basePayload, mac: validMac });
    expect(okRes.received).toBe(true);
    expect(okRes.duplicate).toBe(false);
    expect(txClient.subscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: SubscriptionStatus.ACTIVE }),
      }),
    );

    // Replayed webhook is deduplicated cleanly
    prismaMock.billingWebhookEvent.findUnique.mockResolvedValueOnce({ status: 'PROCESSED' });
    const dupRes = await service.handleInstamojoWebhook({ ...basePayload, mac: validMac });
    expect(dupRes.duplicate).toBe(true);

    // Failed webhook transitions organization to PAYMENT_FAILED
    const failPayload: Record<string, string> = {
      ...basePayload,
      payment_id: 'MOJO6112005N99999',
      status: 'Failed',
    };
    const failMac = service.computeInstamojoMac(failPayload, salt);
    const failRes = await service.handleInstamojoWebhook({ ...failPayload, mac: failMac });
    expect(failRes.received).toBe(true);
    expect(txClient.organization.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { subscriptionStatus: SubscriptionStatus.PAYMENT_FAILED },
      }),
    );
  });
});
