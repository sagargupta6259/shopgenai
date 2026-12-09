import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsappService } from '../invoices/whatsapp.service';
import { EmailService } from '../email/email.service';

export type IntegrationStatus =
  | 'Connected'
  | 'Test Mode'
  | 'Not Configured'
  | 'Partially Configured'
  | 'Connection Failed'
  | 'Disabled';

export type IntegrationKey =
  | 'razorpayBilling'
  | 'razorpayWebhooks'
  | 'llmAiApi'
  | 'emailProvider'
  | 'whatsappBusinessApi'
  | 's3Storage';

export interface IntegrationDiagnosticItem {
  key: IntegrationKey;
  name: string;
  status: IntegrationStatus;
  configured: boolean;
  mode: string;
  summary: string;
  missingFields: string[];
  lastCheckedAt: string;
  liveCheckPerformed: boolean;
  liveCheckOk: boolean | null;
  latencyMs?: number | null;
  details?: Record<string, string | number | boolean | null>;
}

export interface IntegrationsDiagnosticReport {
  timestamp: string;
  database: {
    status: 'Connected' | 'Connection Failed';
    latencyMs: number;
    error?: string;
  };
  integrations: IntegrationDiagnosticItem[];
  legacyEnvironmentStatus: {
    razorpayConfigured: boolean;
    razorpayWebhookConfigured: boolean;
    aiConfigured: boolean;
    emailConfigured: boolean;
    whatsappConfigured: boolean;
    s3Configured: boolean;
  };
}

@Injectable()
export class IntegrationDiagnosticsService {
  private readonly logger = new Logger(IntegrationDiagnosticsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly whatsappService: WhatsappService,
    @Optional() private readonly emailService?: EmailService,
  ) {}

  private sanitizeError(err: unknown): string {
    const raw = err instanceof Error ? err.message : String(err || 'Unknown error');
    return raw.slice(0, 180);
  }

  private async safeJsonFetch(
    url: string,
    init: RequestInit = {},
    timeoutMs = 2500,
  ): Promise<{ ok: boolean; status: number; data: any; latencyMs: number; error?: string }> {
    const start = Date.now();
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const latencyMs = Date.now() - start;
      let data: any = null;
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        data = await res.json().catch(() => null);
      }
      return { ok: res.ok, status: res.status, data, latencyMs };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        data: null,
        latencyMs: Date.now() - start,
        error: this.sanitizeError(err),
      };
    }
  }

  async inspectAll(options?: {
    probe?: boolean;
    targetKey?: IntegrationKey;
  }): Promise<IntegrationsDiagnosticReport> {
    const probeAll = Boolean(options?.probe);
    const targetKey = options?.targetKey;
    const nowIso = new Date().toISOString();

    const shouldProbe = (key: IntegrationKey) =>
      probeAll || (targetKey !== undefined && targetKey === key);

    // 1. Database health check
    const dbStart = Date.now();
    let dbStatus: IntegrationsDiagnosticReport['database'] = {
      status: 'Connected',
      latencyMs: 0,
    };
    try {
      await this.prisma.$queryRawUnsafe('SELECT 1');
      dbStatus.latencyMs = Date.now() - dbStart;
    } catch (err) {
      dbStatus = {
        status: 'Connection Failed',
        latencyMs: Date.now() - dbStart,
        error: this.sanitizeError(err),
      };
    }

    // 2. Webhook telemetry
    let processedWebhooks = 0;
    let failedWebhooks = 0;
    let lastWebhookAt: string | null = null;
    try {
      const [procCount, failCount, latestWebhook] = await Promise.all([
        this.prisma.billingWebhookEvent.count({ where: { status: 'PROCESSED' } }),
        this.prisma.billingWebhookEvent.count({ where: { status: 'FAILED' } }),
        this.prisma.billingWebhookEvent.findFirst({
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        }),
      ]);
      processedWebhooks = procCount;
      failedWebhooks = failCount;
      lastWebhookAt = latestWebhook?.createdAt?.toISOString() ?? null;
    } catch {
      // Ignore telemetry failures if DB is unavailable
    }

    // 3. Razorpay Billing
    const rzpKeyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
    const rzpSecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
    const rzpPublicKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID?.trim() || '';
    const rzpMissing: string[] = [];
    if (!rzpKeyId) rzpMissing.push('RAZORPAY_KEY_ID');
    if (!rzpSecret) rzpMissing.push('RAZORPAY_KEY_SECRET');

    let razorpayBilling: IntegrationDiagnosticItem;
    if (!rzpKeyId && !rzpSecret) {
      razorpayBilling = {
        key: 'razorpayBilling',
        name: 'Razorpay Billing',
        status: 'Not Configured',
        configured: false,
        mode: 'not-configured',
        summary: 'Razorpay API keys are not set. Dynamic UPI / checkout orders require RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.',
        missingFields: rzpMissing,
        lastCheckedAt: nowIso,
        liveCheckPerformed: false,
        liveCheckOk: null,
      };
    } else if (rzpMissing.length > 0) {
      razorpayBilling = {
        key: 'razorpayBilling',
        name: 'Razorpay Billing',
        status: 'Partially Configured',
        configured: false,
        mode: 'partial-credentials',
        summary: `Incomplete Razorpay configuration (missing: ${rzpMissing.join(', ')}).`,
        missingFields: rzpMissing,
        lastCheckedAt: nowIso,
        liveCheckPerformed: false,
        liveCheckOk: null,
      };
    } else {
      const isTestKey = rzpKeyId.startsWith('rzp_test_');
      const isLiveKey = rzpKeyId.startsWith('rzp_live_');
      const keyMismatch = Boolean(rzpPublicKey && rzpPublicKey !== rzpKeyId);
      let status: IntegrationStatus = isLiveKey
        ? 'Connected'
        : isTestKey
          ? 'Test Mode'
          : 'Partially Configured';
      let summary = isLiveKey
        ? 'Razorpay live production keys are configured for ₹299/month checkout.'
        : isTestKey
          ? 'Razorpay sandbox keys (rzp_test_*) active — payments run in test mode.'
          : 'RAZORPAY_KEY_ID does not match rzp_test_* or rzp_live_* prefix.';
      if (keyMismatch) {
        summary += ' Note: NEXT_PUBLIC_RAZORPAY_KEY_ID differs from RAZORPAY_KEY_ID.';
      }
      let liveCheckPerformed = false;
      let liveCheckOk: boolean | null = null;
      let latencyMs: number | null = null;

      if (shouldProbe('razorpayBilling')) {
        liveCheckPerformed = true;
        const auth = Buffer.from(`${rzpKeyId}:${rzpSecret}`).toString('base64');
        const check = await this.safeJsonFetch('https://api.razorpay.com/v1/orders?count=1', {
          headers: { Authorization: `Basic ${auth}` },
        });
        latencyMs = check.latencyMs;
        liveCheckOk = check.ok;
        if (!check.ok) {
          status = 'Connection Failed';
          summary = `Razorpay API authentication failed (${check.error || `HTTP ${check.status}`}).`;
        } else {
          summary = isLiveKey
            ? 'Verified Razorpay live API credentials via non-destructive auth check.'
            : 'Verified Razorpay test API credentials via non-destructive auth check.';
        }
      }

      razorpayBilling = {
        key: 'razorpayBilling',
        name: 'Razorpay Billing',
        status,
        configured: status === 'Connected' || status === 'Test Mode',
        mode: isLiveKey ? 'rzp_live' : isTestKey ? 'rzp_test' : 'unknown-prefix',
        summary,
        missingFields: [],
        lastCheckedAt: nowIso,
        liveCheckPerformed,
        liveCheckOk,
        latencyMs,
        details: {
          keyPrefix: `${rzpKeyId.slice(0, 8)}...`,
          publicKeySynced: !keyMismatch,
        },
      };
    }

    // 4. Razorpay Webhooks
    const rzpWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '';
    let razorpayWebhooks: IntegrationDiagnosticItem;
    if (!rzpWebhookSecret) {
      razorpayWebhooks = {
        key: 'razorpayWebhooks',
        name: 'Razorpay Webhooks',
        status: 'Not Configured',
        configured: false,
        mode: 'not-configured',
        summary: 'RAZORPAY_WEBHOOK_SECRET is empty; HMAC-SHA256 webhook verification rejects live callbacks.',
        missingFields: ['RAZORPAY_WEBHOOK_SECRET'],
        lastCheckedAt: nowIso,
        liveCheckPerformed: false,
        liveCheckOk: null,
        details: { processedEvents: processedWebhooks, failedEvents: failedWebhooks, lastWebhookAt },
      };
    } else if (!rzpKeyId || !rzpSecret) {
      razorpayWebhooks = {
        key: 'razorpayWebhooks',
        name: 'Razorpay Webhooks',
        status: 'Partially Configured',
        configured: true,
        mode: 'webhook-secret-without-billing-keys',
        summary: 'Webhook secret is configured, but Razorpay billing API keys are not configured yet.',
        missingFields: rzpMissing,
        lastCheckedAt: nowIso,
        liveCheckPerformed: false,
        liveCheckOk: null,
        details: { processedEvents: processedWebhooks, failedEvents: failedWebhooks, lastWebhookAt },
      };
    } else {
      const isTestBilling = rzpKeyId.startsWith('rzp_test_');
      razorpayWebhooks = {
        key: 'razorpayWebhooks',
        name: 'Razorpay Webhooks',
        status: isTestBilling ? 'Test Mode' : 'Connected',
        configured: true,
        mode: isTestBilling ? 'webhook-test-mode' : 'webhook-live-ready',
        summary: isTestBilling
          ? 'Webhook HMAC verification configured alongside Razorpay test-mode keys.'
          : 'Webhook HMAC verification active for /api/webhooks/razorpay callbacks.',
        missingFields: [],
        lastCheckedAt: nowIso,
        liveCheckPerformed: false,
        liveCheckOk: null,
        details: { processedEvents: processedWebhooks, failedEvents: failedWebhooks, lastWebhookAt },
      };
    }

    // 5. LLM AI API (Python Microservice + OpenAI/LLM key)
    const aiServiceUrl = process.env.AI_SERVICE_URL?.trim() || 'http://localhost:8000';
    const aiApiKey = process.env.AI_API_KEY?.trim() || '';
    const aiProvider =
      process.env.AI_PROVIDER?.trim().toLowerCase() ||
      (aiApiKey.startsWith('AIza') || (process.env.AI_MODEL || '').toLowerCase().startsWith('gemini')
        ? 'gemini'
        : aiApiKey.startsWith('sk-ant-') || (process.env.AI_MODEL || '').toLowerCase().startsWith('claude')
          ? 'anthropic'
          : 'openai');
    const aiModel =
      process.env.AI_MODEL?.trim() ||
      (aiProvider === 'gemini'
        ? 'gemini-2.0-flash'
        : aiProvider === 'anthropic'
          ? 'claude-3-5-haiku-latest'
          : 'gpt-4o-mini');
    const aiBaseUrl = process.env.AI_API_BASE_URL?.trim().replace(/\/$/, '') || '';
    const aiHealthCheck = await this.safeJsonFetch(`${aiServiceUrl}/health`, {}, 1500);
    const microserviceOnline = aiHealthCheck.ok && aiHealthCheck.data?.status === 'ok';
    const pythonHasLlm = Boolean(aiHealthCheck.data?.llmConfigured);

    let llmAiApi: IntegrationDiagnosticItem;
    if (!microserviceOnline) {
      llmAiApi = {
        key: 'llmAiApi',
        name: 'LLM AI API',
        status: 'Connection Failed',
        configured: false,
        mode: 'microservice-unreachable',
        summary: `Python AI microservice unreachable at ${aiServiceUrl} (${aiHealthCheck.error || `HTTP ${aiHealthCheck.status}`}). API falls back to deterministic local extraction/advisor.`,
        missingFields: aiApiKey ? [] : ['AI_API_KEY'],
        lastCheckedAt: nowIso,
        liveCheckPerformed: true,
        liveCheckOk: false,
        latencyMs: aiHealthCheck.latencyMs,
        details: { microserviceUrl: aiServiceUrl, provider: aiProvider, model: aiModel, llmKeySetInApi: Boolean(aiApiKey) },
      };
    } else if (!aiApiKey) {
      llmAiApi = {
        key: 'llmAiApi',
        name: 'LLM AI API',
        status: 'Test Mode',
        configured: false,
        mode: 'deterministic-fallback',
        summary: `Python AI microservice is online (${aiHealthCheck.latencyMs}ms) running in deterministic fallback mode. Set AI_API_KEY for live LLM completions.`,
        missingFields: ['AI_API_KEY'],
        lastCheckedAt: nowIso,
        liveCheckPerformed: true,
        liveCheckOk: true,
        latencyMs: aiHealthCheck.latencyMs,
        details: { microserviceUrl: aiServiceUrl, provider: aiProvider, model: aiModel, pythonLlmConfigured: pythonHasLlm },
      };
    } else if (!pythonHasLlm) {
      llmAiApi = {
        key: 'llmAiApi',
        name: 'LLM AI API',
        status: 'Partially Configured',
        configured: false,
        mode: 'env-desync-python-no-key',
        summary: `AI_API_KEY is set in the API service, but ${aiServiceUrl}/health reports llmConfigured=false. Restart AI service with AI_API_KEY loaded.`,
        missingFields: [],
        lastCheckedAt: nowIso,
        liveCheckPerformed: true,
        liveCheckOk: false,
        latencyMs: aiHealthCheck.latencyMs,
        details: { microserviceUrl: aiServiceUrl, provider: aiProvider, model: aiModel, pythonLlmConfigured: pythonHasLlm },
      };
    } else {
      let status: IntegrationStatus = 'Connected';
      let summary = `Python AI microservice online (${aiHealthCheck.latencyMs}ms) with live LLM key configured (${aiProvider}/${aiModel}).`;
      let liveCheckOk: boolean | null = true;
      let latencyMs = aiHealthCheck.latencyMs;

      if (shouldProbe('llmAiApi')) {
        const probeUrl =
          aiProvider === 'gemini'
            ? `${aiBaseUrl || 'https://generativelanguage.googleapis.com/v1beta'}/models`
            : aiProvider === 'anthropic'
              ? `${aiBaseUrl || 'https://api.anthropic.com/v1'}/models`
              : `${aiBaseUrl || 'https://api.openai.com/v1'}/models`;
        const probeHeaders: Record<string, string> =
          aiProvider === 'gemini'
            ? { 'x-goog-api-key': aiApiKey }
            : aiProvider === 'anthropic'
              ? { 'x-api-key': aiApiKey, 'anthropic-version': '2023-06-01' }
              : { Authorization: `Bearer ${aiApiKey}` };

        const llmProbe = await this.safeJsonFetch(
          probeUrl,
          { headers: probeHeaders },
          3000,
        );
        latencyMs = llmProbe.latencyMs;
        liveCheckOk = llmProbe.ok;
        if (!llmProbe.ok) {
          status = 'Connection Failed';
          summary = `LLM upstream API key check failed (${llmProbe.error || `HTTP ${llmProbe.status}`}).`;
        } else {
          summary = `Verified live LLM API credentials (${aiProvider}/${aiModel}) and healthy AI microservice.`;
        }
      }

      llmAiApi = {
        key: 'llmAiApi',
        name: 'LLM AI API',
        status,
        configured: status === 'Connected',
        mode: 'live-llm',
        summary,
        missingFields: [],
        lastCheckedAt: nowIso,
        liveCheckPerformed: true,
        liveCheckOk,
        latencyMs,
        details: { microserviceUrl: aiServiceUrl, provider: aiProvider, model: aiModel, pythonLlmConfigured: pythonHasLlm },
      };
    }

    // 6. Email Provider
    const emailKey =
      process.env.EMAIL_PROVIDER_KEY?.trim() ||
      process.env.RESEND_API_KEY?.trim() ||
      process.env.BREVO_API_KEY?.trim() ||
      '';
    const smtpHost = process.env.SMTP_HOST?.trim() || '';
    const emailFrom = process.env.EMAIL_FROM?.trim() || '';
    const emailProviderExplicit = (process.env.EMAIL_PROVIDER?.trim() || '').toLowerCase();
    const emailMissing: string[] = [];
    if (!emailKey && !smtpHost) emailMissing.push('EMAIL_PROVIDER_KEY');
    if (!emailFrom) emailMissing.push('EMAIL_FROM');

    let emailProvider: IntegrationDiagnosticItem;
    if (!emailKey && !smtpHost) {
      emailProvider = {
        key: 'emailProvider',
        name: 'Email Provider',
        status: 'Not Configured',
        configured: false,
        mode: 'unconfigured',
        summary: 'No transactional email provider configured (set EMAIL_PROVIDER_KEY for Resend/Brevo or SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS + EMAIL_FROM).',
        missingFields: emailMissing,
        lastCheckedAt: nowIso,
        liveCheckPerformed: false,
        liveCheckOk: null,
        details: { emailFrom: emailFrom || null, supportedTransports: 'Resend, Brevo, SMTP (SES/Custom)' },
      };
    } else if (!emailFrom) {
      emailProvider = {
        key: 'emailProvider',
        name: 'Email Provider',
        status: 'Partially Configured',
        configured: false,
        mode: 'missing-sender-address',
        summary: 'Email provider credentials are present, but EMAIL_FROM sender address is empty.',
        missingFields: ['EMAIL_FROM'],
        lastCheckedAt: nowIso,
        liveCheckPerformed: false,
        liveCheckOk: null,
      };
    } else {
      const isResendKey = emailKey.startsWith('re_') || emailProviderExplicit === 'resend';
      const isBrevo = emailProviderExplicit === 'brevo' && Boolean(emailKey);
      const isSmtp = Boolean(smtpHost);
      let status: IntegrationStatus =
        isResendKey || isBrevo || isSmtp ? 'Connected' : 'Partially Configured';
      let summary = isResendKey
        ? `Resend transactional email transport configured from ${emailFrom}.`
        : isBrevo
          ? `Brevo transactional email transport configured from ${emailFrom}.`
          : isSmtp
            ? `SMTP transactional email transport configured (${smtpHost}) from ${emailFrom}.`
            : 'EMAIL_PROVIDER_KEY set, but provider type unclear (set EMAIL_PROVIDER=brevo/resend or configure SMTP_HOST).';
      let liveCheckPerformed = false;
      let liveCheckOk: boolean | null = null;
      let latencyMs: number | null = null;

      if (isResendKey && shouldProbe('emailProvider')) {
        liveCheckPerformed = true;
        const resendProbe = await this.safeJsonFetch(
          'https://api.resend.com/domains',
          { headers: { Authorization: `Bearer ${emailKey}` } },
          3000,
        );
        latencyMs = resendProbe.latencyMs;
        liveCheckOk = resendProbe.ok;
        if (!resendProbe.ok) {
          status = 'Connection Failed';
          summary = `Resend API check failed (${resendProbe.error || `HTTP ${resendProbe.status}`}).`;
        } else {
          summary = `Verified Resend API credentials cleanly (sender: ${emailFrom}).`;
        }
      }

      emailProvider = {
        key: 'emailProvider',
        name: 'Email Provider',
        status,
        configured: status === 'Connected',
        mode: isResendKey ? 'resend-live' : 'unsupported-provider-key',
        summary,
        missingFields: [],
        lastCheckedAt: nowIso,
        liveCheckPerformed,
        liveCheckOk,
        latencyMs,
        details: { emailFrom },
      };
    }

    // 7. WhatsApp Business API (reuses WhatsappService.getConfigStatus())
    const wa = this.whatsappService.getConfigStatus();
    const waToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || '';
    const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
    const waAllMissing = [...wa.missingCredentials, ...wa.missingWebhookConfig];
    const hasAnyCloudCreds = wa.missingCredentials.length < 3;
    const hasAnyWebhookCreds = wa.missingWebhookConfig.length < 2;

    let whatsappBusinessApi: IntegrationDiagnosticItem;
    if (!hasAnyCloudCreds && !hasAnyWebhookCreds) {
      whatsappBusinessApi = {
        key: 'whatsappBusinessApi',
        name: 'WhatsApp Business API',
        status: 'Not Configured',
        configured: false,
        mode: 'configuration-pending',
        summary: 'Meta WhatsApp Cloud API credentials are not configured. Reminders remain safely queued with wa.me click-to-chat fallback.',
        missingFields: waAllMissing,
        lastCheckedAt: nowIso,
        liveCheckPerformed: false,
        liveCheckOk: null,
        details: { templateName: wa.templateName, templateLanguage: wa.templateLanguage },
      };
    } else if (!wa.configured || !wa.webhookConfigured) {
      whatsappBusinessApi = {
        key: 'whatsappBusinessApi',
        name: 'WhatsApp Business API',
        status: 'Partially Configured',
        configured: wa.configured,
        mode: wa.configured ? 'missing-webhook-config' : 'partial-cloud-credentials',
        summary: `Partial Meta WhatsApp config — missing: ${waAllMissing.join(', ')}.`,
        missingFields: waAllMissing,
        lastCheckedAt: nowIso,
        liveCheckPerformed: false,
        liveCheckOk: null,
        details: {
          templateName: wa.templateName,
          templateLanguage: wa.templateLanguage,
          phoneNumberIdPreview: wa.phoneNumberIdPreview,
          businessAccountIdPreview: wa.businessAccountIdPreview,
        },
      };
    } else {
      let status: IntegrationStatus = 'Connected';
      let summary = `Meta WhatsApp Cloud API configured (${wa.templateName} / ${wa.templateLanguage}) with signed webhook verification.`;
      let liveCheckPerformed = false;
      let liveCheckOk: boolean | null = null;
      let latencyMs: number | null = null;

      if (shouldProbe('whatsappBusinessApi')) {
        liveCheckPerformed = true;
        const graphProbe = await this.safeJsonFetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(waPhoneId)}?fields=id,display_phone_number,verified_name`,
          { headers: { Authorization: `Bearer ${waToken}` } },
          3000,
        );
        latencyMs = graphProbe.latencyMs;
        liveCheckOk = graphProbe.ok;
        if (!graphProbe.ok) {
          status = 'Connection Failed';
          const metaMsg = graphProbe.data?.error?.message || graphProbe.error || `HTTP ${graphProbe.status}`;
          summary = `Meta Graph API check failed: ${String(metaMsg).slice(0, 140)}`;
        } else {
          const verifiedName = graphProbe.data?.verified_name || 'Verified Business Number';
          summary = `Verified Meta Graph API connection for ${verifiedName} (zero messages sent).`;
        }
      }

      whatsappBusinessApi = {
        key: 'whatsappBusinessApi',
        name: 'WhatsApp Business API',
        status,
        configured: status === 'Connected',
        mode: 'meta-cloud-live',
        summary,
        missingFields: [],
        lastCheckedAt: nowIso,
        liveCheckPerformed,
        liveCheckOk,
        latencyMs,
        details: {
          templateName: wa.templateName,
          templateLanguage: wa.templateLanguage,
          phoneNumberIdPreview: wa.phoneNumberIdPreview,
          businessAccountIdPreview: wa.businessAccountIdPreview,
        },
      };
    }

    // 8. S3 Storage
    const s3Endpoint = process.env.STORAGE_ENDPOINT?.trim() || '';
    const s3Bucket = process.env.STORAGE_BUCKET?.trim() || '';
    const s3Access = process.env.STORAGE_ACCESS_KEY?.trim() || '';
    const s3Secret = process.env.STORAGE_SECRET_KEY?.trim() || '';
    const s3Region = process.env.STORAGE_REGION?.trim() || 'ap-south-1';
    const s3Missing: string[] = [];
    if (!s3Endpoint) s3Missing.push('STORAGE_ENDPOINT');
    if (!s3Bucket) s3Missing.push('STORAGE_BUCKET');
    if (!s3Access) s3Missing.push('STORAGE_ACCESS_KEY');
    if (!s3Secret) s3Missing.push('STORAGE_SECRET_KEY');

    let uploadedFileCount = 0;
    try {
      uploadedFileCount = await this.prisma.uploadedFile.count();
    } catch {
      // ignore if DB down
    }

    const s3CredsPresent = Boolean(s3Endpoint && s3Access && s3Secret && s3Bucket);
    const s3PartialOnly = Boolean(s3Endpoint || s3Access || s3Secret) && !s3CredsPresent;
    let s3Storage: IntegrationDiagnosticItem;

    if (s3CredsPresent) {
      // StorageService writes to private local volume (S3 client SDK is not wired in packages yet)
      s3Storage = {
        key: 's3Storage',
        name: 'S3 Storage',
        status: 'Partially Configured',
        configured: false,
        mode: 'local-disk-fallback-s3-sdk-pending',
        summary: `S3 credentials are set for bucket "${s3Bucket}", while runtime uploads currently persist to private local volume apps/api/uploads until @aws-sdk/client-s3 transport is added.`,
        missingFields: [],
        lastCheckedAt: nowIso,
        liveCheckPerformed: false,
        liveCheckOk: null,
        details: { bucket: s3Bucket, region: s3Region, localUploadedFiles: uploadedFileCount },
      };
    } else if (s3PartialOnly) {
      s3Storage = {
        key: 's3Storage',
        name: 'S3 Storage',
        status: 'Partially Configured',
        configured: false,
        mode: 'partial-s3-config',
        summary: `Partial S3 storage config (missing: ${s3Missing.join(', ')}). Files are saved safely to private local volume apps/api/uploads.`,
        missingFields: s3Missing,
        lastCheckedAt: nowIso,
        liveCheckPerformed: false,
        liveCheckOk: null,
        details: { bucket: s3Bucket || null, region: s3Region, localUploadedFiles: uploadedFileCount },
      };
    } else {
      s3Storage = {
        key: 's3Storage',
        name: 'S3 Storage',
        status: 'Not Configured',
        configured: false,
        mode: 'local-disk-fallback',
        summary: `External S3 bucket not configured. Files are stored securely on authenticated private local disk (${uploadedFileCount} tracked files).`,
        missingFields: s3Missing,
        lastCheckedAt: nowIso,
        liveCheckPerformed: false,
        liveCheckOk: null,
        details: { bucket: s3Bucket || null, region: s3Region, localUploadedFiles: uploadedFileCount },
      };
    }

    const integrations: IntegrationDiagnosticItem[] = [
      razorpayBilling,
      razorpayWebhooks,
      llmAiApi,
      emailProvider,
      whatsappBusinessApi,
      s3Storage,
    ];

    return {
      timestamp: nowIso,
      database: dbStatus,
      integrations,
      legacyEnvironmentStatus: {
        razorpayConfigured: razorpayBilling.configured,
        razorpayWebhookConfigured: razorpayWebhooks.configured,
        aiConfigured: Boolean(aiApiKey && microserviceOnline && pythonHasLlm),
        emailConfigured: emailProvider.configured,
        whatsappConfigured: whatsappBusinessApi.configured,
        s3Configured: s3Storage.configured,
      },
    };
  }

  async getPublicIntegrationsOverview() {
    const report = await this.inspectAll({ probe: false });
    const byKey = Object.fromEntries(report.integrations.map((i) => [i.key, i])) as Record<
      IntegrationKey,
      IntegrationDiagnosticItem
    >;

    return {
      timestamp: report.timestamp,
      database: report.database,
      integrations: report.integrations,
      ai: {
        configured: byKey.llmAiApi.configured,
        microserviceReachable: byKey.llmAiApi.status !== 'Connection Failed',
        mode: byKey.llmAiApi.mode,
        status: byKey.llmAiApi.status,
        message: byKey.llmAiApi.summary,
      },
      email: {
        configured: byKey.emailProvider.configured,
        mode: byKey.emailProvider.mode,
        status: byKey.emailProvider.status,
        message: byKey.emailProvider.summary,
      },
      whatsapp: {
        configured: byKey.whatsappBusinessApi.configured,
        webhookConfigured: !this.whatsappService.getConfigStatus().missingWebhookConfig.length,
        mode: byKey.whatsappBusinessApi.mode,
        status: byKey.whatsappBusinessApi.status,
        missingCredentials: byKey.whatsappBusinessApi.missingFields,
        message: byKey.whatsappBusinessApi.summary,
      },
      razorpay: {
        configured: byKey.razorpayBilling.configured,
        webhookConfigured: byKey.razorpayWebhooks.configured,
        mode: byKey.razorpayBilling.mode,
        status: byKey.razorpayBilling.status,
        message: `${byKey.razorpayBilling.summary} ${byKey.razorpayWebhooks.summary}`.trim(),
      },
      storage: {
        configured: byKey.s3Storage.configured,
        mode: byKey.s3Storage.mode,
        status: byKey.s3Storage.status,
        message: byKey.s3Storage.summary,
      },
    };
  }

  async sendTransactionalEmailIfReady(input: {
    to: string;
    subject: string;
    html: string;
    text: string;
    template?: string;
    organizationId?: string | null;
    userId?: string | null;
  }): Promise<{ sent: boolean; provider: string; error?: string; status?: string; logId?: string }> {
    if (this.emailService) {
      return this.emailService.sendEmail(input);
    }

    const apiKey = process.env.EMAIL_PROVIDER_KEY?.trim() || '';
    const from = process.env.EMAIL_FROM?.trim() || '';
    if (!apiKey || !from || !apiKey.startsWith('re_')) {
      return { sent: false, provider: 'unconfigured', status: 'CONFIG_PENDING' };
    }

    const res = await this.safeJsonFetch(
      'https://api.resend.com/emails',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [input.to],
          subject: input.subject,
          html: input.html,
          text: input.text,
        }),
      },
      4000,
    );

    if (!res.ok) {
      const msg = res.data?.message || res.error || `HTTP ${res.status}`;
      this.logger.warn(`Transactional email failed to ${input.to}: ${msg}`);
      return { sent: false, provider: 'resend', error: String(msg), status: 'FAILED' };
    }

    return { sent: true, provider: 'resend', status: 'SENT' };
  }
}
