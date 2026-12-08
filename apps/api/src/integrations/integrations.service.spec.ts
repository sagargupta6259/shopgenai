import { IntegrationDiagnosticsService } from './integrations.service';

describe('IntegrationDiagnosticsService', () => {
  const envBackup = { ...process.env };
  const originalFetch = global.fetch;

  const mockPrisma: any = {
    $queryRawUnsafe: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    billingWebhookEvent: {
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    uploadedFile: {
      count: jest.fn().mockResolvedValue(2),
    },
  };

  const mockWhatsapp: any = {
    getConfigStatus: jest.fn(),
  };

  beforeEach(() => {
    process.env = { ...envBackup };
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    delete process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
    delete process.env.AI_API_KEY;
    delete process.env.EMAIL_PROVIDER_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.STORAGE_ENDPOINT;
    delete process.env.STORAGE_BUCKET;
    delete process.env.STORAGE_ACCESS_KEY;
    delete process.env.STORAGE_SECRET_KEY;

    mockWhatsapp.getConfigStatus.mockReturnValue({
      provider: 'META_WHATSAPP_CLOUD_API',
      mode: 'configuration-pending',
      configured: false,
      configurationPending: true,
      webhookConfigured: false,
      templateName: 'payment_reminder_v1',
      templateLanguage: 'en_US',
      phoneNumberIdPreview: null,
      businessAccountIdPreview: null,
      missingCredentials: [
        'WHATSAPP_ACCESS_TOKEN',
        'WHATSAPP_PHONE_NUMBER_ID',
        'WHATSAPP_BUSINESS_ACCOUNT_ID',
      ],
      missingWebhookConfig: ['WHATSAPP_WEBHOOK_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET'],
    });

    global.fetch = jest.fn().mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:8000')) as any;
  });

  afterAll(() => {
    process.env = envBackup;
    global.fetch = originalFetch;
  });

  it('reports Not Configured and Connection Failed accurately without dummy Test Mode', async () => {
    const service = new IntegrationDiagnosticsService(mockPrisma, mockWhatsapp);
    const report = await service.inspectAll();

    expect(report.database.status).toBe('Connected');
    const map = Object.fromEntries(report.integrations.map((i) => [i.key, i]));

    expect(map.razorpayBilling.status).toBe('Not Configured');
    expect(map.razorpayBilling.missingFields).toEqual(['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET']);
    expect(map.razorpayWebhooks.status).toBe('Not Configured');
    expect(map.llmAiApi.status).toBe('Connection Failed');
    expect(map.emailProvider.status).toBe('Not Configured');
    expect(map.whatsappBusinessApi.status).toBe('Not Configured');
    expect(map.s3Storage.status).toBe('Not Configured');
  });

  it('distinguishes rzp_test_ Test Mode vs rzp_live_ and detects Partial / Env Desync', async () => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_123456789';
    process.env.RAZORPAY_KEY_SECRET = 'secret_test';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test';
    process.env.AI_API_KEY = 'sk-test';
    process.env.EMAIL_PROVIDER_KEY = 're_test_key';
    delete process.env.EMAIL_FROM;

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ status: 'ok', llmConfigured: false, mode: 'deterministic-fallback' }),
    }) as any;

    const service = new IntegrationDiagnosticsService(mockPrisma, mockWhatsapp);
    const report = await service.inspectAll();
    const map = Object.fromEntries(report.integrations.map((i) => [i.key, i]));

    expect(map.razorpayBilling.status).toBe('Test Mode');
    expect(map.razorpayBilling.mode).toBe('rzp_test');
    expect(map.razorpayWebhooks.status).toBe('Test Mode');
    expect(map.llmAiApi.status).toBe('Partially Configured');
    expect(map.emailProvider.status).toBe('Partially Configured');
    expect(map.emailProvider.missingFields).toEqual(['EMAIL_FROM']);
  });
});
