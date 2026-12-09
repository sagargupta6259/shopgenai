import { BadRequestException, UnauthorizedException } from '@nestjs/common';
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
        findUnique: jest.fn().mockResolvedValue(null),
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
});
