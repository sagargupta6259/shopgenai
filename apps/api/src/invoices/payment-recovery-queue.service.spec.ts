import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { InvoiceStatus, TenantRole } from '@prisma/client';
import { PaymentRecoveryQueueService } from './payment-recovery-queue.service';

describe('PaymentRecoveryQueueService (Automated Recovery & Safety Gates)', () => {
  const ownerUser: any = {
    id: 'user-owner',
    organizationId: 'org-1',
    tenantRole: TenantRole.BUSINESS_OWNER,
    globalRole: 'USER',
  };

  const staffUser: any = {
    id: 'user-staff',
    organizationId: 'org-1',
    tenantRole: TenantRole.STAFF,
    globalRole: 'USER',
  };

  function makeHarness(overrides?: {
    invoice?: any;
    rule?: any;
    waConfigured?: boolean;
    dispatchResult?: any;
    killSwitchEnabled?: boolean;
  }) {
    const baseInvoice = {
      id: 'inv-1',
      organizationId: 'org-1',
      businessId: 'biz-1',
      storeId: 'store-1',
      customerId: 'cust-1',
      invoiceNumber: 'INV-101',
      amount: 5000,
      paidAmount: 0,
      status: InvoiceStatus.OVERDUE,
      dueDate: new Date('2026-11-01T00:00:00Z'),
      remindersPaused: false,
      customer: {
        id: 'cust-1',
        name: 'Sharma Traders',
        phone: '+919876543210',
        whatsappOptIn: true,
      },
      ...overrides?.invoice,
    };

    const baseRule = {
      id: 'rule-1',
      organizationId: 'org-1',
      name: 'Automated Overdue Payment Recovery',
      triggerType: 'OVERDUE_PAYMENT_RECOVERY',
      actionType: 'SEND_WHATSAPP_REMINDER',
      isEnabled: true,
      requiresApproval: true,
      conditionJson: { intervalHours: 24, maxReminders: 5, simulationMode: false },
      lastTriggeredAt: null,
      ...overrides?.rule,
    };

    const paymentReminderUpdate = jest.fn().mockResolvedValue({ id: 'rem-1' });
    const paymentReminderUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const whatsappMessageCreate = jest.fn().mockResolvedValue({ id: 'wa-msg-1' });

    const txClient: any = {
      automationRule: {
        findFirst: jest.fn().mockResolvedValue(baseRule),
      },
      invoice: {
        findFirst: jest.fn().mockResolvedValue(baseInvoice),
      },
      paymentReminder: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'rem-1',
          organizationId: 'org-1',
          invoiceId: 'inv-1',
          customerId: 'cust-1',
          ownerApproved: true,
          status: 'SCHEDULED',
          messageBody: 'Namaste Sharma Traders, gentle reminder for Invoice #INV-101',
        }),
        update: paymentReminderUpdate,
        updateMany: paymentReminderUpdateMany,
      },
      whatsappMessage: {
        create: whatsappMessageCreate,
      },
    };

    const prismaMock: any = {
      automationRule: {
        findFirst: jest.fn().mockResolvedValue(baseRule),
        create: jest.fn().mockResolvedValue(baseRule),
        update: jest.fn().mockImplementation(async ({ data }) => ({ ...baseRule, ...data })),
      },
      invoice: {
        findFirst: jest.fn().mockResolvedValue(baseInvoice),
      },
      paymentReminder: {
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'rem-1', ...data })),
      },
      withTenantContext: jest.fn(async (_orgId, _isFounder, cb) => cb(txClient)),
      withFounderContext: jest.fn(async (cb) =>
        cb({
          platformSetting: {
            findUnique: jest.fn().mockResolvedValue({
              key: 'AUTOMATION_GLOBAL_KILL_SWITCH',
              valueJson: { enabled: Boolean(overrides?.killSwitchEnabled) },
            }),
          },
          automationRule: {
            findMany: jest.fn().mockResolvedValue([{ organizationId: 'org-1' }]),
          },
        }),
      ),
    };

    const enqueueIdempotent = jest.fn().mockResolvedValue({
      queued: true,
      deduplicated: false,
      queueAvailable: true,
      jobId: 'recovery__org-1__inv-1__cycle_test',
      state: 'waiting',
    });

    const queueMock: any = {
      isRedisConfigured: jest.fn().mockReturnValue(true),
      sanitizeJobId: jest.fn((k: string) => k.replace(/[^a-zA-Z0-9_-]/g, '__')),
      enqueueIdempotent,
      removePendingJobsWhere: jest.fn().mockResolvedValue(1),
    };

    const whatsappMock: any = {
      getConfigStatus: jest.fn().mockReturnValue({
        configured: Boolean(overrides?.waConfigured),
        templateName: 'shopgen_payment_reminder',
      }),
      normalizePhone: jest.fn((p: string) => (p || '').replace(/\D/g, '')),
      sendPaymentReminderTemplate: jest.fn().mockResolvedValue(
        overrides?.dispatchResult ?? {
          sent: true,
          status: 'SENT',
          deliveryStatus: 'SENT',
          externalMessageId: 'wamid.test.123',
          recipientPhone: '919876543210',
          templateName: 'shopgen_payment_reminder',
        },
      ),
    };

    const auditMock: any = { log: jest.fn().mockResolvedValue(undefined) };

    const service = new PaymentRecoveryQueueService(
      prismaMock,
      queueMock,
      whatsappMock,
      auditMock,
    );

    return {
      service,
      prismaMock,
      txClient,
      queueMock,
      whatsappMock,
      enqueueIdempotent,
      paymentReminderUpdate,
      paymentReminderUpdateMany,
      whatsappMessageCreate,
    };
  }

  it('rejects scheduling if customer opted out of WhatsApp reminders', async () => {
    const { service, enqueueIdempotent } = makeHarness({
      invoice: { customer: { id: 'cust-1', name: 'A', whatsappOptIn: false } },
    });

    await expect(
      service.scheduleReminderForInvoice(ownerUser, 'inv-1', { ownerApproved: true }),
    ).rejects.toThrow(BadRequestException);
    expect(enqueueIdempotent).not.toHaveBeenCalled();
  });

  it('rejects non-owner trying to set ownerApproved=true when scheduling', async () => {
    const { service } = makeHarness();

    await expect(
      service.scheduleReminderForInvoice(staffUser, 'inv-1', { ownerApproved: true }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('stages AWAITING_OWNER_APPROVAL without enqueueing BullMQ job when ownerApproved is false', async () => {
    const { service, enqueueIdempotent } = makeHarness();

    const res = await service.scheduleReminderForInvoice(ownerUser, 'inv-1', {
      ownerApproved: false,
      cycleKey: 'c-draft',
    });

    expect(res.awaitingOwnerApproval).toBe(true);
    expect(res.scheduled).toBe(false);
    expect(enqueueIdempotent).not.toHaveBeenCalled();
  });

  it('deduplicates repeated schedule requests in the same cycleKey without creating duplicate jobs', async () => {
    const { service, prismaMock, enqueueIdempotent } = makeHarness();
    prismaMock.paymentReminder.findFirst.mockResolvedValueOnce({
      id: 'rem-existing',
      status: 'SCHEDULED',
    });

    const res = await service.scheduleReminderForInvoice(ownerUser, 'inv-1', {
      ownerApproved: true,
      cycleKey: 'same-cycle',
    });

    expect(res.deduplicated).toBe(true);
    expect(res.scheduled).toBe(false);
    expect(enqueueIdempotent).not.toHaveBeenCalled();
  });

  it('runs queued reminder in safe SIMULATED mode when Meta credentials are missing', async () => {
    const { service, whatsappMock, paymentReminderUpdate, whatsappMessageCreate } = makeHarness({
      waConfigured: false,
    });

    const outcome = await service.processReminderJob({
      organizationId: 'org-1',
      invoiceId: 'inv-1',
      reminderId: 'rem-1',
      invoiceNumber: 'INV-101',
      cycleKey: 'cycle-1',
    });

    expect(outcome.outcome).toBe('SIMULATED');
    expect(whatsappMock.sendPaymentReminderTemplate).not.toHaveBeenCalled();
    expect(paymentReminderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'SIMULATED', deliveryStatus: 'SIMULATED' }),
      }),
    );
    expect(whatsappMessageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'SIMULATED', messageType: 'template_simulation' }),
      }),
    );
  });

  it('cancels reminder with PAID_CANCELLED when invoice is paid before worker executes', async () => {
    const { service, paymentReminderUpdateMany, whatsappMock } = makeHarness({
      invoice: { status: InvoiceStatus.PAID, amount: 5000, paidAmount: 5000 },
    });

    const outcome = await service.processReminderJob({
      organizationId: 'org-1',
      invoiceId: 'inv-1',
      reminderId: 'rem-1',
      invoiceNumber: 'INV-101',
      cycleKey: 'cycle-1',
    });

    expect(outcome.outcome).toBe('PAID_CANCELLED');
    expect(whatsappMock.sendPaymentReminderTemplate).not.toHaveBeenCalled();
    expect(paymentReminderUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CANCELLED', deliveryStatus: 'PAID_CANCELLED' }),
      }),
    );
  });

  it('cancels reminder with OPTED_OUT_CANCELLED if customer opts out before worker executes', async () => {
    const { service, paymentReminderUpdateMany, whatsappMock } = makeHarness({
      invoice: { customer: { id: 'cust-1', name: 'A', whatsappOptIn: false } },
    });

    const outcome = await service.processReminderJob({
      organizationId: 'org-1',
      invoiceId: 'inv-1',
      reminderId: 'rem-1',
      invoiceNumber: 'INV-101',
      cycleKey: 'cycle-1',
    });

    expect(outcome.outcome).toBe('OPTED_OUT_CANCELLED');
    expect(whatsappMock.sendPaymentReminderTemplate).not.toHaveBeenCalled();
    expect(paymentReminderUpdateMany).toHaveBeenCalled();
  });

  it('marks FAILED and throws error to trigger BullMQ exponential backoff retry on live dispatch error', async () => {
    const { service, paymentReminderUpdate } = makeHarness({
      waConfigured: true,
      dispatchResult: { sent: false, deliveryError: 'Meta 503 rate limit' },
    });

    await expect(
      service.processReminderJob(
        {
          organizationId: 'org-1',
          invoiceId: 'inv-1',
          reminderId: 'rem-1',
          invoiceNumber: 'INV-101',
          cycleKey: 'cycle-1',
          simulationMode: false,
        },
        { attemptsMade: 1, opts: { attempts: 4 } },
      ),
    ).rejects.toThrow(/Meta 503 rate limit \(attempt 2\/4\)/);

    expect(paymentReminderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'FAILED', deliveryStatus: 'FAILED' }),
      }),
    );
  });

  it('allows owner to pause/resume automation policy and enforces RBAC against staff', async () => {
    const { service } = makeHarness();

    await expect(
      service.updateOrganizationPolicy(staffUser, { isEnabled: false }),
    ).rejects.toThrow(ForbiddenException);

    const paused = await service.updateOrganizationPolicy(ownerUser, {
      isEnabled: false,
      intervalHours: 48,
    });
    expect(paused.policy.isEnabled).toBe(false);
    expect(paused.policy.intervalHours).toBe(48);
  });
});
