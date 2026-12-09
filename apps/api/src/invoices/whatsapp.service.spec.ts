import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ReplyClass } from '@prisma/client';
import * as crypto from 'crypto';
import { WhatsappService } from './whatsapp.service';

describe('WhatsappService Unit Tests', () => {
  const originalEnv = { ...process.env };
  const mockPrisma: any = {};
  const mockAudit: any = { log: jest.fn() };
  let service: WhatsappService;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.AI_SERVICE_URL;
    service = new WhatsappService(mockPrisma, mockAudit);
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('reports configuration-pending mode without exposing secrets', () => {
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;

    const status = service.getConfigStatus();
    expect(status.configured).toBe(false);
    expect(status.configurationPending).toBe(true);
    expect(status.mode).toBe('configuration-pending');
    expect(status.missingCredentials).toEqual([
      'WHATSAPP_ACCESS_TOKEN',
      'WHATSAPP_PHONE_NUMBER_ID',
      'WHATSAPP_BUSINESS_ACCOUNT_ID',
    ]);
  });

  it('normalizes 10-digit and E.164 phone numbers cleanly', () => {
    expect(service.normalizePhone('7903213470')).toBe('917903213470');
    expect(service.normalizePhone('07903213470')).toBe('917903213470');
    expect(service.normalizePhone('+91 79032 13470')).toBe('917903213470');
    expect(service.normalizePhone('123')).toBeNull();
  });

  it('verifies GET webhook challenge and rejects mismatches or missing tokens', async () => {
    delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    await expect(
      service.verifyWebhookChallenge('subscribe', 'tok', '12345'),
    ).rejects.toThrow(ServiceUnavailableException);

    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = 'shopgen_verify_secret_99';
    await expect(
      service.verifyWebhookChallenge(
        'subscribe',
        'shopgen_verify_secret_99',
        'challenge_987',
      ),
    ).resolves.toBe('challenge_987');

    await expect(
      service.verifyWebhookChallenge('subscribe', 'wrong_token', 'challenge_987'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('validates X-Hub-Signature-256 HMAC signatures cleanly', () => {
    delete process.env.WHATSAPP_APP_SECRET;
    expect(() => service.verifyWebhookSignature('{"hello":"world"}')).toThrow(
      ServiceUnavailableException,
    );

    process.env.WHATSAPP_APP_SECRET = 'meta_app_secret_test';
    const body = JSON.stringify({ object: 'whatsapp_business_account' });
    const sig = `sha256=${crypto
      .createHmac('sha256', 'meta_app_secret_test')
      .update(body)
      .digest('hex')}`;

    expect(() => service.verifyWebhookSignature(body, sig)).not.toThrow();
    expect(() =>
      service.verifyWebhookSignature(body, 'sha256=000000000000'),
    ).toThrow(UnauthorizedException);
  });

  it('classifies customer replies into all 5 expected classes', async () => {
    expect((await service.classifyReplyText('Kal shaam tak pay kar dunga')).replyClass).toBe(
      ReplyClass.PROMISE_TO_PAY,
    );
    expect((await service.classifyReplyText('Already paid via UPI UTR 556677')).replyClass).toBe(
      ReplyClass.CLAIMS_PAID,
    );
    expect((await service.classifyReplyText('Maal damaged tha dispute hai')).replyClass).toBe(
      ReplyClass.DISPUTE,
    );
    expect((await service.classifyReplyText('Next week tak time chahiye delay hoga')).replyClass).toBe(
      ReplyClass.NEED_TIME,
    );
    expect((await service.classifyReplyText('Ok noted thanks')).replyClass).toBe(
      ReplyClass.OTHER,
    );
  });

  it('strictly validates Indian +91 10-digit mobile numbers for WhatsApp invoice sharing', () => {
    expect(service.validateAndNormalizeIndianMobile('9876543210')).toEqual({
      e164Digits: '919876543210',
      tenDigits: '9876543210',
      formattedPlus91: '+91 9876543210',
    });
    expect(service.validateAndNormalizeIndianMobile('+91 79032 13470')?.e164Digits).toBe('917903213470');
    expect(service.validateAndNormalizeIndianMobile('09876543210')?.tenDigits).toBe('9876543210');
    expect(service.validateAndNormalizeIndianMobile('1234567890')).toBeNull();
    expect(service.validateAndNormalizeIndianMobile('98765')).toBeNull();
  });

  it('never claims WhatsApp delivery success when Cloud API credentials are unconfigured', async () => {
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;

    const result = await service.sendInvoiceDocument({
      organizationId: 'org-1',
      toPhoneRaw: '9876543210',
      customerName: 'Ramesh Traders',
      storeName: 'Ramesh Kirana (Main Store)',
      invoiceNumber: 'SG-TEST-001',
      saleDate: new Date('2026-12-06T05:00:00Z'),
      grandTotal: 1180,
      paymentMode: 'UPI',
      itemsSummary: ['• Rice 5kg x2 = ₹1,180'],
      pdfBuffer: Buffer.from('%PDF-1.4 test'),
      filename: 'invoice-SG-TEST-001.pdf',
    });

    expect(result.sent).toBe(false);
    expect(result.configurationPending).toBe(true);
    expect(result.status).toBe('CONFIGURATION_PENDING');
    expect(result.whatsappDirectLink).toContain('https://wa.me/919876543210?text=');
    expect(result.formattedPhone).toBe('+91 9876543210');

    await expect(
      service.sendInvoiceDocument({
        organizationId: 'org-1',
        toPhoneRaw: '1234',
        customerName: 'Bad',
        storeName: 'Store',
        invoiceNumber: 'SG-BAD',
        saleDate: new Date(),
        grandTotal: 100,
        paymentMode: 'CASH',
        itemsSummary: [],
        pdfBuffer: Buffer.from('%PDF-1.4'),
        filename: 'x.pdf',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('uploads PDF media and sends document via Cloud API when credentials are configured', async () => {
    process.env.WHATSAPP_ACCESS_TOKEN = 'test_wa_token';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '1234567890123';
    process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = '9876543210987';

    const createMsg = jest.fn().mockResolvedValue({ id: 'msg-row-1' });
    const svc = new WhatsappService(
      { whatsappMessage: { create: createMsg } } as any,
      mockAudit,
    );

    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'media_pdf_999' }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ messages: [{ id: 'wamid.HBgMOTE5ODc2NTQzMjEw' }] }),
      } as any);

    try {
      const res = await svc.sendInvoiceDocument({
        organizationId: 'org-1',
        toPhoneRaw: '9876543210',
        customerName: 'Sita Mart',
        storeName: 'Gupta Store',
        invoiceNumber: 'SG-LIVE-1',
        saleDate: new Date('2026-12-06T05:00:00Z'),
        grandTotal: 500,
        paymentMode: 'CASH',
        itemsSummary: ['• Oil x1 = ₹500'],
        pdfBuffer: Buffer.from('%PDF-1.4 mock'),
        filename: 'invoice-SG-LIVE-1.pdf',
      });

      expect(res.sent).toBe(true);
      expect(res.status).toBe('SENT');
      expect(res.externalMessageId).toBe('wamid.HBgMOTE5ODc2NTQzMjEw');
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(createMsg).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            direction: 'OUTBOUND',
            messageType: 'document',
            status: 'SENT',
            waMessageId: 'wamid.HBgMOTE5ODc2NTQzMjEw',
          }),
        }),
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
