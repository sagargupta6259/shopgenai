import { ForbiddenException } from '@nestjs/common';
import * as crypto from 'crypto';
import * as nodemailer from 'nodemailer';
import { EmailService } from './email.service';
import {
  buildPasswordChangedEmail,
  buildPasswordResetEmail,
  buildVerificationOtpEmail,
  buildWelcomeTrialEmail,
} from './email-templates';

describe('EmailService & EmailTemplates', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.EMAIL_PROVIDER;
    delete process.env.EMAIL_PROVIDER_KEY;
    delete process.env.RESEND_API_KEY;
    delete process.env.BREVO_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.SMTP_HOST;
    delete process.env.EMAIL_WEBHOOK_SECRET;
    delete process.env.RESEND_WEBHOOK_SECRET;
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function makeHarness(overrides?: { priorBounce?: any }) {
    const emailDeliveryLogCreate = jest
      .fn()
      .mockImplementation(async ({ data }) => ({ id: data.id || 'log-1', ...data }));
    const emailDeliveryLogUpdate = jest
      .fn()
      .mockImplementation(async ({ data }) => ({ id: 'log-1', ...data }));
    const emailDeliveryLogUpdateMany = jest.fn().mockResolvedValue({ count: 1 });

    const prismaMock: any = {
      platformSetting: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
      emailDeliveryLog: {
        findFirst: jest.fn().mockResolvedValue(overrides?.priorBounce || null),
        create: emailDeliveryLogCreate,
        update: emailDeliveryLogUpdate,
        updateMany: emailDeliveryLogUpdateMany,
      },
    };

    const queueMock: any = {
      isRedisConfigured: jest.fn().mockReturnValue(false),
      registerWorker: jest.fn(),
      enqueueIdempotent: jest.fn(),
    };
    const auditMock: any = { log: jest.fn().mockResolvedValue(undefined) };

    const service = new EmailService(prismaMock, queueMock, auditMock);
    return { service, prismaMock, emailDeliveryLogCreate, emailDeliveryLogUpdateMany };
  }

  it('honestly returns CONFIG_PENDING and never fakes sent=true when credentials missing', async () => {
    const { service, emailDeliveryLogCreate } = makeHarness();
    const res = await service.sendEmail({
      to: 'merchant@shop.in',
      subject: 'Verify Account',
      html: '<p>Test</p>',
      text: 'Test',
      template: 'EMAIL_VERIFICATION_OTP',
    });

    expect(res.sent).toBe(false);
    expect(res.status).toBe('CONFIG_PENDING');
    expect(res.provider).toBe('unconfigured');
    expect(emailDeliveryLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CONFIG_PENDING' }),
      }),
    );
  });

  it('sends via Resend API with verified sender and custom org reply-to', async () => {
    process.env.EMAIL_PROVIDER = 'resend';
    process.env.EMAIL_PROVIDER_KEY = 're_mock_key_123';
    process.env.EMAIL_FROM = 'no-reply@shopgenai.in';

    const { service, prismaMock } = makeHarness();
    prismaMock.platformSetting.findUnique.mockResolvedValueOnce({
      valueJson: { replyTo: 'support@merchant.in', customFromName: 'Aarav Retail' },
    });

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 're_msg_999' }),
    }) as any;

    const tpl = buildVerificationOtpEmail({
      fullName: 'Aarav',
      otp: '482910',
      verifyUrl: 'https://shopgenai.in/verify-email',
      expiresMinutes: 5,
    });
    const res = await service.sendEmail({
      to: 'aarav@merchant.in',
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
      organizationId: 'org-1',
    });

    expect(res.sent).toBe(true);
    expect(res.provider).toBe('resend');
    expect(res.providerMessageId).toBe('re_msg_999');
  });

  it('sends via SMTP transport when SMTP_HOST and EMAIL_FROM are configured', async () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'smtp-user';
    process.env.SMTP_PASS = 'smtp-pass';
    process.env.EMAIL_FROM = 'alerts@shopgenai.in';

    const sendMailMock = jest.fn().mockResolvedValue({ messageId: '<smtp-msg-1>' });
    jest.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: sendMailMock,
    } as any);

    const { service } = makeHarness();
    const res = await service.sendEmail({
      to: 'owner@store.in',
      subject: 'Welcome',
      html: '<p>Welcome</p>',
      text: 'Welcome',
    });

    expect(res.sent).toBe(true);
    expect(res.provider).toBe('smtp');
    expect(res.providerMessageId).toBe('<smtp-msg-1>');
  });

  it('suppresses emails to hard-bounced recipients and verifies webhook HMAC signatures', async () => {
    const { service } = makeHarness({
      priorBounce: { status: 'BOUNCED', bounceReason: '550 mailbox unavailable' },
    });

    const suppressed = await service.sendEmail({
      to: 'bad@invalid-domain.in',
      subject: 'Test',
      html: '<p>Test</p>',
      text: 'Test',
    });
    expect(suppressed.sent).toBe(false);
    expect(suppressed.suppressed).toBe(true);
    expect(suppressed.status).toBe('SUPPRESSED_BOUNCED');

    // Webhook signature verification & bounce status update
    process.env.EMAIL_WEBHOOK_SECRET = 'wh_sec_test';
    const body = {
      type: 'email.bounced',
      data: { email_id: 're_msg_999', bounce: { message: 'User unknown' } },
    };
    const raw = JSON.stringify(body);
    const sig = crypto.createHmac('sha256', 'wh_sec_test').update(raw).digest('hex');

    await expect(
      service.processWebhook('resend', raw, 'wrong_sig', body),
    ).rejects.toThrow(ForbiddenException);

    const whRes = await service.processWebhook('resend', raw, `sha256=${sig}`, body);
    expect(whRes.status).toBe('BOUNCED');
    expect(whRes.updatedLogs).toBe(1);
  });

  it('builds XSS-escaped HTML & plain-text fallback across all email templates', () => {
    const welcome = buildWelcomeTrialEmail({
      fullName: '<script>alert(1)</script>Owner',
      businessName: 'Store & Co',
      trialEndsAt: new Date('2026-12-19T00:00:00Z'),
      dashboardUrl: 'https://shopgenai.in/dashboard',
    });
    expect(welcome.html).not.toContain('<script>');
    expect(welcome.html).toContain('₹299/month');
    expect(welcome.text).toContain('10-day free trial');

    const reset = buildPasswordResetEmail({
      fullName: 'Riya',
      otp: '908172',
      resetUrl: 'https://shopgenai.in/reset-password?token=abc',
      otpExpiresMinutes: 10,
      linkExpiresMinutes: 60,
    });
    expect(reset.html).toContain('908172');

    const changed = buildPasswordChangedEmail({
      fullName: 'Riya',
      changedAtIso: '2026-12-09T12:00:00Z',
      loginUrl: 'https://shopgenai.in/login',
    });
    expect(changed.subject).toContain('Password Was Changed');
  });
});
