import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as cookieParser from 'cookie-parser';
import * as crypto from 'crypto';
import * as request from 'supertest';
import { execSync } from 'child_process';
import { AppModule } from '../src/app.module';
import { BillingService } from '../src/billing/billing.service';
import { createCsrfOriginMiddleware } from '../src/common/origin-guard.util';
import { PrismaExceptionFilter } from '../src/common/prisma-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('ShopGen AI End-to-End Suite', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const founderEmail = 'founder.e2e@shopgenai.test';
  const founderPassword = 'FounderStrongPass!2026';
  const rzpSecret = 'test_rzp_secret_12345';
  const rzpWebhookSecret = 'test_rzp_webhook_12345';

  let founderToken = '';
  let tenantAToken = '';
  let tenantAStoreId = '';
  let tenantAOrgId = '';
  let tenantAProductId = '';
  let tenantBToken = '';
  let staffToken = '';

  beforeAll(async () => {
    process.env.FOUNDER_EMAIL = founderEmail;
    process.env.FOUNDER_PASSWORD = founderPassword;
    process.env.RAZORPAY_KEY_SECRET = rzpSecret;
    process.env.RAZORPAY_WEBHOOK_SECRET = rzpWebhookSecret;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    app.use(createCsrfOriginMiddleware());
    app.useGlobalFilters(new PrismaExceptionFilter());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    prisma = app.get(PrismaService);

    // Clean test users if re-running locally
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [
            founderEmail,
            'owner.a@shopgenai.test',
            'owner.b@shopgenai.test',
            'staff.a@shopgenai.test',
            'manager.a@shopgenai.test',
            'admin.a@shopgenai.test',
            'orphan.check@shopgenai.test',
            'workflow.owner@shopgenai.test',
            'workflow.manager@shopgenai.test',
            'dbrel.owner@shopgenai.test',
            'dbrel.owner@shopgenai.test',
          ],
        },
      },
    });

    // Run bootstrap-founder script to verify real CLI bootstrap
    execSync('npx ts-node src/scripts/bootstrap-founder.ts', {
      cwd: process.cwd(),
      env: { ...process.env, FOUNDER_EMAIL: founderEmail, FOUNDER_PASSWORD: founderPassword },
      stdio: 'pipe',
    });
  });

  afterAll(async () => {
    const testUsers = await prisma.user.findMany({
      where: {
        email: {
          in: [
            founderEmail,
            'owner.a@shopgenai.test',
            'owner.b@shopgenai.test',
            'staff.a@shopgenai.test',
            'manager.a@shopgenai.test',
            'admin.a@shopgenai.test',
            'orphan.check@shopgenai.test',
            'workflow.owner@shopgenai.test',
            'workflow.manager@shopgenai.test',
            'dbrel.owner@shopgenai.test',
            'dbrel.owner@shopgenai.test',
          ],
        },
      },
      include: { memberships: true },
    });
    const orgIds = testUsers.flatMap((u) => u.memberships.map((m) => m.organizationId));
    if (orgIds.length > 0) {
      await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    }
    await prisma.user.deleteMany({
      where: { id: { in: testUsers.map((u) => u.id) } },
    });
    await prisma.founderApprovalRequest.deleteMany({
      where: { title: { contains: 'E2E' } },
    });
    await prisma.billingWebhookEvent.deleteMany({
      where: { eventKey: { startsWith: 'evt_e2e_' } },
    });
    await prisma.platformSetting.upsert({
      where: { key: 'AUTOMATION_GLOBAL_KILL_SWITCH' },
      update: { valueJson: { enabled: false, reason: null } },
      create: { key: 'AUTOMATION_GLOBAL_KILL_SWITCH', valueJson: { enabled: false, reason: null } },
    });
    await app.close();
  });

  it('1. Founder login works on /auth/founder/login and blocks normal /auth/login', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: founderEmail, password: founderPassword })
      .expect(403);

    const res = await request(app.getHttpServer())
      .post('/api/auth/founder/login')
      .send({ email: founderEmail, password: founderPassword })
      .expect(200);

    expect(res.body.accessToken).toBeDefined();
    expect(res.body.user.globalRole).toBe('FOUNDER_SUPER_ADMIN');
    founderToken = res.body.accessToken;
  });

  it('2. Customer registration, email verification, 10-day free trial, and duplicate trial prevention', async () => {
    const regA = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        fullName: 'Owner Alpha',
        email: 'owner.a@shopgenai.test',
        password: 'Password123!',
        businessName: 'Alpha Retail',
      })
      .expect(201);

    expect(regA.body.verificationToken).toBeDefined();

    // Verify email -> activates 10-day trial
    const verA = await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: regA.body.verificationToken })
      .expect(200);
    expect(verA.body.trialEndsAt).toBeDefined();

    // Re-using verification token fails
    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: regA.body.verificationToken })
      .expect(400);

    const loginA = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'owner.a@shopgenai.test', password: 'Password123!' })
      .expect(200);

    tenantAToken = loginA.body.accessToken;
    tenantAOrgId = loginA.body.user.activeOrganization.id;
    tenantAStoreId = loginA.body.user.activeOrganization.businesses[0].stores[0].id;
    expect(loginA.body.user.activeOrganization.subscriptionStatus).toBe('TRIAL_ACTIVE');
    expect(loginA.body.user.activeOrganization.trialDaysRemaining).toBe(10);

    // Register Tenant B
    const regB = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        fullName: 'Owner Beta',
        email: 'owner.b@shopgenai.test',
        password: 'Password123!',
        businessName: 'Beta Wholesale',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: regB.body.verificationToken })
      .expect(200);

    const loginB = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'owner.b@shopgenai.test', password: 'Password123!' })
      .expect(200);
    tenantBToken = loginB.body.accessToken;
  });

  it('3. Normal customer is forbidden from Founder APIs', async () => {
    await request(app.getHttpServer())
      .get('/api/founder/analytics')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(403);

    const founderAnalytics = await request(app.getHttpServer())
      .get('/api/founder/analytics')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);

    expect(founderAnalytics.body.cards.totalRegisteredUsers).toBeGreaterThanOrEqual(2);
  });

  it('4. Product CRUD, Purchase WAC update, POS Sale COGS snapshot, Expense & Smart Profit Tracker', async () => {
    // Create product with 10 opening stock @ ₹400, selling @ ₹650
    const prodRes = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: tenantAStoreId,
        name: 'Cotton Shirt',
        sku: 'SHIRT-001',
        purchasePrice: 400,
        sellingPrice: 650,
        availableQty: 10,
      })
      .expect(201);

    tenantAProductId = prodRes.body.id;

    // Purchase 10 more shirts @ ₹500 -> WAC becomes (10*400 + 10*500)/20 = ₹450
    await request(app.getHttpServer())
      .post('/api/purchases')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: tenantAStoreId,
        items: [{ productId: tenantAProductId, qty: 10, unitCost: 500 }],
      })
      .expect(201);

    // Sell 2 shirts @ ₹650 => revenue = 1300, COGS snapshot = 900, grossProfit = 400
    const saleRes = await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: tenantAStoreId,
        paymentMode: 'UPI',
        items: [{ productId: tenantAProductId, qty: 2, price: 650 }],
      })
      .expect(201);

    expect(saleRes.body.revenue).toBe(1300);
    expect(saleRes.body.cogs).toBe(900);
    expect(saleRes.body.grossProfit).toBe(400);
    expect(saleRes.body.id).toBeDefined();
    expect(saleRes.body.items[0].id).toBeDefined();

    // Change product purchase price later -> historical sale COGS must NOT change!
    await request(app.getHttpServer())
      .patch(`/api/products/${tenantAProductId}`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ purchasePrice: 999 })
      .expect(200);

    // Record ₹150 expense -> Net profit = 400 - 150 = 250
    await request(app.getHttpServer())
      .post('/api/expenses')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ storeId: tenantAStoreId, category: 'Electricity', amount: 150 })
      .expect(201);

    const profitRes = await request(app.getHttpServer())
      .get(`/api/reports/profit/daily?storeId=${tenantAStoreId}`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);

    expect(profitRes.body.revenue).toBe(1300);
    expect(profitRes.body.cogs).toBe(900);
    expect(profitRes.body.grossProfit).toBe(400);
    expect(profitRes.body.expenses).toBe(150);
    expect(profitRes.body.netProfit).toBe(250);
  });

  it('5. Multi-tenant isolation & Staff RBAC cost/profit restriction', async () => {
    // Tenant B cannot see Tenant A's product
    const listB = await request(app.getHttpServer())
      .get('/api/products')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .expect(200);
    expect(listB.body.data.find((p: any) => p.id === tenantAProductId)).toBeUndefined();

    // Tenant B cannot update Tenant A's product
    await request(app.getHttpServer())
      .patch(`/api/products/${tenantAProductId}`)
      .set('Authorization', `Bearer ${tenantBToken}`)
      .send({ sellingPrice: 1 })
      .expect(404);

    // Add Staff user in Tenant A
    await request(app.getHttpServer())
      .post('/api/team')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        fullName: 'Staff Alpha',
        email: 'staff.a@shopgenai.test',
        password: 'Password123!',
        role: 'STAFF',
        storeId: tenantAStoreId,
      })
      .expect(201);

    const staffLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'staff.a@shopgenai.test', password: 'Password123!' })
      .expect(200);
    staffToken = staffLogin.body.accessToken;

    // Staff cannot view profit reports
    await request(app.getHttpServer())
      .get('/api/reports/profit/daily')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(403);

    // Staff product list hides purchasePrice & avgCost
    const staffProds = await request(app.getHttpServer())
      .get('/api/products')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);
    expect(staffProds.body.data[0].purchasePrice).toBeUndefined();
    expect(staffProds.body.data[0].avgCost).toBeUndefined();
  });

  it('6. Invoice OCR extraction, Reminder approval, AI Reply Classification & AI Advisor', async () => {
    const ocrRes = await request(app.getHttpServer())
      .post('/api/invoices/upload')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .field('rawText', 'Bill To: Kapoor Distributors\nInvoice No: KD-404\nTotal: ₹12500\nDue Date: 2026-12-20')
      .expect(201);

    expect(ocrRes.body.extracted.invoiceNumber).toBe('KD-404');
    expect(ocrRes.body.extracted.amount).toBe(12500);

    const invRes = await request(app.getHttpServer())
      .post('/api/invoices')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: tenantAStoreId,
        customerName: ocrRes.body.extracted.customerName,
        invoiceNumber: ocrRes.body.extracted.invoiceNumber,
        amount: ocrRes.body.extracted.amount,
        dueDate: ocrRes.body.extracted.dueDate,
        confirmedByOwner: true,
      })
      .expect(201);

    const remRes = await request(app.getHttpServer())
      .post(`/api/invoices/${invRes.body.id}/reminders`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ channel: 'WHATSAPP', ownerApproved: true })
      .expect(201);

    const clsRes = await request(app.getHttpServer())
      .post(`/api/invoices/reminders/${remRes.body.reminder.id}/classify-reply`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ replyText: 'Maal kharab tha, paisa nahi dunga' })
      .expect(201);

    expect(clsRes.body.replyClass).toBe('DISPUTE');
    expect(clsRes.body.aiAction).toBe('pause_reminders_alert_owner');

    const aiRes = await request(app.getHttpServer())
      .post('/api/ai/ask')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ question: 'How much profit did I make today?', language: 'en' })
      .expect(201);

    expect(aiRes.body.intent).toBe('TODAY_PROFIT');
    expect(aiRes.body.answer).toContain('250');
  });

  it('7. Trial Expiration restricts paid routes, missing gateway keys return 503, and Razorpay signature + fetch activates ₹299/mo subscription', async () => {
    const billingService = app.get(BillingService);

    // Expire Tenant A trial in DB
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await prisma.organization.update({
      where: { id: tenantAOrgId },
      data: { trialEndsAt: past },
    });
    await prisma.subscription.updateMany({
      where: { organizationId: tenantAOrgId },
      data: { trialEndDate: past },
    });

    // Operational endpoint returns 402 SUBSCRIPTION_REQUIRED
    await request(app.getHttpServer())
      .get('/api/products')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(402);

    // Without RAZORPAY_KEY_ID/SECRET configured, gateway order creation returns 503 (never fakes QR)
    delete process.env.RAZORPAY_KEY_ID;
    await request(app.getHttpServer())
      .post('/api/billing/dynamic-upi/order')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ consentGiven: true })
      .expect(503);

    // Mock Razorpay Merchant Gateway client for deterministic test verification
    let qrSeq = 0;
    const mockGateway: any = {
      orders: {
        create: jest.fn(async (params: any) => ({
          id: `order_rzp_${++qrSeq}`,
          amount: params.amount,
          currency: 'INR',
        })),
        fetchPayments: jest.fn(async () => ({ items: [] })),
      },
      qrCode: {
        create: jest.fn(async (params: any) => ({
          id: `qr_rzp_${qrSeq}`,
          image_url: `https://rzp.io/i/qr_rzp_${qrSeq}`,
          payment_amount: params.payment_amount,
          status: 'active',
        })),
        fetchAllPayments: jest.fn(async () => ({ items: [] })),
        close: jest.fn(async () => ({ status: 'closed' })),
      },
      payments: {
        fetch: jest.fn(async (payId: string) => ({
          id: payId,
          order_id: `order_rzp_${qrSeq}`,
          amount: 29900,
          currency: 'INR',
          status: 'captured',
        })),
      },
    };
    jest.spyOn(billingService as any, 'createRazorpayClient').mockReturnValue(mockGateway);

    // Create ₹299 Dynamic UPI order with consent
    const orderRes = await request(app.getHttpServer())
      .post('/api/billing/dynamic-upi/order')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ consentGiven: true })
      .expect(201);

    expect(orderRes.body.amountInr).toBe(299);
    expect(orderRes.body.amountPaise).toBe(29900);
    expect(orderRes.body.qrImageUrl).toContain('qr_rzp_');
    const rzpOrderId = orderRes.body.razorpayOrderId;
    const paymentId = `pay_e2e_${Date.now()}`;

    // Invalid signature rejected
    await request(app.getHttpServer())
      .post('/api/billing/verify-payment')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: 'invalid_sig',
      })
      .expect(400);

    // Valid HMAC-SHA256 signature + gateway payment fetch activates subscription
    const validSig = crypto
      .createHmac('sha256', rzpSecret)
      .update(`${rzpOrderId}|${paymentId}`)
      .digest('hex');

    const verifyRes = await request(app.getHttpServer())
      .post('/api/billing/verify-payment')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: validSig,
      })
      .expect(200);

    expect(verifyRes.body.status).toBe('ACTIVE');

    // Access restored!
    await request(app.getHttpServer())
      .get('/api/products')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);
  });

  it('8. Dynamic UPI QR rejects ₹1 underpayments, rejects duplicate payment refs, handles expiry, and activates on signed ₹299 webhook', async () => {
    const loginB = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'owner.b@shopgenai.test', password: 'Password123!' })
      .expect(200);
    const tenantBOrgId = loginB.body.user.activeOrganization.id;
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await prisma.organization.update({
      where: { id: tenantBOrgId },
      data: { trialEndsAt: past },
    });
    await prisma.subscription.updateMany({
      where: { organizationId: tenantBOrgId },
      data: { trialEndDate: past },
    });

    await request(app.getHttpServer())
      .get('/api/products')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .expect(402);

    // Generate Dynamic UPI order #1
    const ord1 = await request(app.getHttpServer())
      .post('/api/billing/dynamic-upi/order')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .send({ consentGiven: true })
      .expect(201);

    // Attempt underpayment (₹1 = 100 paise) via signed webhook -> MUST REJECT!
    const underpayPayload = JSON.stringify({
      event: 'qr_code.credited',
      payload: {
        qr_code: { entity: { id: ord1.body.qrCodeId } },
        payment: {
          entity: {
            id: `pay_under_${Date.now()}`,
            order_id: ord1.body.razorpayOrderId,
            amount: 100,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const underSig = crypto
      .createHmac('sha256', rzpWebhookSecret)
      .update(underpayPayload)
      .digest('hex');

    await request(app.getHttpServer())
      .post('/api/webhooks/razorpay')
      .set('x-razorpay-signature', underSig)
      .set('Content-Type', 'application/json')
      .send(underpayPayload)
      .expect(400);

    // Tenant B MUST remain restricted after ₹1 underpayment attempt
    await request(app.getHttpServer())
      .get('/api/products')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .expect(402);

    // Generate new Dynamic UPI order #2 after failure, test expiry, then generate order #3
    const ord2 = await request(app.getHttpServer())
      .post('/api/billing/dynamic-upi/order')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .send({ consentGiven: true })
      .expect(201);

    await prisma.payment.update({
      where: { internalOrderId: ord2.body.orderId },
      data: { expiresAt: past },
    });

    const expStatus = await request(app.getHttpServer())
      .get(`/api/billing/dynamic-upi/order/${ord2.body.orderId}/status`)
      .set('Authorization', `Bearer ${tenantBToken}`)
      .expect(200);
    expect(expStatus.body.status).toBe('EXPIRED');
    expect(expStatus.body.canRetry).toBe(true);

    // Generate order #3 and test valid ₹299 signed webhook activation
    const ord3 = await request(app.getHttpServer())
      .post('/api/billing/dynamic-upi/order')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .send({ consentGiven: true })
      .expect(201);

    const validPayId = `pay_qr_valid_${Date.now()}`;
    const validPayload = JSON.stringify({
      event: 'qr_code.credited',
      payload: {
        qr_code: { entity: { id: ord3.body.qrCodeId } },
        payment: {
          entity: {
            id: validPayId,
            order_id: ord3.body.razorpayOrderId,
            amount: 29900,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const validWebhookSig = crypto
      .createHmac('sha256', rzpWebhookSecret)
      .update(validPayload)
      .digest('hex');

    await request(app.getHttpServer())
      .post('/api/webhooks/razorpay')
      .set('x-razorpay-signature', validWebhookSig)
      .set('Content-Type', 'application/json')
      .send(validPayload)
      .expect(200);

    // Access restored!
    await request(app.getHttpServer())
      .get('/api/products')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .expect(200);

    // Duplicate payment ID on another order must be rejected!
    const ord4 = await request(app.getHttpServer())
      .post('/api/billing/dynamic-upi/order')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .send({ consentGiven: true })
      .expect(201);

    const dupPayload = JSON.stringify({
      event: 'qr_code.credited',
      payload: {
        qr_code: { entity: { id: ord4.body.qrCodeId } },
        payment: {
          entity: {
            id: validPayId,
            order_id: ord4.body.razorpayOrderId,
            amount: 29900,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const dupSig = crypto
      .createHmac('sha256', rzpWebhookSecret)
      .update(dupPayload)
      .digest('hex');

    await request(app.getHttpServer())
      .post('/api/webhooks/razorpay')
      .set('x-razorpay-signature', dupSig)
      .set('Content-Type', 'application/json')
      .send(dupPayload)
      .expect(409);

    // Founder dynamic-orders visibility works
    const founderOrders = await request(app.getHttpServer())
      .get('/api/founder/dynamic-orders')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    expect(founderOrders.body.some((o: any) => o.internalOrderId === ord3.body.orderId)).toBe(true);
  });

  it('9. Meta WhatsApp Cloud API: config-pending, owner approval, opt-in, template send, webhook verification, HMAC signature, dedup & AI reply handling', async () => {
    // Restore Tenant A trial so Payment Recovery routes are active
    const future = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    await prisma.organization.update({
      where: { id: tenantAOrgId },
      data: { trialEndsAt: future, subscriptionStatus: 'TRIAL_ACTIVE' },
    });
    await prisma.subscription.updateMany({
      where: { organizationId: tenantAOrgId },
      data: { status: 'TRIAL_ACTIVE', trialEndDate: future, currentPeriodEnd: future },
    });

    const prevWaToken = process.env.WHATSAPP_ACCESS_TOKEN;
    const prevWaPhone = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const prevWaWaba = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
    const prevWaVerify = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    const prevWaSecret = process.env.WHATSAPP_APP_SECRET;
    const prevWaTemplate = process.env.WHATSAPP_TEMPLATE_NAME;
    const prevWaLang = process.env.WHATSAPP_TEMPLATE_LANG;
    const originalFetch = global.fetch;
    const runTag = Date.now();
    const outWamid = `wamid.HBgMOTE3OTAzMjEzNDcwVAgA.${runTag}`;
    const inClaimsWamid = `wamid.inbound.claimspaid.${runTag}`;
    const inDisputeWamid = `wamid.inbound.dispute.${runTag}`;

    try {
      // 1) Configuration-pending check when Meta env vars are empty
      delete process.env.WHATSAPP_ACCESS_TOKEN;
      delete process.env.WHATSAPP_PHONE_NUMBER_ID;
      delete process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;

      const statusPending = await request(app.getHttpServer())
        .get('/api/invoices/whatsapp/status')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(200);
      expect(statusPending.body.configured).toBe(false);
      expect(statusPending.body.configurationPending).toBe(true);
      expect(statusPending.body.mode).toBe('configuration-pending');

      const waInv = await request(app.getHttpServer())
        .post('/api/invoices')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({
          storeId: tenantAStoreId,
          customerName: 'Sagar Kirana',
          customerPhone: '7903213470',
          invoiceNumber: 'WA-INV-1001',
          amount: 1000,
          dueDate: '2026-12-25',
          confirmedByOwner: true,
        })
        .expect(201);

      // Sending while configuration-pending must NOT claim sent!
      const pendingRem = await request(app.getHttpServer())
        .post(`/api/invoices/${waInv.body.id}/reminders`)
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ channel: 'WHATSAPP', ownerApproved: true })
        .expect(201);
      expect(pendingRem.body.sent).toBe(false);
      expect(pendingRem.body.configurationPending).toBe(true);
      expect(pendingRem.body.reminder.status).toBe('CONFIGURATION_PENDING');
      expect(pendingRem.body.reminder.sentAt).toBeNull();

      // 2) Draft requires owner approval before sending
      const draftRem = await request(app.getHttpServer())
        .post(`/api/invoices/${waInv.body.id}/reminders`)
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ channel: 'WHATSAPP', ownerApproved: false })
        .expect(201);
      expect(draftRem.body.reminder.ownerApproved).toBe(false);
      expect(draftRem.body.reminder.status).toBe('AWAITING_OWNER_APPROVAL');
      expect(draftRem.body.sent).toBe(false);

      // Staff cannot approve sending reminders
      await request(app.getHttpServer())
        .post(`/api/invoices/${waInv.body.id}/reminders`)
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ channel: 'WHATSAPP', ownerApproved: true })
        .expect(403);

      // 3) Opt-out blocks WhatsApp reminders until opted back in
      await request(app.getHttpServer())
        .patch(`/api/invoices/customers/${waInv.body.customerId}/whatsapp-opt-in`)
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ whatsappOptIn: false })
        .expect(200);

      await request(app.getHttpServer())
        .post(`/api/invoices/${waInv.body.id}/reminders`)
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ channel: 'WHATSAPP', ownerApproved: true })
        .expect(400);

      await request(app.getHttpServer())
        .patch(`/api/invoices/customers/${waInv.body.customerId}/whatsapp-opt-in`)
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ whatsappOptIn: true })
        .expect(200);

      // 4) Configure test Meta env vars & mock Graph API responses
      const testVerifyToken = 'shopgen_wa_verify_token_e2e';
      const testAppSecret = 'shopgen_wa_app_secret_e2e';
      process.env.WHATSAPP_ACCESS_TOKEN = 'test_meta_access_token';
      process.env.WHATSAPP_PHONE_NUMBER_ID = '999888777666';
      process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = '111222333444';
      process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = testVerifyToken;
      process.env.WHATSAPP_APP_SECRET = testAppSecret;
      process.env.WHATSAPP_TEMPLATE_NAME = 'payment_reminder_v1';
      process.env.WHATSAPP_TEMPLATE_LANG = 'en_US';

      const statusLive = await request(app.getHttpServer())
        .get('/api/invoices/whatsapp/status')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(200);
      expect(statusLive.body.configured).toBe(true);
      expect(statusLive.body.webhookConfigured).toBe(true);
      // Must never expose secret token values
      expect(JSON.stringify(statusLive.body)).not.toContain('test_meta_access_token');

      let fetchCallCount = 0;
      let capturedBody: any = null;
      global.fetch = jest.fn(async (url: any, init?: any) => {
        if (String(url).includes('graph.facebook.com')) {
          fetchCallCount += 1;
          capturedBody = JSON.parse(init?.body || '{}');
          if (fetchCallCount === 1) {
            return {
              ok: false,
              status: 400,
              json: async () => ({
                error: { code: 131030, message: 'Recipient phone number not in allowed list' },
              }),
            } as any;
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              messaging_product: 'whatsapp',
              messages: [{ id: outWamid }],
            }),
          } as any;
        }
        return originalFetch(url, init);
      }) as any;

      // Failed Meta API call must save FAILED status and errorMessage
      const errRem = await request(app.getHttpServer())
        .post(`/api/invoices/${waInv.body.id}/reminders`)
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ channel: 'WHATSAPP', ownerApproved: true })
        .expect(201);
      expect(errRem.body.sent).toBe(false);
      expect(errRem.body.mode).toBe('live-error');
      expect(errRem.body.reminder.status).toBe('FAILED');
      expect(errRem.body.reminder.errorMessage).toContain('131030');

      // Successful approval & send dispatches template parameters and stores wamid
      const okRem = await request(app.getHttpServer())
        .post(`/api/invoices/reminders/${draftRem.body.reminder.id}/approve`)
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(201);
      expect(okRem.body.sent).toBe(true);
      expect(okRem.body.mode).toBe('live');
      expect(okRem.body.externalMessageId).toBe(outWamid);
      expect(okRem.body.reminder.status).toBe('SENT');
      expect(capturedBody?.to).toBe('917903213470');
      expect(capturedBody?.template?.name).toBe('payment_reminder_v1');
      expect(capturedBody?.template?.components?.[0]?.parameters).toHaveLength(4);

      // 5) Webhook GET verification
      await request(app.getHttpServer())
        .get(`/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc`)
        .expect(403);

      const challengeRes = await request(app.getHttpServer())
        .get(
          `/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${testVerifyToken}&hub.challenge=verify_998877`,
        )
        .expect(200);
      expect(challengeRes.text).toBe('verify_998877');

      // 6) Webhook POST signature validation + status updates + AI reply handling + deduplication
      const signMeta = (raw: string) =>
        `sha256=${crypto.createHmac('sha256', testAppSecret).update(raw).digest('hex')}`;

      const deliveredPayload = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                field: 'messages',
                value: {
                  statuses: [
                    {
                      id: outWamid,
                      status: 'delivered',
                      timestamp: '1764800000',
                    },
                  ],
                },
              },
            ],
          },
        ],
      });

      // Invalid HMAC signature must be rejected 401
      await request(app.getHttpServer())
        .post('/api/webhooks/whatsapp')
        .set('x-hub-signature-256', 'sha256=deadbeef')
        .set('Content-Type', 'application/json')
        .send(deliveredPayload)
        .expect(401);

      // Valid signed delivery status webhook updates reminder status
      await request(app.getHttpServer())
        .post('/api/webhooks/whatsapp')
        .set('x-hub-signature-256', signMeta(deliveredPayload))
        .set('Content-Type', 'application/json')
        .send(deliveredPayload)
        .expect(200);

      // Customer inbound reply claiming paid must notify retailer and NOT mark invoice PAID
      const claimsPaidPayload = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                field: 'messages',
                value: {
                  metadata: { display_phone_number: '15551234567' },
                  messages: [
                    {
                      id: inClaimsWamid,
                      from: '917903213470',
                      type: 'text',
                      text: { body: 'Already paid via UPI UTR 554433' },
                      context: { id: outWamid },
                    },
                  ],
                },
              },
            ],
          },
        ],
      });

      const inboundRes = await request(app.getHttpServer())
        .post('/api/webhooks/whatsapp')
        .set('x-hub-signature-256', signMeta(claimsPaidPayload))
        .set('Content-Type', 'application/json')
        .send(claimsPaidPayload)
        .expect(200);
      expect(inboundRes.body.processedMessages).toBe(1);
      expect(inboundRes.body.deduplicated).toBe(0);

      // Invoice must NEVER be auto-marked PAID!
      const invAfterClaim = await prisma.invoice.findUnique({
        where: { id: waInv.body.id },
      });
      expect(invAfterClaim?.status).not.toBe('PAID');

      // Duplicate webhook event must be idempotently deduplicated
      const dupInboundRes = await request(app.getHttpServer())
        .post('/api/webhooks/whatsapp')
        .set('x-hub-signature-256', signMeta(claimsPaidPayload))
        .set('Content-Type', 'application/json')
        .send(claimsPaidPayload)
        .expect(200);
      expect(dupInboundRes.body.processedMessages).toBe(0);
      expect(dupInboundRes.body.deduplicated).toBe(1);

      // Verify notifications and WhatsApp message history exist
      const msgsRes = await request(app.getHttpServer())
        .get(`/api/invoices/whatsapp/messages?invoiceId=${waInv.body.id}`)
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(200);
      expect(msgsRes.body.some((m: any) => m.waMessageId === inClaimsWamid)).toBe(true);

      const notifRes = await request(app.getHttpServer())
        .get('/api/notifications')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(200);
      expect(
        notifRes.body.some((n: any) => n.type === 'PAYMENT_CLAIM_VERIFICATION_NEEDED'),
      ).toBe(true);

      // Dispute reply via webhook pauses reminders for that invoice
      const disputePayload = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                field: 'messages',
                value: {
                  messages: [
                    {
                      id: inDisputeWamid,
                      from: '917903213470',
                      type: 'text',
                      text: { body: 'Maal damaged nikla hai, dispute raise kar raha hoon' },
                      context: { id: outWamid },
                    },
                  ],
                },
              },
            ],
          },
        ],
      });

      await request(app.getHttpServer())
        .post('/api/webhooks/whatsapp')
        .set('x-hub-signature-256', signMeta(disputePayload))
        .set('Content-Type', 'application/json')
        .send(disputePayload)
        .expect(200);

      // Subsequent reminder attempt on disputed invoice must be blocked
      await request(app.getHttpServer())
        .post(`/api/invoices/${waInv.body.id}/reminders`)
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ channel: 'WHATSAPP', ownerApproved: true })
        .expect(400);
    } finally {
      global.fetch = originalFetch;
      if (prevWaToken === undefined) delete process.env.WHATSAPP_ACCESS_TOKEN;
      else process.env.WHATSAPP_ACCESS_TOKEN = prevWaToken;
      if (prevWaPhone === undefined) delete process.env.WHATSAPP_PHONE_NUMBER_ID;
      else process.env.WHATSAPP_PHONE_NUMBER_ID = prevWaPhone;
      if (prevWaWaba === undefined) delete process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
      else process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = prevWaWaba;
      if (prevWaVerify === undefined) delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
      else process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = prevWaVerify;
      if (prevWaSecret === undefined) delete process.env.WHATSAPP_APP_SECRET;
      else process.env.WHATSAPP_APP_SECRET = prevWaSecret;
      if (prevWaTemplate === undefined) delete process.env.WHATSAPP_TEMPLATE_NAME;
      else process.env.WHATSAPP_TEMPLATE_NAME = prevWaTemplate;
      if (prevWaLang === undefined) delete process.env.WHATSAPP_TEMPLATE_LANG;
      else process.env.WHATSAPP_TEMPLATE_LANG = prevWaLang;
    }
  });

  it('10. Cross-tenant file protection, sale idempotency, staff price guard, partial return discount accounting, phantom transfer lock & founder refund sync', async () => {
    // 1) Upload validation & Cross-tenant private file download isolation
    await request(app.getHttpServer())
      .post('/api/invoices/upload')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .attach('file', Buffer.from('<html><script>alert(1)</script></html>'), 'bad.html')
      .expect(400);

    const uploadRes = await request(app.getHttpServer())
      .post('/api/invoices/upload')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .attach('file', Buffer.from('Bill To: Private Party\nInvoice No: SEC-101\nTotal: ₹2500'), 'inv.txt')
      .expect(201);

    expect(uploadRes.body.fileUrl).toContain('/api/files/invoices/');

    // Owner Tenant A can fetch their own uploaded file
    await request(app.getHttpServer())
      .get(uploadRes.body.fileUrl)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);

    // Cross-tenant Tenant B must get 403 Forbidden trying to read Tenant A's private file
    await request(app.getHttpServer())
      .get(uploadRes.body.fileUrl)
      .set('Authorization', `Bearer ${tenantBToken}`)
      .expect(403);

    // 2) Sale double-click idempotency, Staff price enforcement, & partial returns with order discount
    const prodRes = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: tenantAStoreId,
        name: 'Return Test Jacket',
        sku: `JKT-${Date.now()}`,
        purchasePrice: 300,
        sellingPrice: 500,
        availableQty: 5,
      })
      .expect(201);
    const jacketId = prodRes.body.id;

    const idemKey = `pos-sale-${Date.now()}`;
    const sale1 = await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .set('x-idempotency-key', idemKey)
      .send({
        storeId: tenantAStoreId,
        discount: 100,
        paymentMode: 'UPI',
        items: [{ productId: jacketId, qty: 2, price: 500 }],
      })
      .expect(201);
    expect(sale1.body.revenue).toBe(900); // 1000 - 100 discount
    expect(sale1.body.grossProfit).toBe(300); // 900 - (2*300)

    // Duplicate click with exact same idempotencyKey returns existing sale and does NOT deduct extra stock
    const saleDup = await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .set('x-idempotency-key', idemKey)
      .send({
        storeId: tenantAStoreId,
        discount: 100,
        paymentMode: 'UPI',
        items: [{ productId: jacketId, qty: 2, price: 500 }],
      })
      .expect(201);
    expect(saleDup.body.id).toBe(sale1.body.id);

    const afterSaleProd = await prisma.product.findUnique({ where: { id: jacketId } });
    expect(afterSaleProd?.availableQty).toBe(3); // 5 - 2 = 3 (not 1!)

    // Staff cannot override unit price downwards
    const staffSale = await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        storeId: tenantAStoreId,
        paymentMode: 'CASH',
        items: [{ productId: jacketId, qty: 1, price: 1 }],
      })
      .expect(201);
    expect(Number(staffSale.body.totalAmount)).toBe(500);

    // Partial return #1 (qty: 1 of 2) -> refunds ₹450 (half of net ₹900 after ₹100 order discount)
    const ret1 = await request(app.getHttpServer())
      .post(`/api/sales/${sale1.body.id}/return`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ saleItemId: sale1.body.items[0].id, qty: 1, restockFlag: true })
      .expect(201);
    expect(Number(ret1.body.refundAmount)).toBe(450);

    // Partial return #2 (qty: 1 of remaining 1) -> refunds remaining ₹450
    const ret2 = await request(app.getHttpServer())
      .post(`/api/sales/${sale1.body.id}/return`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ saleItemId: sale1.body.items[0].id, qty: 1, restockFlag: true })
      .expect(201);
    expect(Number(ret2.body.refundAmount)).toBe(450);

    // Over-return (#3) must be rejected!
    await request(app.getHttpServer())
      .post(`/api/sales/${sale1.body.id}/return`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ saleItemId: sale1.body.items[0].id, qty: 1 })
      .expect(400);

    // Verify store-level & product-level stock restocked accurately: started 5 - 2 - 1(staff) + 2(returns) = 4
    const afterReturnProd = await prisma.product.findUnique({ where: { id: jacketId } });
    const afterReturnStoreStock = await prisma.storeProductPrice.findUnique({
      where: { storeId_productId: { storeId: tenantAStoreId, productId: jacketId } },
    });
    expect(afterReturnProd?.availableQty).toBe(4);
    expect(afterReturnStoreStock?.availableQty).toBe(4);

    // 3) Cross-tenant FK rejection & phantom store transfer prevention
    const tenantACust = await request(app.getHttpServer())
      .post('/api/customers')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ name: 'Tenant A Exclusive Customer' })
      .expect(201);

    const bizB = await request(app.getHttpServer())
      .get('/api/businesses')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .expect(200);
    const tenantBStoreId = bizB.body[0].stores[0].id;

    // Tenant B trying to bill Tenant A's customer or adjust Tenant A's store must fail cleanly
    await request(app.getHttpServer())
      .post('/api/inventory/adjust')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .send({ storeId: tenantAStoreId, productId: jacketId, qtyDelta: 5 })
      .expect(404);

    await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .send({
        storeId: tenantBStoreId,
        customerId: tenantACust.body.id,
        paymentMode: 'CASH',
        items: [{ productId: jacketId, qty: 1 }],
      })
      .expect(404);

    // Second store under Tenant A cannot transfer stock it doesn't hold
    const bizA = await request(app.getHttpServer())
      .get('/api/businesses')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);
    const store2Res = await request(app.getHttpServer())
      .post(`/api/businesses/${bizA.body[0].id}/stores`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ name: 'Zero Stock Branch', city: 'Jaipur' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/inventory/transfer')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        fromStoreId: store2Res.body.id,
        toStoreId: tenantAStoreId,
        productId: jacketId,
        qty: 1,
      })
      .expect(400);

    // 4) Founder payment refund reverts Tenant B's subscription access
    const revRes = await request(app.getHttpServer())
      .get('/api/founder/revenue')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    const capturedB = revRes.body.payments.find(
      (p: any) => p.status === 'CAPTURED',
    );
    expect(capturedB).toBeDefined();

    await request(app.getHttpServer())
      .post(`/api/founder/payments/${capturedB.id}/refund`)
      .set('Authorization', `Bearer ${founderToken}`)
      .send({ reason: 'E2E refund verification' })
      .expect(201);

    await request(app.getHttpServer())
      .get('/api/products')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .expect(402);
  });

  it('11. Store Manager branch isolation, CSRF Origin rejection, CSV formula safety & resilient AI advisor fallback', async () => {
    const bizARes = await request(app.getHttpServer())
      .get('/api/businesses')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);
    const branch2 = await request(app.getHttpServer())
      .post(`/api/businesses/${bizARes.body[0].id}/stores`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ name: 'Store Manager Isolated Branch', city: 'Surat' })
      .expect(201);
    const branch2Id = branch2.body.id;

    // Create a product in Branch 2 so Store Manager has stock to sell in their assigned branch
    const branch2Prod = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: branch2Id,
        name: "=CMD|' /C calc'!A0",
        sku: `SEC-CSV-${Date.now()}`,
        purchasePrice: 120,
        sellingPrice: 200,
        availableQty: 5,
      })
      .expect(201);

    // Invite Store Manager assigned specifically to Branch 2
    await request(app.getHttpServer())
      .post('/api/team')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        fullName: 'Branch Two Manager',
        email: 'manager.a@shopgenai.test',
        password: 'Password123!',
        role: 'STORE_MANAGER',
        businessId: bizARes.body[0].id,
        storeId: branch2Id,
      })
      .expect(201);

    const mgrLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'manager.a@shopgenai.test', password: 'Password123!' })
      .expect(200);
    const mgrToken = mgrLogin.body.accessToken;

    // 1) Store Manager assigned to Branch 2 MUST get 403 trying to act on Store 1 (tenantAStoreId)
    await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        storeId: tenantAStoreId,
        paymentMode: 'CASH',
        items: [{ productId: tenantAProductId, qty: 1 }],
      })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/purchases')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        storeId: tenantAStoreId,
        items: [{ productId: tenantAProductId, qty: 2, unitCost: 100 }],
      })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/invoices')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        storeId: tenantAStoreId,
        invoiceNumber: 'MGR-CROSS-1',
        amount: 500,
        dueDate: '2026-12-30',
      })
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/reports/profit/daily?storeId=${tenantAStoreId}`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .expect(403);

    // Store Manager CAN transact and view invoices/sales scoped to their assigned Branch 2
    await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        storeId: branch2Id,
        paymentMode: 'UPI',
        items: [{ productId: branch2Prod.body.id, qty: 1 }],
      })
      .expect(201);

    const mgrSales = await request(app.getHttpServer())
      .get('/api/sales')
      .set('Authorization', `Bearer ${mgrToken}`)
      .expect(200);
    expect(mgrSales.body.every((s: any) => s.storeId === branch2Id)).toBe(true);

    // 2) CSRF Origin check rejects untrusted browser origins on POST, allows localhost:3000
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: 'owner.a@shopgenai.test', password: 'Password123!' })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:3000')
      .send({ email: 'owner.a@shopgenai.test', password: 'Password123!' })
      .expect(200);

    // 3) Product CSV Export neutralizes dangerous leading formula characters
    const csvRes = await request(app.getHttpServer())
      .get('/api/products/export')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);
    expect(csvRes.text).toContain("'=CMD|");
    expect(csvRes.text).not.toContain(`\n"=CMD|`);

    // 4) AI Advisor validates tenant storeId and gracefully falls back if AI_SERVICE_URL fails
    const otherStore = await prisma.store.findFirst({
      where: { organizationId: { not: tenantAOrgId }, deletedAt: null },
    });
    expect(otherStore).toBeDefined();
    await request(app.getHttpServer())
      .post('/api/ai/ask')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ question: 'Aaj ka profit?', storeId: otherStore!.id })
      .expect(404);

    const prevAiUrl = process.env.AI_SERVICE_URL;
    try {
      process.env.AI_SERVICE_URL = 'http://127.0.0.1:59999';
      const aiRes = await request(app.getHttpServer())
        .post('/api/ai/ask')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ question: 'Aaj ka profit kitna hai?', language: 'en' })
        .expect(201);
      expect(aiRes.body.answer).toContain('verified profit summary');
    } finally {
      if (prevAiUrl === undefined) delete process.env.AI_SERVICE_URL;
      else process.env.AI_SERVICE_URL = prevAiUrl;
    }
  });

  it('12. Full 10-step customer workflow, integrations status check, and logout/re-login persistence', async () => {
    // Health & DB readiness probe
    const healthRes = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(healthRes.body.status).toBe('ok');
    expect(healthRes.body.database).toBe('connected');

    // Step 1: Register & verify email
    const wfEmail = 'workflow.owner@shopgenai.test';
    const wfPass = 'WorkflowPass!2026';
    const reg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        fullName: 'Workflow Owner',
        email: wfEmail,
        password: wfPass,
        businessName: 'Workflow Retail Org',
      })
      .expect(201);
    expect(reg.body.verificationToken).toBeDefined();

    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: reg.body.verificationToken })
      .expect(200);

    // Step 2: Log in & create business + two stores
    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: wfEmail, password: wfPass })
      .expect(200);
    const wfToken = loginRes.body.accessToken;
    const wfRefresh = loginRes.body.refreshToken;
    expect(loginRes.body.user.activeOrganization.subscriptionStatus).toBe('TRIAL_ACTIVE');
    expect(loginRes.body.user.activeOrganization.trialDaysRemaining).toBeGreaterThanOrEqual(9);

    const bizRes = await request(app.getHttpServer())
      .post('/api/businesses')
      .set('Authorization', `Bearer ${wfToken}`)
      .send({ name: 'Workflow Retail Group', category: 'Grocery' })
      .expect(201);
    const bizId = bizRes.body.id;

    const storeEastRes = await request(app.getHttpServer())
      .post(`/api/businesses/${bizId}/stores`)
      .set('Authorization', `Bearer ${wfToken}`)
      .send({ name: 'Store East', city: 'Pune' })
      .expect(201);
    const storeEastId = storeEastRes.body.id;

    const storeWestRes = await request(app.getHttpServer())
      .post(`/api/businesses/${bizId}/stores`)
      .set('Authorization', `Bearer ${wfToken}`)
      .send({ name: 'Store West', city: 'Nagpur' })
      .expect(201);
    const storeWestId = storeWestRes.body.id;

    // Step 3: Add product, prices, and opening stock
    const prodRes = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${wfToken}`)
      .send({
        businessId: bizId,
        storeId: storeEastId,
        name: 'Assam Tea Pack',
        sku: `WF-TEA-${Date.now()}`,
        purchasePrice: 100,
        sellingPrice: 150,
        availableQty: 10,
      })
      .expect(201);
    const prodId = prodRes.body.id;

    // Step 4: Record purchase & confirm stock + WAC update ((10*100 + 10*120)/20 = 110)
    await request(app.getHttpServer())
      .post('/api/purchases')
      .set('Authorization', `Bearer ${wfToken}`)
      .send({
        storeId: storeEastId,
        items: [{ productId: prodId, qty: 10, unitCost: 120 }],
      })
      .expect(201);

    const prodAfterPurchase = await prisma.product.findUnique({ where: { id: prodId } });
    expect(prodAfterPurchase?.availableQty).toBe(20);
    expect(Number(prodAfterPurchase?.avgCost)).toBe(110);

    // Step 5 & 6: Customer, POS sale, invoice, partial & full payment + customer balance
    const custRes = await request(app.getHttpServer())
      .post('/api/customers')
      .set('Authorization', `Bearer ${wfToken}`)
      .send({
        businessId: bizId,
        storeId: storeEastId,
        name: 'Workflow Buyer',
        phone: '9876543210',
      })
      .expect(201);

    const saleRes = await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${wfToken}`)
      .send({
        storeId: storeEastId,
        customerId: custRes.body.id,
        paymentMode: 'UPI',
        items: [{ productId: prodId, qty: 2, price: 150 }],
      })
      .expect(201);
    expect(saleRes.body.revenue).toBe(300);
    expect(saleRes.body.grossProfit).toBe(80); // 300 - (2 * 110)

    const invRes = await request(app.getHttpServer())
      .post('/api/invoices')
      .set('Authorization', `Bearer ${wfToken}`)
      .send({
        storeId: storeEastId,
        customerId: custRes.body.id,
        invoiceNumber: `WF-INV-${Date.now()}`,
        amount: 1000,
        dueDate: '2026-12-30',
        confirmedByOwner: true,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/invoices/${invRes.body.id}/payment`)
      .set('Authorization', `Bearer ${wfToken}`)
      .send({ amount: 400, method: 'UPI' })
      .expect(201);

    const custMid = await prisma.customer.findUnique({ where: { id: custRes.body.id } });
    expect(Number(custMid?.outstandingBalance)).toBe(600);

    await request(app.getHttpServer())
      .post(`/api/invoices/${invRes.body.id}/payment`)
      .set('Authorization', `Bearer ${wfToken}`)
      .send({ amount: 600, method: 'CASH' })
      .expect(201);

    const custPaid = await prisma.customer.findUnique({ where: { id: custRes.body.id } });
    expect(Number(custPaid?.outstandingBalance)).toBe(0);

    // Step 7 & 8: Expense + dashboard & profit reports match database records
    await request(app.getHttpServer())
      .post('/api/expenses')
      .set('Authorization', `Bearer ${wfToken}`)
      .send({
        businessId: bizId,
        storeId: storeEastId,
        category: 'Utilities',
        amount: 30,
        notes: 'Electricity bill',
      })
      .expect(201);

    const dailyEast = await request(app.getHttpServer())
      .get(`/api/reports/profit/daily?storeId=${storeEastId}`)
      .set('Authorization', `Bearer ${wfToken}`)
      .expect(200);
    expect(dailyEast.body.revenue).toBe(300);
    expect(dailyEast.body.cogs).toBe(220);
    expect(dailyEast.body.grossProfit).toBe(80);
    expect(dailyEast.body.expenses).toBe(30);
    expect(dailyEast.body.netProfit).toBe(50);

    const dashEast = await request(app.getHttpServer())
      .get(`/api/reports/dashboard?storeId=${storeEastId}`)
      .set('Authorization', `Bearer ${wfToken}`)
      .expect(200);
    expect(dashEast.body.kpis.totalRevenue).toBe(300);
    expect(dashEast.body.kpis.netProfit).toBe(50);

    // Integration configuration visibility check
    const intRes = await request(app.getHttpServer())
      .get('/api/health/integrations')
      .set('Authorization', `Bearer ${wfToken}`)
      .expect(200);
    expect(intRes.body.email).toBeDefined();
    expect(intRes.body.whatsapp).toBeDefined();
    expect(intRes.body.razorpay).toBeDefined();
    expect(intRes.body.storage).toBeDefined();
    expect(intRes.body.ai).toBeDefined();

    // Step 9: Store switching & Store Manager permissions
    const dailyWest = await request(app.getHttpServer())
      .get(`/api/reports/profit/daily?storeId=${storeWestId}`)
      .set('Authorization', `Bearer ${wfToken}`)
      .expect(200);
    expect(dailyWest.body.revenue).toBe(0);

    await request(app.getHttpServer())
      .post('/api/team')
      .set('Authorization', `Bearer ${wfToken}`)
      .send({
        fullName: 'West Store Manager',
        email: 'workflow.manager@shopgenai.test',
        password: 'Password123!',
        role: 'STORE_MANAGER',
        businessId: bizId,
        storeId: storeWestId,
      })
      .expect(201);

    const mgrLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'workflow.manager@shopgenai.test', password: 'Password123!' })
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/reports/dashboard?storeId=${storeEastId}`)
      .set('Authorization', `Bearer ${mgrLogin.body.accessToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/reports/dashboard?storeId=${storeWestId}`)
      .set('Authorization', `Bearer ${mgrLogin.body.accessToken}`)
      .expect(200);

    // Step 10: Logout (revokes refresh token) -> log back in -> verify saved data persists
    await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Cookie', [`shopgen_refresh_token=${wfRefresh}`])
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', [`shopgen_refresh_token=${wfRefresh}`])
      .expect(401);

    const reLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: wfEmail, password: wfPass })
      .expect(200);
    const reToken = reLogin.body.accessToken;

    const persistedProducts = await request(app.getHttpServer())
      .get(`/api/products?businessId=${bizId}`)
      .set('Authorization', `Bearer ${reToken}`)
      .expect(200);
    const foundTea = persistedProducts.body.data.find((p: any) => p.id === prodId);
    expect(foundTea).toBeDefined();
    expect(foundTea.availableQty).toBe(18);

    const persistedCompare = await request(app.getHttpServer())
      .get(`/api/stores/compare?businessId=${bizId}`)
      .set('Authorization', `Bearer ${reToken}`)
      .expect(200);
    const eastRow = persistedCompare.body.find((s: any) => s.storeId === storeEastId);
    expect(eastRow.revenue).toBe(300);
    expect(eastRow.netProfit).toBe(50);
  });

  it('13. Centralized Founder Command Center: AI Super Manager, Automation Kill Switch, Approvals, Health/Notifications & Webhook Identity/Idempotency', async () => {
    // 1) Normal shopkeeper is strictly forbidden (403) from all new Founder Command Center endpoints
    await request(app.getHttpServer())
      .post('/api/founder/ai-manager/ask')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ question: 'Show monthly revenue' })
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/founder/automations')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/founder/approvals')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/founder/health')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/founder/notifications')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(403);

    // 2) Enhanced Founder Analytics + Customer Profile Detail
    const anRes = await request(app.getHttpServer())
      .get('/api/founder/analytics')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    expect(anRes.body.cards.totalRegisteredUsers).toBeGreaterThanOrEqual(4);
    expect(anRes.body.cards.todayRevenueInr).toBeDefined();
    expect(anRes.body.cards.todayRegistrations).toBeGreaterThanOrEqual(1);

    const usersRes = await request(app.getHttpServer())
      .get('/api/founder/users?search=owner.b@shopgenai.test')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    const ownerB = usersRes.body.data[0];
    expect(ownerB).toBeDefined();
    const ownerBOrgId = ownerB.memberships[0].organizationId;

    const detailRes = await request(app.getHttpServer())
      .get(`/api/founder/users/${ownerB.id}`)
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    expect(detailRes.body.user.email).toBe('owner.b@shopgenai.test');

    // 3) Webhook customer identity mismatch & duplicate webhook idempotency
    const pendingOrd = await request(app.getHttpServer())
      .post('/api/billing/dynamic-upi/order')
      .set('Authorization', `Bearer ${tenantBToken}`)
      .send({ consentGiven: true })
      .expect(201);

    const mismatchPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_mismatch_${Date.now()}`,
            order_id: pendingOrd.body.razorpayOrderId,
            amount: 29900,
            currency: 'INR',
            status: 'captured',
            notes: { organizationId: tenantAOrgId }, // Mismatched customer organization!
          },
        },
      },
    });
    const mismatchSig = crypto
      .createHmac('sha256', rzpWebhookSecret)
      .update(mismatchPayload)
      .digest('hex');

    await request(app.getHttpServer())
      .post('/api/webhooks/razorpay')
      .set('x-razorpay-signature', mismatchSig)
      .set('x-razorpay-event-id', `evt_e2e_mismatch_${Date.now()}`)
      .set('Content-Type', 'application/json')
      .send(mismatchPayload)
      .expect(400);

    const validEvtId = `evt_e2e_valid_${Date.now()}`;
    const validPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_e2e_idem_${Date.now()}`,
            order_id: pendingOrd.body.razorpayOrderId,
            amount: 29900,
            currency: 'INR',
            status: 'captured',
            notes: { organizationId: ownerBOrgId },
          },
        },
      },
    });
    const validSig = crypto
      .createHmac('sha256', rzpWebhookSecret)
      .update(validPayload)
      .digest('hex');

    const hook1 = await request(app.getHttpServer())
      .post('/api/webhooks/razorpay')
      .set('x-razorpay-signature', validSig)
      .set('x-razorpay-event-id', validEvtId)
      .set('Content-Type', 'application/json')
      .send(validPayload)
      .expect(200);
    expect(hook1.body.duplicate).toBe(false);

    // Replay same webhook event idempotently -> must return duplicate: true without error
    const hook2 = await request(app.getHttpServer())
      .post('/api/webhooks/razorpay')
      .set('x-razorpay-signature', validSig)
      .set('x-razorpay-event-id', validEvtId)
      .set('Content-Type', 'application/json')
      .send(validPayload)
      .expect(200);
    expect(hook2.body.duplicate).toBe(true);

    // 4) AI Super Manager Chat grounded in real DB data
    const ai1 = await request(app.getHttpServer())
      .post('/api/founder/ai-manager/ask')
      .set('Authorization', `Bearer ${founderToken}`)
      .send({ question: "Show today's registrations." })
      .expect(201);
    expect(ai1.body.intent).toBe('TODAY_REGISTRATIONS');
    expect(ai1.body.answer).toContain('customer registration');

    const ai2 = await request(app.getHttpServer())
      .post('/api/founder/ai-manager/ask')
      .set('Authorization', `Bearer ${founderToken}`)
      .send({ question: 'Check platform health.' })
      .expect(201);
    expect(ai2.body.intent).toBe('PLATFORM_HEALTH');
    expect(ai2.body.answer).toContain('Database HEALTHY');

    // 5) AI Automation Center & Global Kill Switch
    const autoList = await request(app.getHttpServer())
      .get('/api/founder/automations')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    expect(autoList.body.rules.length).toBe(10);
    expect(autoList.body.globalKillSwitch).toBe(false);

    // Activate Global Kill Switch -> runs must be skipped cleanly
    await request(app.getHttpServer())
      .post('/api/founder/automations/kill-switch')
      .set('Authorization', `Bearer ${founderToken}`)
      .send({ enabled: true, reason: 'E2E kill switch test' })
      .expect(201);

    const skippedRun = await request(app.getHttpServer())
      .post('/api/founder/automations/SYSTEM_HEALTH_CHECK/run')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(201);
    expect(skippedRun.body.executed).toBe(false);
    expect(skippedRun.body.status).toBe('SKIPPED_KILL_SWITCH');

    // Resume automations -> run executes cleanly
    await request(app.getHttpServer())
      .post('/api/founder/automations/kill-switch')
      .set('Authorization', `Bearer ${founderToken}`)
      .send({ enabled: false, reason: 'E2E resume' })
      .expect(201);

    const okRun = await request(app.getHttpServer())
      .post('/api/founder/automations/SYSTEM_HEALTH_CHECK/run')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(201);
    expect(okRun.body.executed).toBe(true);
    expect(okRun.body.status).toBe('SUCCESS');

    // 6) Founder Approval Center & Audit Trail
    const createdApproval = await request(app.getHttpServer())
      .post('/api/founder/approvals')
      .set('Authorization', `Bearer ${founderToken}`)
      .send({
        actionType: 'SUBSCRIPTION_OVERRIDE',
        title: 'E2E Grant Organization Access',
        reason: 'E2E verified pilot override',
        targetType: 'Organization',
        targetOrganizationId: ownerBOrgId,
        payloadJson: { grant: true },
      })
      .expect(201);
    expect(createdApproval.body.status).toBe('PENDING');

    const decided = await request(app.getHttpServer())
      .post(`/api/founder/approvals/${createdApproval.body.id}/decide`)
      .set('Authorization', `Bearer ${founderToken}`)
      .send({ decision: 'APPROVED', reviewNote: 'E2E explicit founder approval' })
      .expect(201);
    expect(decided.body.approval.status).toBe('APPROVED');
    expect(decided.body.executionResult.status).toBe('ACTIVE');

    // 7) Platform Health & Notification Center
    const hlth = await request(app.getHttpServer())
      .get('/api/founder/health')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    expect(hlth.body.services.database.status).toBe('HEALTHY');
    expect(hlth.body.webhooks.totalRejected).toBeGreaterThanOrEqual(1);

    const notifs = await request(app.getHttpServer())
      .get('/api/founder/notifications')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    expect(notifs.body.items.length).toBeGreaterThanOrEqual(1);

    await request(app.getHttpServer())
      .patch('/api/founder/notifications/read-all')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
  });

  it('14. Integration readiness diagnostics, filtered paginated audit logs, and file delete isolation', async () => {
    const settingsRes = await request(app.getHttpServer())
      .get('/api/founder/settings')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    expect(settingsRes.body.integrationReport).toBeDefined();
    expect(settingsRes.body.integrationReport.integrations).toHaveLength(6);
    for (const item of settingsRes.body.integrationReport.integrations) {
      expect([
        'Connected',
        'Test Mode',
        'Not Configured',
        'Partially Configured',
        'Connection Failed',
        'Disabled',
      ]).toContain(item.status);
    }

    const testIntRes = await request(app.getHttpServer())
      .post('/api/founder/integrations/llmAiApi/test')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(201);
    expect(testIntRes.body.item?.key).toBe('llmAiApi');

    // Verify customer cannot access founder integration diagnostics or test endpoint
    await request(app.getHttpServer())
      .get('/api/founder/settings')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(403);

    const auditRes = await request(app.getHttpServer())
      .get('/api/founder/audit-logs?action=FOUNDER_INTEGRATION_TESTED&page=1&limit=5')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    expect(auditRes.body.page).toBe(1);
    expect(auditRes.body.limit).toBe(5);
    expect(auditRes.body.filters?.actions?.length).toBeGreaterThanOrEqual(1);
    expect(auditRes.body.data.length).toBeGreaterThanOrEqual(1);
    for (const row of auditRes.body.data) {
      expect(row.action).toBe('FOUNDER_INTEGRATION_TESTED');
    }

    // Verify AuditLog immutability: no DELETE/PATCH routes exist on /api/founder/audit-logs
    await request(app.getHttpServer())
      .delete('/api/founder/audit-logs')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(404);
  });

  it('15. Password recovery flow revokes prior sessions and blocks reused reset tokens', async () => {
    const forgotRes = await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email: 'owner.a@shopgenai.test' })
      .expect(200);
    expect(forgotRes.body.resetToken).toBeDefined();

    // Unknown email still returns generic 200 without leaking account existence
    const unknownRes = await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email: 'does-not-exist@shopgenai.test' })
      .expect(200);
    expect(unknownRes.body.resetToken).toBeUndefined();

    // Perform password reset
    const newPass = 'OwnerANewStrongPass!2026';
    await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({ token: forgotRes.body.resetToken, newPassword: newPass })
      .expect(200);

    // Token cannot be reused
    await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({ token: forgotRes.body.resetToken, newPassword: 'AnotherPass!2026' })
      .expect(400);

    // Old password rejected, new password succeeds, and logout revokes refresh token
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'owner.a@shopgenai.test', password: 'OwnerAPassword!123' })
      .expect(401);

    const newLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'owner.a@shopgenai.test', password: newPass })
      .expect(200);
    expect(newLogin.body.accessToken).toBeDefined();
    expect(newLogin.body.refreshToken).toBeDefined();

    // Duplicate SKU must return clear 409 Conflict instead of 500 Internal Server Error
    const dupSku = `DUP-SKU-${Date.now()}`;
    await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${newLogin.body.accessToken}`)
      .send({
        name: 'First SKU Product',
        sku: dupSku,
        purchasePrice: 50,
        sellingPrice: 80,
        availableQty: 5,
      })
      .expect(201);

    const dupRes = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${newLogin.body.accessToken}`)
      .send({
        name: 'Second Duplicate SKU Product',
        sku: dupSku.toLowerCase(),
        purchasePrice: 50,
        sellingPrice: 80,
      })
      .expect(409);
    expect(dupRes.body.message).toContain('already exists');

    await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${newLogin.body.accessToken}`)
      .send({ refreshToken: newLogin.body.refreshToken })
      .expect(200);

    // Revoked refresh token cannot mint new session tokens
    await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .send({ refreshToken: newLogin.body.refreshToken })
      .expect(401);
  });

  it('16. Blocks BUSINESS_ADMIN privilege escalation, store-business mismatch, and cross-business store comparison', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'owner.a@shopgenai.test', password: 'OwnerANewStrongPass!2026' })
      .expect(200);
    const ownerToken = ownerLogin.body.accessToken;

    const bizList = await request(app.getHttpServer())
      .get('/api/businesses')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const bizAId = bizList.body[0].id;

    // Create a second business + store inside Org A
    const biz2Res = await request(app.getHttpServer())
      .post('/api/businesses')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Tenant A Second Biz' })
      .expect(201);
    const bizBId = biz2Res.body.id;
    const bizBStoreId = biz2Res.body.stores[0].id;

    // Store-to-business mismatch must fail cleanly (400) without creating an orphan user
    await request(app.getHttpServer())
      .post('/api/team')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fullName: 'Orphan Check',
        email: 'orphan.check@shopgenai.test',
        password: 'Password123!',
        role: 'STORE_MANAGER',
        businessId: bizAId,
        storeId: bizBStoreId,
      })
      .expect(400);
    const orphanUser = await prisma.user.findUnique({
      where: { email: 'orphan.check@shopgenai.test' },
    });
    expect(orphanUser).toBeNull();

    // Add BUSINESS_ADMIN scoped strictly to bizAId
    await request(app.getHttpServer())
      .post('/api/team')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fullName: 'Scoped Admin A',
        email: 'admin.a@shopgenai.test',
        password: 'Password123!',
        role: 'BUSINESS_ADMIN',
        businessId: bizAId,
      })
      .expect(201);

    const adminLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin.a@shopgenai.test', password: 'Password123!' })
      .expect(200);
    const adminToken = adminLogin.body.accessToken;

    // BUSINESS_ADMIN cannot escalate anyone to BUSINESS_OWNER (403)
    await request(app.getHttpServer())
      .post('/api/team')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Escalated Owner',
        email: 'orphan.check@shopgenai.test',
        password: 'Password123!',
        role: 'BUSINESS_OWNER',
      })
      .expect(403);

    // BUSINESS_ADMIN scoped to bizAId cannot compare bizBId stores (403)
    await request(app.getHttpServer())
      .get(`/api/stores/compare?businessId=${bizBId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);
  });

  it('17. Database reliability: decimal precision, transaction rollback safety, concurrency locks & store isolation', async () => {
    const dbEmail = 'dbrel.owner@shopgenai.test';
    const dbPass = 'DbRelStrongPass!2026';

    const regRes = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        fullName: 'DB Reliability Owner',
        email: dbEmail,
        password: dbPass,
        businessName: 'DB Reliability Store Group',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/auth/verify-email')
      .send({ token: regRes.body.verificationToken })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: dbEmail, password: dbPass })
      .expect(200);
    const token = loginRes.body.accessToken;

    const bizRes = await request(app.getHttpServer())
      .get('/api/businesses')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const bizId = bizRes.body[0].id;
    const storeAId = bizRes.body[0].stores[0].id;

    // Create a second branch (Store B) under the same business for cross-store verification
    const storeBRes = await request(app.getHttpServer())
      .post(`/api/businesses/${bizId}/stores`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Branch Store B', city: 'Bokaro' })
      .expect(201);
    const storeBId = storeBRes.body.id;

    // 1) Create decimal-priced product (10 units initially @ Rs 19.99)
    const prodRes = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${token}`)
      .send({
        storeId: storeAId,
        name: 'Decimal Tea Pack',
        sku: `DBREL-TEA-${Date.now()}`,
        purchasePrice: 19.99,
        sellingPrice: 33.33,
        taxRate: 5,
        availableQty: 10,
      })
      .expect(201);
    const prodId = prodRes.body.id;

    // 2) Transaction rollback safety: failed multi-item purchase leaves ZERO partial purchase or stock change
    await request(app.getHttpServer())
      .post('/api/purchases')
      .set('Authorization', `Bearer ${token}`)
      .send({
        storeId: storeAId,
        invoiceNumber: 'FAIL-ROLLBACK-01',
        items: [
          { productId: prodId, qty: 5, unitCost: 21.0 },
          { productId: '00000000-0000-0000-0000-000000000000', qty: 2, unitCost: 10.0 },
        ],
      })
      .expect(404);

    const afterFailedPurchase = await prisma.product.findUniqueOrThrow({ where: { id: prodId } });
    expect(afterFailedPurchase.availableQty).toBe(10);
    const partialPurchase = await prisma.purchase.findFirst({
      where: { invoiceNumber: 'FAIL-ROLLBACK-01', storeId: storeAId },
    });
    expect(partialPurchase).toBeNull();

    // 3) Record valid purchase: 10 more units @ Rs 21.99 -> WAC = (10*1999 + 10*2199)/20 = 2099p = Rs 20.99
    await request(app.getHttpServer())
      .post('/api/purchases')
      .set('Authorization', `Bearer ${token}`)
      .send({
        storeId: storeAId,
        invoiceNumber: 'VALID-PUR-01',
        items: [{ productId: prodId, qty: 10, unitCost: 21.99 }],
      })
      .expect(201);

    const afterPur = await prisma.product.findUniqueOrThrow({ where: { id: prodId } });
    expect(afterPur.availableQty).toBe(20);
    expect(Number(afterPur.avgCost)).toBe(20.99);

    // 4) Concurrent duplicate POS sales sharing the exact same idempotencyKey:
    // Must create exactly ONE Sale row and deduct stock ONCE (20 -> 17)
    const saleIdemKey = `idem-rel-${Date.now()}`;
    const [s1, s2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/sales')
        .set('Authorization', `Bearer ${token}`)
        .send({
          storeId: storeAId,
          paymentMode: 'UPI',
          idempotencyKey: saleIdemKey,
          items: [{ productId: prodId, qty: 3 }],
        }),
      request(app.getHttpServer())
        .post('/api/sales')
        .set('Authorization', `Bearer ${token}`)
        .send({
          storeId: storeAId,
          paymentMode: 'UPI',
          idempotencyKey: saleIdemKey,
          items: [{ productId: prodId, qty: 3 }],
        }),
    ]);
    expect(s1.status).toBe(201);
    expect(s2.status).toBe(201);
    expect(s1.body.id).toBe(s2.body.id);

    const salesWithKey = await prisma.sale.findMany({
      where: { storeId: storeAId, idempotencyKey: saleIdemKey },
      include: { items: true },
    });
    expect(salesWithKey).toHaveLength(1);
    const saleId = salesWithKey[0].id;
    const saleItemId = salesWithKey[0].items[0].id;
    // Subtotal: 3 * 33.33 = 99.99; 5% GST = round(9999 * 0.05) = 500p = 5.00; Total = 104.99; COGS = 3 * 20.99 = 62.97
    expect(Number(salesWithKey[0].totalAmount)).toBe(104.99);
    expect(Number(salesWithKey[0].totalCogs)).toBe(62.97);
    expect(Number(salesWithKey[0].grossProfit)).toBe(42.02);

    const afterSaleProd = await prisma.product.findUniqueOrThrow({ where: { id: prodId } });
    expect(afterSaleProd.availableQty).toBe(17);

    // 5) Record decimal Expense (Rs 12.34) & confirm Profit Overview matches stored transactions
    await request(app.getHttpServer())
      .post('/api/expenses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        storeId: storeAId,
        category: 'Packing',
        amount: 12.34,
        paymentMode: 'CASH',
      })
      .expect(201);

    const profitRes = await request(app.getHttpServer())
      .get(`/api/reports/profit/daily?storeId=${storeAId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(profitRes.body.revenue).toBe(104.99);
    expect(profitRes.body.cogs).toBe(62.97);
    expect(profitRes.body.grossProfit).toBe(42.02);
    expect(profitRes.body.expenses).toBe(12.34);
    expect(profitRes.body.netProfit).toBe(29.68);

    // Store B inside the same org must show ZERO revenue (store isolation)
    const storeBProfit = await request(app.getHttpServer())
      .get(`/api/reports/profit/daily?storeId=${storeBId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(storeBProfit.body.revenue).toBe(0);
    expect(storeBProfit.body.expenses).toBe(0);

    // 6) Concurrent return race protection: two parallel returns for qty 3 -> only 1 succeeds, stock becomes 20 (never 23)
    const [ret1, ret2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/sales/${saleId}/return`)
        .set('Authorization', `Bearer ${token}`)
        .send({ saleItemId, qty: 3, restockFlag: true, reason: 'Concurrency return check' }),
      request(app.getHttpServer())
        .post(`/api/sales/${saleId}/return`)
        .set('Authorization', `Bearer ${token}`)
        .send({ saleItemId, qty: 3, restockFlag: true, reason: 'Concurrency return check' }),
    ]);
    const retStatuses = [ret1.status, ret2.status].sort();
    expect(retStatuses).toEqual([201, 400]);

    const returnsRows = await prisma.return.findMany({ where: { saleItemId } });
    expect(returnsRows).toHaveLength(1);
    const afterReturnProd = await prisma.product.findUniqueOrThrow({ where: { id: prodId } });
    expect(afterReturnProd.availableQty).toBe(20);

    // 7) Concurrent negative stock adjustment race protection: two -15 adjustments on 20 units -> 1 succeeds (20 -> 5), 1 fails (400)
    const [adj1, adj2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/inventory/adjust')
        .set('Authorization', `Bearer ${token}`)
        .send({ storeId: storeAId, productId: prodId, qtyDelta: -15, notes: 'Concurrent damage 1' }),
      request(app.getHttpServer())
        .post('/api/inventory/adjust')
        .set('Authorization', `Bearer ${token}`)
        .send({ storeId: storeAId, productId: prodId, qtyDelta: -15, notes: 'Concurrent damage 2' }),
    ]);
    expect([adj1.status, adj2.status].sort()).toEqual([201, 400]);
    const afterAdjProd = await prisma.product.findUniqueOrThrow({ where: { id: prodId } });
    expect(afterAdjProd.availableQty).toBe(5);

    // 7b) Invalid invoice creation with inline customerName must NOT leave an orphan Customer row
    await request(app.getHttpServer())
      .post('/api/invoices')
      .set('Authorization', `Bearer ${token}`)
      .send({
        storeId: storeAId,
        customerName: 'Orphan Inv Rollback Check',
        invoiceNumber: 'INV-FAIL-AMT',
        amount: 0,
        dueDate: '2026-12-30',
      })
      .expect(400);
    const orphanInvCust = await prisma.customer.findFirst({
      where: { organizationId: bizRes.body[0].organizationId, name: 'Orphan Inv Rollback Check' },
    });
    expect(orphanInvCust).toBeNull();

    // 8) Concurrent invoice payment lock protection: two parallel Rs 1000 payments on a Rs 1000 invoice -> 1 succeeds, 1 rejects (400)
    const invRes = await request(app.getHttpServer())
      .post('/api/invoices')
      .set('Authorization', `Bearer ${token}`)
      .send({
        storeId: storeAId,
        customerName: 'Concurrency Debtor',
        customerPhone: '+919999000111',
        invoiceNumber: `INV-CONC-${Date.now()}`,
        amount: 1000,
        dueDate: '2026-12-30',
      })
      .expect(201);
    const invId = invRes.body.id;
    const invCustId = invRes.body.customerId;

    const [pay1, pay2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/invoices/${invId}/payment`)
        .set('Authorization', `Bearer ${token}`)
        .send({ amount: 1000, method: 'UPI' }),
      request(app.getHttpServer())
        .post(`/api/invoices/${invId}/payment`)
        .set('Authorization', `Bearer ${token}`)
        .send({ amount: 1000, method: 'UPI' }),
    ]);
    expect([pay1.status, pay2.status].sort()).toEqual([201, 400]);

    const invPayments = await prisma.payment.findMany({ where: { invoiceId: invId } });
    expect(invPayments).toHaveLength(1);
    expect(Number(invPayments[0].amount)).toBe(1000);
    const updatedCust = await prisma.customer.findUniqueOrThrow({ where: { id: invCustId } });
    expect(Number(updatedCust.outstandingBalance)).toBe(0);
  });

  it('18. Universal search groups products, customers, invoices & enforces tenant/STAFF boundaries', async () => {
    const prod = await prisma.product.findUniqueOrThrow({ where: { id: tenantAProductId } });
    // Owner of Org A can search Org A product by exact SKU
    const ownerRes = await request(app.getHttpServer())
      .get(`/api/search?q=${encodeURIComponent(prod.sku)}`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);
    expect(Array.isArray(ownerRes.body.groups.products)).toBe(true);
    expect(ownerRes.body.groups.products.length).toBeGreaterThanOrEqual(1);
    expect(ownerRes.body.groups.products[0].moduleLabel).toBe('Products & Stock');

    // Tenant B MUST NOT see Tenant A results
    const tenantBSearch = await request(app.getHttpServer())
      .get(`/api/search?q=${encodeURIComponent(prod.sku)}`)
      .set('Authorization', `Bearer ${tenantBToken}`)
      .expect(200);
    expect(tenantBSearch.body.groups.products).toHaveLength(0);

    // STAFF receives product search hits but suppliers/purchases/expenses/invoices stay empty
    const staffSearch = await request(app.getHttpServer())
      .get('/api/search?q=a')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);
    expect(staffSearch.body.groups.suppliers).toHaveLength(0);
    expect(staffSearch.body.groups.purchases).toHaveLength(0);
    expect(staffSearch.body.groups.expenses).toHaveLength(0);
    expect(staffSearch.body.groups.invoices).toHaveLength(0);
  });

  it('19. Founder control plane search, business inspector, and settings persistence enforce FounderGuard', async () => {
    // Customer MUST remain 403 on new Founder endpoints
    await request(app.getHttpServer())
      .get('/api/founder/search?q=owner')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .patch('/api/founder/settings')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ notifyFailedPayments: false })
      .expect(403);

    // Founder global search finds users, businesses, and stores cleanly
    const founderSearch = await request(app.getHttpServer())
      .get('/api/founder/search?q=owner.a')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    expect(founderSearch.body.groups.users.length).toBeGreaterThanOrEqual(1);

    // Business detail endpoint returns owner, stores, and activity
    const bizList = await request(app.getHttpServer())
      .get('/api/founder/businesses')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    const bizId = bizList.body.businesses[0].id;
    const detail = await request(app.getHttpServer())
      .get(`/api/founder/businesses/${bizId}`)
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    expect(detail.body.business.id).toBe(bizId);

    // Founder settings preferences save and persist
    const saved = await request(app.getHttpServer())
      .patch('/api/founder/settings')
      .set('Authorization', `Bearer ${founderToken}`)
      .send({ notifyTrialExpiring: false, defaultTimezone: 'Asia/Kolkata' })
      .expect(200);
    expect(saved.body.preferences.notifyTrialExpiring).toBe(false);

    const fetched = await request(app.getHttpServer())
      .get('/api/founder/settings')
      .set('Authorization', `Bearer ${founderToken}`)
      .expect(200);
    expect(fetched.body.preferences.notifyTrialExpiring).toBe(false);

    // Reset preference default
    await request(app.getHttpServer())
      .patch('/api/founder/settings')
      .set('Authorization', `Bearer ${founderToken}`)
      .send({ notifyTrialExpiring: true, defaultTimezone: 'Asia/Kolkata' })
      .expect(200);
  });

  it('20) POS multi-product billing, optional walk-in vs +91 customer mobile, single persisted PDF & WhatsApp sharing', async () => {
    // Seed 2 distinct products with different GST rates in Tenant A
    const prod1 = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: tenantAStoreId,
        sku: `WA-SKU-1-${Date.now()}`,
        name: 'Basmati Rice 5kg',
        sellingPrice: 500,
        purchasePrice: 380,
        taxRate: 5,
        availableQty: 25,
      })
      .expect(201);

    const prod2 = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: tenantAStoreId,
        sku: `WA-SKU-2-${Date.now()}`,
        name: 'Cooking Oil 1L',
        sellingPrice: 200,
        purchasePrice: 150,
        taxRate: 18,
        availableQty: 25,
      })
      .expect(201);

    // Reject invalid customer mobile numbers
    await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: tenantAStoreId,
        customerName: 'Bad Mobile',
        customerPhone: '12345',
        paymentMode: 'UPI',
        items: [{ productId: prod1.body.id, qty: 1 }],
      })
      .expect(400);

    // Multi-product sale with valid +91 mobile number and discount
    const multiIdem = `wa-multi-${Date.now()}`;
    const multiSale = await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: tenantAStoreId,
        customerName: 'Vikram Singh',
        customerPhone: '+91 9876543210',
        discount: 20,
        paymentMode: 'UPI',
        idempotencyKey: multiIdem,
        items: [
          { productId: prod1.body.id, qty: 2 }, // 1000 + 50 GST = 1050
          { productId: prod2.body.id, qty: 3 }, // 600 + 108 GST = 708
        ],
      })
      .expect(201);

    expect(multiSale.body.items).toHaveLength(2);
    expect(Number(multiSale.body.subtotal)).toBe(1600);
    expect(Number(multiSale.body.taxAmount)).toBe(158);
    expect(Number(multiSale.body.discountAmount)).toBe(20);
    expect(Number(multiSale.body.totalAmount)).toBe(1738);
    expect(multiSale.body.customerName).toBe('Vikram Singh');
    expect(multiSale.body.customerPhone).toBe('+91 9876543210');
    expect(multiSale.body.invoicePdfKey).toMatch(/^invoices\/.*\.pdf$/);

    // Idempotent retry returns same sale & single PDF without duplication
    const retrySale = await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: tenantAStoreId,
        customerName: 'Vikram Singh',
        customerPhone: '+91 9876543210',
        discount: 20,
        paymentMode: 'UPI',
        idempotencyKey: multiIdem,
        items: [
          { productId: prod1.body.id, qty: 2 },
          { productId: prod2.body.id, qty: 3 },
        ],
      })
      .expect(201);
    expect(retrySale.body.id).toBe(multiSale.body.id);
    expect(retrySale.body.invoicePdfKey).toBe(multiSale.body.invoicePdfKey);

    // Verify stock deducted cleanly once (25 - 2 = 23, 25 - 3 = 22)
    const p1After = await prisma.product.findUnique({ where: { id: prod1.body.id } });
    const p2After = await prisma.product.findUnique({ where: { id: prod2.body.id } });
    expect(p1After?.availableQty).toBe(23);
    expect(p2After?.availableQty).toBe(22);

    // Verify PDF download endpoint serves real valid PDF bytes
    const pdfRes = await request(app.getHttpServer())
      .get(`/api/sales/${multiSale.body.id}/receipt.pdf`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRes.body).toString('ascii', 0, 5)).toBe('%PDF-');

    // Verify repeated PDF download reuses same invoicePdfKey (no duplicate UploadedFile rows)
    const pdfFilesBefore = await prisma.uploadedFile.count({
      where: { organizationId: tenantAOrgId, storageKey: multiSale.body.invoicePdfKey },
    });
    expect(pdfFilesBefore).toBe(1);

    // Verify WhatsApp invoice sharing in unconfigured local env returns honest CONFIGURATION_PENDING fallback
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;

    const shareRes = await request(app.getHttpServer())
      .post(`/api/sales/${multiSale.body.id}/share-whatsapp`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({})
      .expect(201);
    expect(shareRes.body.sent).toBe(false);
    expect(shareRes.body.configurationPending).toBe(true);
    expect(shareRes.body.formattedPhone).toBe('+91 9876543210');
    expect(shareRes.body.whatsappDirectLink).toContain('https://wa.me/919876543210?text=');
    expect(shareRes.body.invoicePdfKey).toBe(multiSale.body.invoicePdfKey);

    // Walk-in sale succeeds cleanly with NO customer details, then supports sharing later with entered phone
    const walkinSale = await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: tenantAStoreId,
        paymentMode: 'CASH',
        items: [{ productId: prod2.body.id, qty: 1 }],
      })
      .expect(201);
    expect(walkinSale.body.customerId).toBeNull();
    expect(walkinSale.body.customerPhone).toBeNull();

    // Sharing walk-in invoice requires valid phone, then saves customer phone on that sale cleanly
    await request(app.getHttpServer())
      .post(`/api/sales/${walkinSale.body.id}/share-whatsapp`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({})
      .expect(400);

    const walkinShare = await request(app.getHttpServer())
      .post(`/api/sales/${walkinSale.body.id}/share-whatsapp`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ customerName: 'Walk-in Buyer', phone: '9811122233' })
      .expect(201);
    expect(walkinShare.body.formattedPhone).toBe('+91 9811122233');

    // Tenant isolation: Tenant B cannot view or share Tenant A's invoice
    await request(app.getHttpServer())
      .get(`/api/sales/${multiSale.body.id}/receipt.pdf`)
      .set('Authorization', `Bearer ${tenantBToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/sales/${multiSale.body.id}/share-whatsapp`)
      .set('Authorization', `Bearer ${tenantBToken}`)
      .send({ phone: '9876543210' })
      .expect(404);
  });

  it('21) CSV import of 5 products with human-readable headers, UTF-8 BOM, quoted commas, store stock sync & duplicate SKU protection', async () => {
    const csv5 =
      '\uFEFFProduct Name,SKU,Barcode,Category,Purchase Cost,Selling Price,Tax %,Initial Stock,Min Stock Alert\r\n' +
      '"Basmati Rice, Premium 5kg",IMP-501,8901001,Grocery,380,490,5,25,5\r\n' +
      'Mustard Oil 1L,IMP-502,,Grocery,140,185,5,40,8\r\n' +
      'Organic Toor Dal 1kg,IMP-503,8901003,Pulses,120,165,0,35,6\r\n' +
      '"Assam Leaf Tea, 500g",IMP-504,,Beverages,180,250,12,18,4\r\n' +
      'Rock Salt 1kg,IMP-505,8901005,,22,35,0,50,10\r\n';

    const bizList = await request(app.getHttpServer())
      .get('/api/businesses')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);
    const tenantABizId = bizList.body[0].id;

    const importRes = await request(app.getHttpServer())
      .post('/api/products/import')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .field('businessId', tenantABizId)
      .field('storeId', tenantAStoreId)
      .attach('file', Buffer.from(csv5, 'utf8'), 'products-5.csv')
      .expect(201);

    expect(importRes.body.importedCount).toBe(5);
    expect(importRes.body.failedCount).toBe(0);
    expect(importRes.body.errors).toEqual([]);
    expect(importRes.body.products).toHaveLength(5);

    // All 5 imported products appear in Products Catalog with exact cost, price, tax, and store stock
    const catalogRes = await request(app.getHttpServer())
      .get(`/api/products?businessId=${tenantABizId}&limit=100`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);

    const bySku = new Map<string, any>(
      catalogRes.body.data.map((p: any) => [p.sku, p]),
    );
    expect(bySku.get('IMP-501')).toMatchObject({
      name: 'Basmati Rice, Premium 5kg',
      purchasePrice: '380',
      sellingPrice: '490',
      taxRate: '5',
      availableQty: 25,
      minStockLevel: 5,
      storeId: tenantAStoreId,
    });
    expect(bySku.get('IMP-502')).toMatchObject({
      name: 'Mustard Oil 1L',
      sellingPrice: '185',
      availableQty: 40,
    });
    expect(bySku.get('IMP-505')).toMatchObject({
      name: 'Rock Salt 1kg',
      sellingPrice: '35',
      availableQty: 50,
    });

    // Re-importing same CSV prevents duplicate SKUs cleanly without overwriting existing records
    const dupRes = await request(app.getHttpServer())
      .post('/api/products/import')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .field('businessId', tenantABizId)
      .field('storeId', tenantAStoreId)
      .attach('file', Buffer.from(csv5, 'utf8'), 'products-5.csv')
      .expect(201);

    expect(dupRes.body.importedCount).toBe(0);
    expect(dupRes.body.failedCount).toBe(5);
    expect(dupRes.body.errors).toHaveLength(5);
    expect(dupRes.body.errors[0].reason).toContain('already exists');
  });

  it('22) Barcode system: leading-zero preservation, duplicate barcode blocking, edit barcode, POS lookup & sale deduction', async () => {
    const bizList = await request(app.getHttpServer())
      .get('/api/businesses')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);
    const tenantABizId = bizList.body[0].id;

    // 1. Add product with leading-zero barcode
    const created = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        businessId: tenantABizId,
        storeId: tenantAStoreId,
        name: 'ScanTest Cold Coffee',
        sku: 'SCAN-CC-01',
        barcode: '0089014250019',
        categoryName: 'Beverages',
        purchasePrice: 45,
        sellingPrice: 75,
        taxRate: 5,
        availableQty: 10,
        minStockLevel: 2,
      })
      .expect(201);

    expect(created.body.barcode).toBe('0089014250019');

    // 2. Barcode lookup returns exact product, leading zeros & store stock
    const lookupRes = await request(app.getHttpServer())
      .get(`/api/products/barcode-lookup?barcode=0089014250019&storeId=${tenantAStoreId}`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);

    expect(lookupRes.body.found).toBe(true);
    expect(lookupRes.body.barcode).toBe('0089014250019');
    expect(lookupRes.body.effectiveSellingPrice).toBe(75);
    expect(lookupRes.body.effectiveStock).toBe(10);
    expect(lookupRes.body.product.id).toBe(created.body.id);

    // 3. Duplicate barcode in same business returns 409 Conflict with existingProduct
    const dupErr = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        businessId: tenantABizId,
        storeId: tenantAStoreId,
        name: 'Duplicate Cold Coffee',
        sku: 'SCAN-CC-DUP',
        barcode: '0089014250019',
        purchasePrice: 40,
        sellingPrice: 70,
      })
      .expect(409);
    expect(dupErr.body.code).toBe('DUPLICATE_BARCODE');
    expect(dupErr.body.existingProduct?.id).toBe(created.body.id);

    // 4. Create second product without barcode, test edit-product conflict & valid assignment
    const second = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        businessId: tenantABizId,
        storeId: tenantAStoreId,
        name: 'ScanTest Lemon Tea',
        sku: 'SCAN-LT-02',
        purchasePrice: 30,
        sellingPrice: 55,
        taxRate: 0,
        availableQty: 8,
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/products/${second.body.id}`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ barcode: '0089014250019' })
      .expect(409);

    const edited = await request(app.getHttpServer())
      .patch(`/api/products/${second.body.id}`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        barcode: '89014250020',
        sellingPrice: 60,
        availableQty: 15,
        storeId: tenantAStoreId,
      })
      .expect(200);
    expect(edited.body.barcode).toBe('89014250020');
    expect(edited.body.availableQty).toBe(15);

    // Editing same product with its own barcode succeeds cleanly
    await request(app.getHttpServer())
      .patch(`/api/products/${second.body.id}`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({ barcode: '89014250020', name: 'ScanTest Lemon Tea Revised' })
      .expect(200);

    // 5. Unknown barcode lookup returns found: false cleanly
    const unknownRes = await request(app.getHttpServer())
      .get(`/api/products/barcode-lookup?barcode=999988887777&storeId=${tenantAStoreId}`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);
    expect(unknownRes.body).toEqual({
      found: false,
      barcode: '999988887777',
      product: null,
    });

    // 6. Complete POS sale using looked-up product & verify stock deduction
    const saleRes = await request(app.getHttpServer())
      .post('/api/sales')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        storeId: tenantAStoreId,
        paymentMode: 'UPI',
        items: [
          {
            productId: lookupRes.body.product.id,
            qty: 2,
            price: lookupRes.body.effectiveSellingPrice,
          },
        ],
      })
      .expect(201);

    expect(saleRes.body.invoiceNumber).toBeTruthy();

    const afterSaleLookup = await request(app.getHttpServer())
      .get(`/api/products/barcode-lookup?barcode=0089014250019&storeId=${tenantAStoreId}`)
      .set('Authorization', `Bearer ${tenantAToken}`)
      .expect(200);
    expect(afterSaleLookup.body.effectiveStock).toBe(8);

    // 7. Barcode enrich + autoCreate builds SKU/category/stock & blocks duplicate auto-creation cleanly
    const autoRes = await request(app.getHttpServer())
      .post('/api/products/barcode-enrich')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        barcode: 'AUTO-8908-X1',
        businessId: tenantABizId,
        storeId: tenantAStoreId,
        autoCreate: true,
      })
      .expect(201);

    expect(autoRes.body.created).toBe(true);
    expect(autoRes.body.alreadyExists).toBe(false);
    expect(autoRes.body.product.barcode).toBe('AUTO-8908-X1');
    expect(autoRes.body.product.sku).toBe('SKU-AUTO-8908-X1');
    expect(autoRes.body.product.availableQty).toBe(10);
    // Unlisted fallback must never save a webcam hand selfie as imageUrl
    expect(autoRes.body.product.imageUrl).toBeNull();

    const repeatAutoRes = await request(app.getHttpServer())
      .post('/api/products/barcode-enrich')
      .set('Authorization', `Bearer ${tenantAToken}`)
      .send({
        barcode: 'AUTO-8908-X1',
        businessId: tenantABizId,
        storeId: tenantAStoreId,
        autoCreate: true,
      })
      .expect(201);

    expect(repeatAutoRes.body.alreadyExists).toBe(true);
    expect(repeatAutoRes.body.created).toBe(false);
    expect(repeatAutoRes.body.product.id).toBe(autoRes.body.product.id);
  });
});
