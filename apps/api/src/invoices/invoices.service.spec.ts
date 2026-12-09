import { BadRequestException } from '@nestjs/common';
import { InvoicesService } from './invoices.service';

describe('InvoicesService OCR & Python AI integration', () => {
  const originalAiUrl = process.env.AI_SERVICE_URL;
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalAiUrl === undefined) {
      delete process.env.AI_SERVICE_URL;
    } else {
      process.env.AI_SERVICE_URL = originalAiUrl;
    }
  });

  function makeService() {
    const usageCreate = jest.fn().mockResolvedValue({ id: 'usage-1' });
    const prismaMock: any = {
      usageRecord: { create: usageCreate },
    };
    const storageMock: any = {
      saveFile: jest.fn().mockResolvedValue({
        url: '/api/files/invoices/test.png',
        storageMode: 'local',
        key: 'invoices/test.png',
      }),
    };
    const whatsappMock: any = {
      sanitizeText: jest.fn((t: string) => t),
    };
    const service = new InvoicesService(
      prismaMock,
      { log: jest.fn() } as any,
      storageMock,
      whatsappMock,
    );
    const user: any = {
      id: 'user-1',
      organizationId: 'org-1',
      tenantRole: 'BUSINESS_OWNER',
      globalRole: 'USER',
    };
    return { service, user, storageMock, usageCreate };
  }

  it('forwards uploaded PNG to Python AI microservice and preserves structured OCR output', async () => {
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:8000';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        customerName: 'Apex Traders',
        invoiceNumber: 'INV-990',
        invoiceDate: '2026-12-01',
        dueDate: '2026-12-20',
        lineItems: [{ description: 'Item A', quantity: 2, unitPrice: 500, lineTotal: 1000, valid: true }],
        subtotal: 1000,
        taxAmount: 180,
        totalAmount: 1180,
        amount: 1180,
        totalsValid: true,
        unreadable: false,
        ocrMethod: 'rapidocr',
        missingFields: [],
        validationWarnings: [],
        confidenceScore: 91.5,
        needsOwnerConfirmation: true,
        lowConfidenceFlag: false,
        rawTextPreview: 'Bill To: Apex Traders...',
      }),
    } as any);

    const { service, user } = makeService();
    const res = await service.extractAndStageInvoice(
      user,
      {
        originalname: 'invoice.png',
        mimetype: 'image/png',
        buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      } as any,
    );

    expect(res.extractionEngine).toBe('python-ai');
    expect(res.extracted.invoiceNumber).toBe('INV-990');
    expect(res.extracted.totalAmount).toBe(1180);
    expect(res.extracted.lineItems).toHaveLength(1);
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe(
      'http://127.0.0.1:8000/ocr/extract-invoice',
    );
  });

  it('handles Python AI timeout cleanly and marks binary uploads unreadable instead of inventing values', async () => {
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:8000';
    const timeoutErr = new Error('The operation timed out');
    timeoutErr.name = 'TimeoutError';
    global.fetch = jest.fn().mockRejectedValue(timeoutErr);

    const { service, user } = makeService();
    const res = await service.extractAndStageInvoice(
      user,
      {
        originalname: 'scan.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\n%binary'),
      } as any,
    );

    expect(res.extractionEngine).toBe('deterministic-fallback');
    expect(res.aiFallbackReason).toBe('AI service request timed out');
    expect(res.extracted.unreadable).toBe(true);
    expect(res.extracted.customerName).toBeNull();
    expect(res.extracted.invoiceNumber).toBeNull();
    expect(res.extracted.dueDate).toBeNull();
    expect(res.extracted.totalAmount).toBeNull();
    expect(res.extracted.lowConfidenceFlag).toBe(true);
  });

  it('keeps pasted rawText fallback honest without inventing missing fields', async () => {
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:8000';
    global.fetch = jest.fn().mockRejectedValue(new Error('ECONNREFUSED secret_internal'));

    const { service, user } = makeService();
    const res = await service.extractAndStageInvoice(
      user,
      undefined,
      'Bill To: Gupta Brothers\nTotal: ₹2500',
    );

    expect(res.extractionEngine).toBe('deterministic-fallback');
    expect(res.aiFallbackReason).toBe('AI service unreachable');
    expect(res.extracted.customerName).toBe('Gupta Brothers');
    expect(res.extracted.amount).toBe(2500);
    expect(res.extracted.invoiceNumber).toBeNull();
    expect(res.extracted.dueDate).toBeNull();
    expect(res.extracted.missingFields).toContain('invoiceNumber');
    expect(res.extracted.missingFields).toContain('dueDate');
  });

  it('rejects empty upload with BadRequestException', async () => {
    const { service, user } = makeService();
    await expect(service.extractAndStageInvoice(user, undefined, '   ')).rejects.toThrow(
      BadRequestException,
    );
  });
});
