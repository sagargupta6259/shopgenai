import { ForbiddenException } from '@nestjs/common';
import { InvoiceStatus, ReplyClass, TenantRole } from '@prisma/client';
import * as crypto from 'crypto';
import { encryptSecret } from '../common/crypto.util';
import { WhatsappService } from './whatsapp.service';

describe('WhatsappService (Multi-Tenant WABA, Rate-Limit Retries & 9-Class Replies)', () => {
  const prevEnc = process.env.TOKEN_ENCRYPTION_KEY;

  beforeAll(() => {
    process.env.TOKEN_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    if (prevEnc === undefined) delete process.env.TOKEN_ENCRYPTION_KEY;
    else process.env.TOKEN_ENCRYPTION_KEY = prevEnc;
  });

  it('retries Meta Graph API on HTTP 429 rate-limit and succeeds without faking failure/success', async () => {
    const prismaMock: any = {
      whatsappAccount: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'wa-acc-1',
          businessId: 'biz-1',
          status: 'CONNECTED',
          phoneNumberId: '111222333444',
          wabaId: '999888777',
          encryptedAccessToken: encryptSecret('secret-token-123'),
          encryptedAppSecret: encryptSecret('app-secret-123'),
          defaultTemplateName: 'payment_reminder_v1',
          defaultTemplateLang: 'en_US',
        }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const auditMock: any = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new WhatsappService(prismaMock, auditMock);

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'retry-after': '0' }),
        json: async () => ({ error: { code: 130429, message: 'Throughput rate limit reached' } }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ messages: [{ id: 'wamid.retry.success.1' }] }),
      } as any);

    const result = await service.sendPaymentReminderTemplate({
      organizationId: 'org-1',
      businessId: 'biz-1',
      invoiceId: 'inv-1',
      toPhoneRaw: '9876543210',
      customerName: 'Sharma Traders',
      invoiceNumber: 'INV-101',
      pendingAmount: 1500,
      dueDate: new Date('2026-12-15T00:00:00Z'),
      messageBody: 'Gentle reminder',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(result.sent).toBe(true);
    expect(result.status).toBe('SENT');
    expect(result.externalMessageId).toBe('wamid.retry.success.1');
  });

  it('never simulates success when Meta Graph API returns failure after retries', async () => {
    const prismaMock: any = {
      whatsappAccount: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'wa-acc-1',
          businessId: 'biz-1',
          status: 'CONNECTED',
          phoneNumberId: '111222333444',
          wabaId: '999888777',
          encryptedAccessToken: encryptSecret('bad-token'),
        }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const service = new WhatsappService(prismaMock, { log: jest.fn() } as any);

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Headers(),
      json: async () => ({ error: { code: 190, message: 'Invalid OAuth access token' } }),
    } as any);

    const result = await service.sendPaymentReminderTemplate({
      organizationId: 'org-1',
      businessId: 'biz-1',
      invoiceId: 'inv-1',
      toPhoneRaw: '9876543210',
      customerName: 'A',
      invoiceNumber: 'INV-1',
      pendingAmount: 500,
      dueDate: new Date(),
      messageBody: 'Test',
    });

    expect(result.sent).toBe(false);
    expect(result.status).toBe('FAILED');
    expect(result.deliveryError).toContain('[190]');
  });

  it('rejects cross-business WhatsApp account connection when user is scoped to another business', async () => {
    const service = new WhatsappService({} as any, { log: jest.fn() } as any);
    const adminBizA: any = {
      id: 'u-1',
      organizationId: 'org-1',
      tenantRole: TenantRole.BUSINESS_ADMIN,
      assignedBusinessId: 'biz-a',
    };

    await expect(
      service.connectBusinessWhatsappAccount(adminBizA, 'biz-b', {
        wabaId: '123',
        phoneNumberId: '456',
        accessToken: 'tok',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('verifies multi-tenant webhook HMAC using business encryptedAppSecret and processes OPT_OUT immediately', async () => {
    const bizSecret = 'biz_whatsapp_secret_xyz';
    const customerUpdate = jest.fn().mockResolvedValue({});
    const paymentReminderUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const removePendingJobsWhere = jest.fn().mockResolvedValue(1);

    const prismaMock: any = {
      whatsappAccount: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'wa-1',
          organizationId: 'org-a',
          businessId: 'biz-a',
          encryptedAppSecret: encryptSecret(bizSecret),
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      whatsappWebhookEvent: { create: jest.fn().mockResolvedValue({}) },
      customer: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'cust-a',
          organizationId: 'org-a',
          businessId: 'biz-a',
          name: 'Ravi Stores',
          phone: '+919876543210',
          whatsappOptIn: true,
        }),
        update: customerUpdate,
      },
      paymentReminder: {
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: paymentReminderUpdateMany,
      },
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'inv-a',
          organizationId: 'org-a',
          businessId: 'biz-a',
          invoiceNumber: 'INV-A-9',
          status: InvoiceStatus.OVERDUE,
        }),
      },
      whatsappMessage: { create: jest.fn().mockResolvedValue({}) },
      notification: { create: jest.fn().mockResolvedValue({}) },
      withFounderContext: jest.fn(async (cb) => cb(prismaMock)),
      withTenantContext: jest.fn(async (_orgId, _f, cb) => cb(prismaMock)),
    };

    const service = new WhatsappService(
      prismaMock,
      { log: jest.fn() } as any,
      { removePendingJobsWhere } as any,
    );

    const payload = JSON.stringify({
      entry: [
        {
          id: 'waba-a',
          changes: [
            {
              value: {
                metadata: { phone_number_id: 'pn-a' },
                messages: [
                  {
                    id: 'wamid.optout.1',
                    from: '919876543210',
                    type: 'text',
                    text: { body: 'Message mat bhejo please' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const sig = `sha256=${crypto.createHmac('sha256', bizSecret).update(payload).digest('hex')}`;

    const res = await service.handleIncomingWebhook(payload, sig);
    expect(res.processedMessages).toBe(1);
    expect(customerUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ whatsappOptIn: false }),
      }),
    );
    expect(paymentReminderUpdateMany).toHaveBeenCalled();
    expect(removePendingJobsWhere).toHaveBeenCalled();

    const classified = await service.classifyReplyText('Maine payment kar diya hai.');
    expect(classified.replyClass).toBe(ReplyClass.CLAIMS_PAID);
  });
});
