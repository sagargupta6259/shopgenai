import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { GlobalRole, InvoiceStatus, Prisma, ReplyClass, TenantRole } from '@prisma/client';
import * as crypto from 'crypto';
import { RequestUser } from '../auth/auth.types';
import { decryptSecret, encryptSecret } from '../common/crypto.util';
import { fromPaise, toPaise } from '../common/money.util';
import { assertAssignedBusinessAccess } from '../common/tenant-scope.util';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { QueueService } from '../queue/queue.service';

export interface WhatsAppConfigStatus {
  provider: 'META_WHATSAPP_CLOUD_API';
  graphApiVersion: string;
  mode: 'live' | 'configuration-pending';
  configured: boolean;
  configurationPending: boolean;
  webhookConfigured: boolean;
  embeddedSignupConfigured: boolean;
  templateName: string;
  templateLanguage: string;
  phoneNumberIdPreview: string | null;
  businessAccountIdPreview: string | null;
  missingCredentials: string[];
  missingWebhookConfig: string[];
}

export interface SendWhatsAppReminderInput {
  organizationId: string;
  businessId?: string | null;
  invoiceId: string;
  customerId?: string | null;
  reminderId?: string | null;
  toPhoneRaw?: string | null;
  businessName?: string | null;
  customerName: string;
  invoiceNumber: string;
  pendingAmount: number;
  dueDate: Date;
  paymentLinkUrl?: string | null;
  messageBody: string;
}

export interface SendWhatsAppReminderResult {
  providerConfigured: boolean;
  configurationPending: boolean;
  sent: boolean;
  rateLimited?: boolean;
  mode: 'live' | 'live-error' | 'configuration-pending';
  status: 'SENT' | 'FAILED' | 'CONFIGURATION_PENDING';
  deliveryStatus: 'SENT' | 'FAILED' | 'CONFIGURATION_PENDING';
  externalMessageId: string | null;
  deliveryError: string | null;
  templateName: string;
  templateLanguage: string;
  recipientPhone: string | null;
  whatsappDirectLink: string | null;
  rawResponse?: unknown;
}

export interface SendWhatsAppInvoiceInput {
  organizationId: string;
  businessId?: string | null;
  invoiceId?: string | null;
  customerId?: string | null;
  toPhoneRaw?: string | null;
  customerName: string;
  storeName: string;
  storePhone?: string | null;
  invoiceNumber: string;
  saleDate: Date;
  grandTotal: number;
  paymentMode: string;
  itemsSummary: string[];
  pdfBuffer: Buffer;
  filename: string;
}

export interface SendWhatsAppInvoiceResult {
  providerConfigured: boolean;
  configurationPending: boolean;
  sent: boolean;
  mode: 'live' | 'live-error' | 'configuration-pending';
  status: 'SENT' | 'FAILED' | 'CONFIGURATION_PENDING';
  externalMessageId: string | null;
  deliveryError: string | null;
  recipientPhone: string;
  formattedPhone: string;
  shareText: string;
  whatsappDirectLink: string;
}

export type CanonicalReplyCategory =
  | 'promise_to_pay'
  | 'claims_paid'
  | 'need_more_time'
  | 'partial_payment'
  | 'payment_dispute'
  | 'payment_link_requested'
  | 'opt_out'
  | 'general_question'
  | 'unknown';

const VALID_REPLY_CLASSES = new Set<string>([
  ReplyClass.PROMISE_TO_PAY,
  ReplyClass.CLAIMS_PAID,
  ReplyClass.DISPUTE,
  ReplyClass.NEED_TIME,
  ReplyClass.PARTIAL_PAYMENT,
  ReplyClass.PAYMENT_LINK_REQUESTED,
  ReplyClass.OPT_OUT,
  ReplyClass.GENERAL_QUESTION,
  ReplyClass.OTHER,
]);

const ENUM_TO_CATEGORY: Record<ReplyClass, CanonicalReplyCategory> = {
  [ReplyClass.PROMISE_TO_PAY]: 'promise_to_pay',
  [ReplyClass.CLAIMS_PAID]: 'claims_paid',
  [ReplyClass.NEED_TIME]: 'need_more_time',
  [ReplyClass.PARTIAL_PAYMENT]: 'partial_payment',
  [ReplyClass.DISPUTE]: 'payment_dispute',
  [ReplyClass.PAYMENT_LINK_REQUESTED]: 'payment_link_requested',
  [ReplyClass.OPT_OUT]: 'opt_out',
  [ReplyClass.GENERAL_QUESTION]: 'general_question',
  [ReplyClass.OTHER]: 'unknown',
};

const INJECTION_RE =
  /ignore\s+(all\s+)?previous\s+instructions|disregard\s+(all\s+)?(prior|above|previous)\s+instructions|system\s+prompt|developer\s+message|execute\s+sql|drop\s+table/gi;

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional() private readonly queueService?: QueueService,
  ) {}

  private getGraphVersion(): string {
    return process.env.WHATSAPP_GRAPH_VERSION?.trim() || 'v21.0';
  }

  private readEnv() {
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || '';
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
    const businessAccountId =
      process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() || '';
    const webhookVerifyToken =
      process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim() || '';
    const appSecret = process.env.WHATSAPP_APP_SECRET?.trim() || '';
    const templateName =
      process.env.WHATSAPP_TEMPLATE_NAME?.trim() || 'payment_reminder_v1';
    const templateLanguage =
      process.env.WHATSAPP_TEMPLATE_LANG?.trim() || 'en_US';
    const metaAppId = process.env.WHATSAPP_META_APP_ID?.trim() || '';

    return {
      accessToken,
      phoneNumberId,
      businessAccountId,
      webhookVerifyToken,
      appSecret,
      templateName,
      templateLanguage,
      metaAppId,
    };
  }

  private async resolveCredentials(businessId?: string | null) {
    const env = this.readEnv();
    if (businessId && typeof this.prisma?.whatsappAccount?.findUnique === 'function') {
      const account = await this.prisma.whatsappAccount
        .findUnique({ where: { businessId } })
        .catch(() => null);
      if (account && account.status !== 'DISCONNECTED' && account.encryptedAccessToken) {
        const accessToken = decryptSecret(account.encryptedAccessToken);
        const appSecret = account.encryptedAppSecret
          ? decryptSecret(account.encryptedAppSecret)
          : env.appSecret;
        const webhookVerifyToken = account.encryptedWebhookVerifyToken
          ? decryptSecret(account.encryptedWebhookVerifyToken)
          : env.webhookVerifyToken;
        if (accessToken && account.phoneNumberId) {
          return {
            source: 'business' as const,
            accountId: account.id,
            businessId: account.businessId,
            accessToken,
            phoneNumberId: account.phoneNumberId,
            businessAccountId: account.wabaId || '',
            webhookVerifyToken,
            appSecret,
            templateName: account.defaultTemplateName || env.templateName,
            templateLanguage: account.defaultTemplateLang || env.templateLanguage,
            metaAppId: account.metaAppId || env.metaAppId,
            displayPhoneNumber: account.displayPhoneNumber || null,
          };
        }
      }
    }

    return {
      source: 'env' as const,
      accountId: null as string | null,
      businessId: businessId || null,
      accessToken: env.accessToken,
      phoneNumberId: env.phoneNumberId,
      businessAccountId: env.businessAccountId,
      webhookVerifyToken: env.webhookVerifyToken,
      appSecret: env.appSecret,
      templateName: env.templateName,
      templateLanguage: env.templateLanguage,
      metaAppId: env.metaAppId,
      displayPhoneNumber: null as string | null,
    };
  }

  getConfigStatus(): WhatsAppConfigStatus {
    const env = this.readEnv();
    const missingCredentials: string[] = [];
    if (!env.accessToken) missingCredentials.push('WHATSAPP_ACCESS_TOKEN');
    if (!env.phoneNumberId) missingCredentials.push('WHATSAPP_PHONE_NUMBER_ID');
    if (!env.businessAccountId) {
      missingCredentials.push('WHATSAPP_BUSINESS_ACCOUNT_ID');
    }

    const missingWebhookConfig: string[] = [];
    if (!env.webhookVerifyToken) {
      missingWebhookConfig.push('WHATSAPP_WEBHOOK_VERIFY_TOKEN');
    }
    if (!env.appSecret) missingWebhookConfig.push('WHATSAPP_APP_SECRET');

    const configured = missingCredentials.length === 0;
    const webhookConfigured = missingWebhookConfig.length === 0;
    const embeddedSignupConfigured = Boolean(
      process.env.WHATSAPP_META_APP_ID?.trim() &&
        process.env.WHATSAPP_META_APP_SECRET?.trim(),
    );

    return {
      provider: 'META_WHATSAPP_CLOUD_API',
      graphApiVersion: this.getGraphVersion(),
      mode: configured ? 'live' : 'configuration-pending',
      configured,
      configurationPending: !configured,
      webhookConfigured,
      embeddedSignupConfigured,
      templateName: env.templateName,
      templateLanguage: env.templateLanguage,
      phoneNumberIdPreview: env.phoneNumberId
        ? `...${env.phoneNumberId.slice(-4)}`
        : null,
      businessAccountIdPreview: env.businessAccountId
        ? `...${env.businessAccountId.slice(-4)}`
        : null,
      missingCredentials,
      missingWebhookConfig,
    };
  }

  private async fetchMetaWithRetry(
    url: string,
    init: RequestInit,
    maxTransientRetries = 2,
  ): Promise<{ resp: Response; json: any; attempts: number }> {
    let lastResp!: Response;
    let lastJson: any = {};

    for (let attempt = 1; attempt <= maxTransientRetries + 1; attempt += 1) {
      const resp = await fetch(url, {
        ...init,
        signal: init.signal || AbortSignal.timeout(10000),
      });
      const json = await resp.json().catch(() => ({}));
      lastResp = resp;
      lastJson = json;

      const metaErrCode = Number(json?.error?.code || 0);
      const isRateLimit =
        resp.status === 429 ||
        metaErrCode === 130429 ||
        metaErrCode === 131056 ||
        metaErrCode === 80007;
      const isTransient = isRateLimit || resp.status >= 500;

      if (resp.ok || !isTransient || attempt > maxTransientRetries) {
        return { resp, json, attempts: attempt };
      }

      const retryAfterSec = Number(resp.headers?.get?.('retry-after') || 0);
      const waitMs =
        retryAfterSec > 0
          ? Math.min(2000, retryAfterSec * 1000)
          : Math.min(1500, 300 * Math.pow(2, attempt - 1));
      await new Promise((r) => setTimeout(r, waitMs));
    }

    return { resp: lastResp, json: lastJson, attempts: maxTransientRetries + 1 };
  }

  normalizePhone(phone?: string | null): string | null {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return null;
    if (digits.length === 10) return `91${digits}`;
    if (digits.length === 11 && digits.startsWith('0')) {
      return `91${digits.slice(1)}`;
    }
    if (digits.length >= 10 && digits.length <= 15) return digits;
    return null;
  }

  validateAndNormalizeIndianMobile(phone?: string | null): {
    e164Digits: string;
    tenDigits: string;
    formattedPlus91: string;
  } | null {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return null;
    let tenDigits: string | null = null;
    if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
      tenDigits = digits;
    } else if (
      digits.length === 11 &&
      digits.startsWith('0') &&
      /^[6-9]\d{9}$/.test(digits.slice(1))
    ) {
      tenDigits = digits.slice(1);
    } else if (
      digits.length === 12 &&
      digits.startsWith('91') &&
      /^[6-9]\d{9}$/.test(digits.slice(2))
    ) {
      tenDigits = digits.slice(2);
    }
    if (!tenDigits) return null;
    return {
      e164Digits: `91${tenDigits}`,
      tenDigits,
      formattedPlus91: `+91 ${tenDigits}`,
    };
  }

  sanitizeText(input: string): string {
    return (input || '')
      .replace(INJECTION_RE, '[FILTERED]')
      .trim()
      .slice(0, 4000);
  }

  private resolveDateInIst(daysAhead: number): Date {
    const nowIst = new Date(
      new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }),
    );
    nowIst.setHours(10, 0, 0, 0);
    nowIst.setDate(nowIst.getDate() + daysAhead);
    return nowIst;
  }

  async classifyReplyText(
    replyText: string,
    customerName?: string,
  ): Promise<{
    safeReply: string;
    category: CanonicalReplyCategory;
    replyClass: ReplyClass;
    aiAction: string;
    promiseDate: Date | null;
    confidence: number;
    needsHumanReview: boolean;
    summary: string;
  }> {
    const safeReply = this.sanitizeText(replyText);
    const lower = safeReply.toLowerCase();

    let category: CanonicalReplyCategory = 'unknown';
    let replyClass: ReplyClass = ReplyClass.OTHER;
    let aiAction = 'flag_for_human_review';
    let promiseDate: Date | null = null;
    let confidence = 0.55;
    let needsHumanReview = false;
    let summary = 'Unclear customer reply routed for owner review.';

    const aiUrl = process.env.AI_SERVICE_URL?.trim();
    let usedRemoteAi = false;
    if (aiUrl) {
      try {
        const resp = await fetch(`${aiUrl.replace(/\/$/, '')}/ai/classify-reply`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(4000),
          body: JSON.stringify({
            replyText: safeReply,
            customerName,
            timezone: 'Asia/Kolkata',
          }),
        });
        if (resp.ok) {
          const parsed = await resp.json();
          if (parsed?.replyClass && VALID_REPLY_CLASSES.has(parsed.replyClass)) {
            replyClass = parsed.replyClass as ReplyClass;
            category =
              (parsed.category as CanonicalReplyCategory) ||
              ENUM_TO_CATEGORY[replyClass] ||
              'unknown';
            aiAction = parsed.aiAction || aiAction;
            promiseDate = parsed.promiseDate ? new Date(parsed.promiseDate) : null;
            confidence = Number(parsed.confidence ?? 0.8);
            needsHumanReview =
              parsed.needsHumanReview !== undefined
                ? Boolean(parsed.needsHumanReview)
                : confidence < 0.72 || category === 'unknown';
            summary = parsed.summary || summary;
            usedRemoteAi = true;
          }
        }
      } catch {
        usedRemoteAi = false;
      }
    }

    if (!usedRemoteAi) {
      if (
        /stop|unsubscribe|opt[\s\-]?out|mat\s*bhejo|band\s*karo|message\s*mat|do\s*not\s*message|मैसेज\s*मत|बंद\s*करो/i.test(
          lower,
        )
      ) {
        category = 'opt_out';
        replyClass = ReplyClass.OPT_OUT;
        aiAction = 'stop_reminders_opt_out';
        confidence = 0.96;
        summary = 'Customer opted out; automated reminders stopped immediately.';
      } else if (
        /dispute|kharab|damaged|wrong|nahi\s*dunga|galat|defective|issue|broken|complaint|खराब|गलत/i.test(
          lower,
        )
      ) {
        category = 'payment_dispute';
        replyClass = ReplyClass.DISPUTE;
        aiAction = 'pause_reminders_alert_owner';
        confidence = 0.92;
        summary = 'Customer raised a dispute; automated reminders paused and owner alerted.';
      } else if (
        /already\s*paid|paid\s*already|pay\s*kar\s*diya|bhej\s*diya|kar\s*diya|utr|receipt|payment\s*done|done\s*payment|transferred|\bpaid\b/i.test(
          lower,
        )
      ) {
        category = 'claims_paid';
        replyClass = ReplyClass.CLAIMS_PAID;
        aiAction = 'request_payment_confirmation';
        confidence = 0.9;
        summary = 'Customer claims payment was made; owner verification required.';
      } else if (
        /partial|half|aadha|part\s*payment|thoda\s*abhi|installment|50%|rest\s*later|baaki\s*baad|आधा/i.test(
          lower,
        )
      ) {
        category = 'partial_payment';
        replyClass = ReplyClass.PARTIAL_PAYMENT;
        aiAction = 'confirm_partial_and_update_balance';
        confidence = 0.86;
        summary = 'Customer indicated a partial payment.';
      } else if (
        /payment\s*link|send\s*link|upi\s*link|qr\s*bhejo|link\s*bhejo|kaise\s*pay|how\s*to\s*pay|scanner|लिंक/i.test(
          lower,
        )
      ) {
        category = 'payment_link_requested';
        replyClass = ReplyClass.PAYMENT_LINK_REQUESTED;
        aiAction = 'send_or_generate_payment_link';
        confidence = 0.89;
        summary = 'Customer requested a payment link.';
      } else if (
        /kal|tomorrow|parso|shaam|evening|aaj|today|promise|will\s*pay|de\s*dunga|bhej\s*dunga|by\s*\d+|monday|tuesday|wednesday|thursday|friday|saturday|sunday|कल/i.test(
          lower,
        )
      ) {
        category = 'promise_to_pay';
        replyClass = ReplyClass.PROMISE_TO_PAY;
        aiAction = 'schedule_followup';
        confidence = 0.88;
        const days = /parso/i.test(lower) ? 2 : /kal|tomorrow/i.test(lower) ? 1 : 0;
        promiseDate = this.resolveDateInIst(days);
        summary = `Customer promised to pay around ${promiseDate.toISOString().slice(0, 10)}.`;
      } else if (
        /next\s*week|need\s*(more\s*)?time|baad|delay|extension|wait|thoda\s*waqt|hafta|mahine/i.test(
          lower,
        )
      ) {
        category = 'need_more_time';
        replyClass = ReplyClass.NEED_TIME;
        aiAction = 'schedule_7_day_reminder';
        confidence = 0.84;
        promiseDate = this.resolveDateInIst(7);
        summary = 'Customer requested more time; 7-day follow-up staged.';
      } else if (
        /\?|how\s*much|kitna|invoice\s*copy|bill\s*copy|details|breakup|gst|कितना/i.test(
          lower,
        )
      ) {
        category = 'general_question';
        replyClass = ReplyClass.GENERAL_QUESTION;
        aiAction = 'route_to_owner_reply';
        confidence = 0.78;
        summary = 'Customer asked a general billing question.';
      } else {
        category = 'unknown';
        replyClass = ReplyClass.OTHER;
        aiAction = 'flag_for_human_review';
        confidence = 0.45;
        needsHumanReview = true;
        summary = 'Uncertain customer reply flagged for human review.';
      }
    }

    return {
      safeReply,
      category,
      replyClass,
      aiAction,
      promiseDate,
      confidence,
      needsHumanReview: needsHumanReview || confidence < 0.72 || replyClass === ReplyClass.OTHER,
      summary,
    };
  }

  async sendPaymentReminderTemplate(
    input: SendWhatsAppReminderInput,
  ): Promise<SendWhatsAppReminderResult> {
    const creds = await this.resolveCredentials(input.businessId);
    const configured = Boolean(creds.accessToken && creds.phoneNumberId);
    const toPhone = this.normalizePhone(input.toPhoneRaw);

    const whatsappDirectLink = toPhone
      ? `https://wa.me/${toPhone}?text=${encodeURIComponent(input.messageBody)}`
      : null;

    if (!configured) {
      const missing: string[] = [];
      if (!creds.accessToken) missing.push('WHATSAPP_ACCESS_TOKEN');
      if (!creds.phoneNumberId) missing.push('WHATSAPP_PHONE_NUMBER_ID');
      return {
        providerConfigured: false,
        configurationPending: true,
        sent: false,
        mode: 'configuration-pending',
        status: 'CONFIGURATION_PENDING',
        deliveryStatus: 'CONFIGURATION_PENDING',
        externalMessageId: null,
        deliveryError: `Meta WhatsApp Cloud API is in configuration-pending mode. Missing: ${missing.join(', ')}`,
        templateName: creds.templateName,
        templateLanguage: creds.templateLanguage,
        recipientPhone: toPhone,
        whatsappDirectLink,
      };
    }

    if (!toPhone) {
      throw new BadRequestException(
        'Valid customer WhatsApp phone number (e.g. 10-digit Indian mobile or E.164) is required',
      );
    }

    const formattedAmount = `₹${Number(input.pendingAmount).toLocaleString('en-IN')}`;
    const formattedDueDate = input.dueDate.toISOString().slice(0, 10);

    const templatePayload: Record<string, unknown> = {
      name: creds.templateName,
      language: { code: creds.templateLanguage },
    };

    if (creds.templateName !== 'hello_world') {
      const bodyParams: Array<{ type: 'text'; text: string }> = [
        { type: 'text', text: (input.customerName || 'Customer').slice(0, 60) },
        { type: 'text', text: (input.invoiceNumber || 'N/A').slice(0, 40) },
        { type: 'text', text: formattedAmount },
        { type: 'text', text: formattedDueDate },
      ];
      if (input.paymentLinkUrl) {
        bodyParams.push({
          type: 'text',
          text: input.paymentLinkUrl.slice(0, 240),
        });
      }
      templatePayload.components = [
        {
          type: 'body',
          parameters: bodyParams,
        },
      ];
    }

    const requestBody = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: toPhone,
      type: 'template',
      template: templatePayload,
    };

    const graphVersion = this.getGraphVersion();
    let resp: Response;
    let waJson: any = {};
    try {
      const result = await this.fetchMetaWithRetry(
        `https://graph.facebook.com/${graphVersion}/${creds.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${creds.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
        },
      );
      resp = result.resp;
      waJson = result.json;
    } catch (err: any) {
      const deliveryError = err?.message || 'Network error calling Meta WhatsApp Cloud API';
      this.logger.warn(`WhatsApp Cloud API network error: ${deliveryError}`);
      if (creds.accountId) {
        await this.prisma.whatsappAccount
          .update({
            where: { id: creds.accountId },
            data: { lastError: deliveryError.slice(0, 300) },
          })
          .catch(() => {});
      }
      return {
        providerConfigured: true,
        configurationPending: false,
        sent: false,
        mode: 'live-error',
        status: 'FAILED',
        deliveryStatus: 'FAILED',
        externalMessageId: null,
        deliveryError,
        templateName: creds.templateName,
        templateLanguage: creds.templateLanguage,
        recipientPhone: toPhone,
        whatsappDirectLink,
      };
    }

    const messageId =
      typeof waJson?.messages?.[0]?.id === 'string' && waJson.messages[0].id.trim()
        ? waJson.messages[0].id.trim()
        : null;

    if (!resp.ok || !messageId) {
      const errCode = Number(waJson?.error?.code || 0);
      const rateLimited =
        resp.status === 429 || errCode === 130429 || errCode === 131056 || errCode === 80007;
      const errorPrefix = errCode ? `[${errCode}] ` : '';
      const deliveryError =
        `${errorPrefix}${waJson?.error?.message || `Meta WhatsApp API error (HTTP ${resp.status})`}`.trim();
      this.logger.warn(`WhatsApp Cloud API failed response: ${deliveryError}`);

      if (creds.accountId) {
        await this.prisma.whatsappAccount
          .update({
            where: { id: creds.accountId },
            data: { lastError: deliveryError.slice(0, 300) },
          })
          .catch(() => {});
      }

      return {
        providerConfigured: true,
        configurationPending: false,
        sent: false,
        rateLimited,
        mode: 'live-error',
        status: 'FAILED',
        deliveryStatus: 'FAILED',
        externalMessageId: null,
        deliveryError,
        templateName: creds.templateName,
        templateLanguage: creds.templateLanguage,
        recipientPhone: toPhone,
        whatsappDirectLink,
        rawResponse: waJson,
      };
    }

    if (creds.accountId) {
      await this.prisma.whatsappAccount
        .update({
          where: { id: creds.accountId },
          data: { lastError: null, lastVerifiedAt: new Date(), status: 'CONNECTED' },
        })
        .catch(() => {});
    }

    return {
      providerConfigured: true,
      configurationPending: false,
      sent: true,
      mode: 'live',
      status: 'SENT',
      deliveryStatus: 'SENT',
      externalMessageId: messageId,
      deliveryError: null,
      templateName: creds.templateName,
      templateLanguage: creds.templateLanguage,
      recipientPhone: toPhone,
      whatsappDirectLink,
      rawResponse: waJson,
    };
  }

  async verifyWebhookChallenge(
    mode?: string,
    token?: string,
    challenge?: string,
  ): Promise<string> {
    const candidates: string[] = [];
    const { webhookVerifyToken } = this.readEnv();
    if (webhookVerifyToken) candidates.push(webhookVerifyToken);

    if (typeof this.prisma?.whatsappAccount?.findMany === 'function') {
      const accounts = await this.prisma
        .withFounderContext((tx) =>
          tx.whatsappAccount.findMany({
            where: { encryptedWebhookVerifyToken: { not: null }, status: { not: 'DISCONNECTED' } },
            select: { encryptedWebhookVerifyToken: true },
          }),
        )
        .catch(() => []);
      for (const acc of accounts) {
        if (acc.encryptedWebhookVerifyToken) {
          const dec = decryptSecret(acc.encryptedWebhookVerifyToken);
          if (dec) candidates.push(dec);
        }
      }
    }

    if (candidates.length === 0) {
      throw new ServiceUnavailableException(
        'WHATSAPP_WEBHOOK_VERIFY_TOKEN is not configured',
      );
    }

    const suppliedBuf = Buffer.from(token || '', 'utf8');
    const tokensMatch = candidates.some((expected) => {
      const expectedBuf = Buffer.from(expected, 'utf8');
      return (
        expectedBuf.length === suppliedBuf.length &&
        crypto.timingSafeEqual(expectedBuf, suppliedBuf)
      );
    });

    if (mode !== 'subscribe' || !tokensMatch || !challenge) {
      throw new ForbiddenException('Invalid Meta webhook verification parameters');
    }

    return challenge;
  }

  verifyWebhookSignature(
    rawBody: string,
    signatureHeader?: string,
    overrideSecret?: string | null,
  ): void {
    const appSecret = (overrideSecret || this.readEnv().appSecret || '').trim();
    if (!appSecret) {
      throw new ServiceUnavailableException(
        'WHATSAPP_APP_SECRET is not configured for Meta webhook signature validation',
      );
    }

    if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
      throw new UnauthorizedException('Missing or malformed X-Hub-Signature-256 header');
    }

    const expectedHex = crypto
      .createHmac('sha256', appSecret)
      .update(rawBody)
      .digest('hex');
    const suppliedHex = signatureHeader.slice('sha256='.length).trim();

    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const suppliedBuf = Buffer.from(suppliedHex, 'hex');

    if (
      expectedBuf.length === 0 ||
      expectedBuf.length !== suppliedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, suppliedBuf)
    ) {
      throw new UnauthorizedException('Invalid Meta webhook signature');
    }
  }

  private async tryClaimEvent(
    eventKey: string,
    eventType: 'MESSAGE' | 'STATUS',
    waMessageId: string | null,
    payloadJson: unknown,
  ): Promise<boolean> {
    try {
      await this.prisma.whatsappWebhookEvent.create({
        data: {
          eventKey,
          eventType,
          waMessageId,
          payloadJson: payloadJson as Prisma.InputJsonValue,
        },
      });
      return true;
    } catch (err: any) {
      if (err?.code === 'P2002') {
        return false;
      }
      throw err;
    }
  }

  private extractMessageText(msg: any): string {
    if (msg?.text?.body) return String(msg.text.body);
    if (msg?.button?.text) return String(msg.button.text);
    if (msg?.interactive?.button_reply?.title) {
      return String(msg.interactive.button_reply.title);
    }
    if (msg?.interactive?.list_reply?.title) {
      return String(msg.interactive.list_reply.title);
    }
    return `[${msg?.type || 'unknown'} message]`;
  }

  private async findMatchingContextForPhone(
    fromPhone: string,
    contextWaMessageId?: string,
    scopedAccount?: { organizationId: string; businessId: string } | null,
  ) {
    if (contextWaMessageId) {
      const byContextReminder = await this.prisma.paymentReminder.findFirst({
        where: {
          externalMessageId: contextWaMessageId,
          ...(scopedAccount
            ? {
                organizationId: scopedAccount.organizationId,
                invoice: { businessId: scopedAccount.businessId },
              }
            : {}),
        },
        include: { invoice: true, customer: true },
      });
      if (byContextReminder) {
        return {
          organizationId: byContextReminder.organizationId,
          businessId: byContextReminder.invoice?.businessId || scopedAccount?.businessId || null,
          customer: byContextReminder.customer,
          invoice: byContextReminder.invoice,
          reminder: byContextReminder,
        };
      }
    }

    const digits = fromPhone.replace(/\D/g, '');
    const last10 = digits.slice(-10);
    if (!last10) {
      return {
        organizationId: scopedAccount?.organizationId || null,
        businessId: scopedAccount?.businessId || null,
        customer: null,
        invoice: null,
        reminder: null,
      };
    }

    const customer = await this.prisma.customer.findFirst({
      where: {
        deletedAt: null,
        ...(scopedAccount
          ? {
              organizationId: scopedAccount.organizationId,
              businessId: scopedAccount.businessId,
            }
          : {}),
        OR: [
          { phone: fromPhone },
          { phone: digits },
          { phone: last10 },
          { phone: `+${digits}` },
          { phone: { endsWith: last10 } },
        ],
      },
      orderBy: { updatedAt: 'desc' },
    });

    if (!customer) {
      return {
        organizationId: scopedAccount?.organizationId || null,
        businessId: scopedAccount?.businessId || null,
        customer: null,
        invoice: null,
        reminder: null,
      };
    }

    const reminder = await this.prisma.paymentReminder.findFirst({
      where: {
        organizationId: customer.organizationId,
        customerId: customer.id,
        channel: 'WHATSAPP',
      },
      orderBy: { createdAt: 'desc' },
      include: { invoice: true },
    });

    const invoice =
      reminder?.invoice ||
      (await this.prisma.invoice.findFirst({
        where: {
          organizationId: customer.organizationId,
          businessId: customer.businessId,
          customerId: customer.id,
          status: { notIn: [InvoiceStatus.PAID, InvoiceStatus.CANCELLED] },
        },
        orderBy: { createdAt: 'desc' },
      }));

    return {
      organizationId: customer.organizationId,
      businessId: customer.businessId,
      customer,
      invoice,
      reminder,
    };
  }

  private buildNotificationForReply(
    replyClass: ReplyClass,
    invoiceNumber: string | undefined,
    customerName: string,
    safeReply: string,
    needsHumanReview: boolean,
  ): { type: string; title: string; message: string } {
    const invLabel = invoiceNumber ? `Invoice #${invoiceNumber}` : 'Customer Invoice';
    const preview = safeReply.slice(0, 120);

    switch (replyClass) {
      case ReplyClass.OPT_OUT:
        return {
          type: 'WHATSAPP_CUSTOMER_OPT_OUT',
          title: `Opt-Out Processed for ${customerName}`,
          message: `${customerName} opted out via WhatsApp: "${preview}". All automated reminders stopped.`,
        };
      case ReplyClass.DISPUTE:
        return {
          type: 'PAYMENT_DISPUTE_ALERT',
          title: `Payment Dispute on ${invLabel}`,
          message: `${customerName} replied via WhatsApp: "${preview}". Auto-reminders paused.`,
        };
      case ReplyClass.CLAIMS_PAID:
        return {
          type: 'PAYMENT_CLAIM_VERIFICATION_NEEDED',
          title: `Verify Payment Claim on ${invLabel}`,
          message: `${customerName} claims payment via WhatsApp: "${preview}". Invoice remains UNPAID until verified.`,
        };
      case ReplyClass.PARTIAL_PAYMENT:
        return {
          type: 'PARTIAL_PAYMENT_INTENT',
          title: `Partial Payment Update on ${invLabel}`,
          message: `${customerName} indicated a partial payment: "${preview}".`,
        };
      case ReplyClass.PAYMENT_LINK_REQUESTED:
        return {
          type: 'PAYMENT_LINK_REQUESTED',
          title: `Payment Link Requested on ${invLabel}`,
          message: `${customerName} requested a payment link: "${preview}".`,
        };
      case ReplyClass.PROMISE_TO_PAY:
        return {
          type: 'PAYMENT_PROMISE_RECEIVED',
          title: `Payment Promise on ${invLabel}`,
          message: `${customerName} promised payment via WhatsApp: "${preview}".`,
        };
      case ReplyClass.NEED_TIME:
        return {
          type: 'PAYMENT_EXTENSION_REQUESTED',
          title: `More Time Requested on ${invLabel}`,
          message: `${customerName} asked for more time via WhatsApp: "${preview}".`,
        };
      default:
        return {
          type: needsHumanReview ? 'WHATSAPP_HUMAN_REVIEW_REQUIRED' : 'WHATSAPP_CUSTOMER_REPLY',
          title: needsHumanReview
            ? `Review Customer Reply from ${customerName}`
            : `WhatsApp Reply from ${customerName}`,
          message: `${customerName} (${invLabel}) replied: "${preview}".`,
        };
    }
  }

  async handleIncomingWebhook(rawBody: string, signatureHeader?: string) {
    let payload: any;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      this.verifyWebhookSignature(rawBody, signatureHeader);
      throw new BadRequestException('Invalid JSON webhook payload');
    }

    const firstEntry = Array.isArray(payload?.entry) ? payload.entry[0] : null;
    const firstChangeVal = firstEntry?.changes?.[0]?.value;
    const incomingPhoneNumberId = firstChangeVal?.metadata?.phone_number_id
      ? String(firstChangeVal.metadata.phone_number_id)
      : null;
    const incomingWabaId = firstEntry?.id ? String(firstEntry.id) : null;

    let matchedAccount: {
      id: string;
      organizationId: string;
      businessId: string;
      encryptedAppSecret: string | null;
    } | null = null;

    if (
      (incomingPhoneNumberId || incomingWabaId) &&
      typeof this.prisma?.whatsappAccount?.findFirst === 'function'
    ) {
      matchedAccount = await this.prisma
        .withFounderContext((tx) =>
          tx.whatsappAccount.findFirst({
            where: {
              status: { not: 'DISCONNECTED' },
              OR: [
                ...(incomingPhoneNumberId ? [{ phoneNumberId: incomingPhoneNumberId }] : []),
                ...(incomingWabaId ? [{ wabaId: incomingWabaId }] : []),
              ],
            },
            select: {
              id: true,
              organizationId: true,
              businessId: true,
              encryptedAppSecret: true,
            },
          }),
        )
        .catch(() => null);
    }

    const overrideSecret = matchedAccount?.encryptedAppSecret
      ? decryptSecret(matchedAccount.encryptedAppSecret)
      : null;
    this.verifyWebhookSignature(rawBody, signatureHeader, overrideSecret);

    if (matchedAccount) {
      await this.prisma
        .withFounderContext((tx) =>
          tx.whatsappAccount.update({
            where: { id: matchedAccount!.id },
            data: { lastWebhookAt: new Date() },
          }),
        )
        .catch(() => {});
    }

    let processedMessages = 0;
    let processedStatuses = 0;
    let deduplicated = 0;

    const entries = Array.isArray(payload?.entry) ? payload.entry : [];
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value || {};
        const metadataPhone =
          value?.metadata?.display_phone_number ||
          value?.metadata?.phone_number_id ||
          null;

        const messages = Array.isArray(value?.messages) ? value.messages : [];
        for (const msg of messages) {
          const waMessageId =
            typeof msg?.id === 'string' && msg.id.trim()
              ? msg.id.trim()
              : `hash_${crypto.createHash('sha256').update(JSON.stringify(msg)).digest('hex')}`;

          const claimed = await this.tryClaimEvent(
            `msg:${waMessageId}`,
            'MESSAGE',
            waMessageId,
            msg,
          );
          if (!claimed) {
            deduplicated += 1;
            continue;
          }

          const fromPhone = String(msg?.from || '');
          const bodyText = this.extractMessageText(msg);
          const contextId = msg?.context?.id ? String(msg.context.id) : undefined;
          const match = await this.prisma.withFounderContext(() =>
            this.findMatchingContextForPhone(
              fromPhone,
              contextId,
              matchedAccount
                ? {
                    organizationId: matchedAccount.organizationId,
                    businessId: matchedAccount.businessId,
                  }
                : null,
            ),
          );

          const classified = await this.classifyReplyText(
            bodyText,
            match.customer?.name,
          );

          let scheduledFollowUpJob: {
            organizationId: string;
            invoiceId: string;
            reminderId: string;
            invoiceNumber: string;
            delayMs: number;
          } | null = null;

          const persistInbound = async (tx: Prisma.TransactionClient) => {
            await tx.whatsappMessage.create({
              data: {
                organizationId: match.organizationId,
                customerId: match.customer?.id || null,
                invoiceId: match.invoice?.id || null,
                reminderId: match.reminder?.id || null,
                waMessageId,
                direction: 'INBOUND',
                fromPhone,
                toPhone: metadataPhone ? String(metadataPhone) : null,
                messageType: String(msg?.type || 'text'),
                bodyText: classified.safeReply,
                status: 'RECEIVED',
                replyClass: classified.replyClass,
                rawPayloadJson: msg as Prisma.InputJsonValue,
              },
            });

            if (match.reminder) {
              await tx.paymentReminder.update({
                where: { id: match.reminder.id },
                data: {
                  replyText: classified.safeReply,
                  replyClass: classified.replyClass,
                  replyConfidence: classified.confidence,
                  needsHumanReview: classified.needsHumanReview,
                  promiseDate: classified.promiseDate,
                  aiAction: classified.aiAction,
                },
              });
            }

            const isExplicitOptOut =
              classified.replyClass === ReplyClass.OPT_OUT ||
              /^(stop|unsubscribe|opt\s*out)$/i.test(classified.safeReply);

            if (match.customer && isExplicitOptOut) {
              await tx.customer.update({
                where: { id: match.customer.id },
                data: { whatsappOptIn: false, whatsappOptOutAt: new Date() },
              });
              await tx.paymentReminder.updateMany({
                where: {
                  organizationId: match.organizationId!,
                  customerId: match.customer.id,
                  status: { in: ['SCHEDULED', 'AWAITING_OWNER_APPROVAL', 'DRAFT'] },
                },
                data: {
                  status: 'CANCELLED',
                  deliveryStatus: 'OPTED_OUT_CANCELLED',
                  cancelledAt: new Date(),
                  errorMessage: 'Cancelled immediately upon customer WhatsApp opt-out.',
                },
              });
            }

            // NEVER automatically mark invoice PAID on CLAIMS_PAID.
            if (classified.replyClass === ReplyClass.DISPUTE && match.invoice) {
              await tx.invoice.update({
                where: { id: match.invoice.id },
                data: {
                  status: InvoiceStatus.DISPUTED,
                  remindersPaused: true,
                },
              });
              await tx.paymentReminder.updateMany({
                where: {
                  organizationId: match.organizationId!,
                  invoiceId: match.invoice.id,
                  status: { in: ['SCHEDULED', 'AWAITING_OWNER_APPROVAL', 'DRAFT'] },
                },
                data: {
                  status: 'CANCELLED',
                  deliveryStatus: 'DISPUTE_CANCELLED',
                  cancelledAt: new Date(),
                  errorMessage: 'Paused & cancelled due to customer invoice dispute.',
                },
              });
            }

            // Stage a follow-up reminder automatically on promise_to_pay / need_more_time
            if (
              match.organizationId &&
              match.invoice &&
              match.customer?.whatsappOptIn !== false &&
              !isExplicitOptOut &&
              classified.promiseDate &&
              (classified.replyClass === ReplyClass.PROMISE_TO_PAY ||
                classified.replyClass === ReplyClass.NEED_TIME) &&
              match.invoice.status !== InvoiceStatus.PAID &&
              match.invoice.status !== InvoiceStatus.DISPUTED &&
              match.invoice.status !== InvoiceStatus.CANCELLED &&
              !match.invoice.remindersPaused
            ) {
              const balance = fromPaise(
                Math.max(0, toPaise(match.invoice.amount) - toPaise(match.invoice.paidAmount)),
              );
              if (balance > 0) {
                const rule = await tx.automationRule.findFirst({
                  where: {
                    organizationId: match.organizationId,
                    triggerType: 'OVERDUE_PAYMENT_RECOVERY',
                  },
                });
                const autoApproved = rule ? !rule.requiresApproval && rule.isEnabled : false;
                const delayMs = Math.max(
                  0,
                  Math.min(
                    14 * 24 * 3600 * 1000,
                    classified.promiseDate.getTime() - Date.now(),
                  ),
                );
                const followUp = await tx.paymentReminder.create({
                  data: {
                    organizationId: match.organizationId,
                    businessId: match.invoice.businessId,
                    invoiceId: match.invoice.id,
                    customerId: match.customer?.id || null,
                    channel: 'WHATSAPP',
                    templateName: this.readEnv().templateName,
                    scheduleRule: 'AI_PROMISE_FOLLOWUP',
                    messageBody: `Namaste ${match.customer?.name || 'Customer'}, friendly follow-up for Invoice #${match.invoice.invoiceNumber} (Balance: ₹${balance.toLocaleString('en-IN')}) per your promised date ${classified.promiseDate.toISOString().slice(0, 10)}.`,
                    scheduledFor: classified.promiseDate,
                    ownerApproved: autoApproved,
                    status: autoApproved ? 'SCHEDULED' : 'AWAITING_OWNER_APPROVAL',
                    deliveryStatus: autoApproved ? 'SCHEDULED' : 'AWAITING_OWNER_APPROVAL',
                    aiAction: `ai_followup:${classified.category}`,
                  },
                });
                if (autoApproved) {
                  scheduledFollowUpJob = {
                    organizationId: match.organizationId,
                    invoiceId: match.invoice.id,
                    reminderId: followUp.id,
                    invoiceNumber: match.invoice.invoiceNumber,
                    delayMs,
                  };
                }
              }
            }

            if (match.organizationId) {
              const notif = this.buildNotificationForReply(
                classified.replyClass,
                match.invoice?.invoiceNumber,
                match.customer?.name || fromPhone || 'Customer',
                classified.safeReply,
                classified.needsHumanReview,
              );
              await tx.notification.create({
                data: {
                  organizationId: match.organizationId,
                  type: notif.type,
                  title: notif.title,
                  message: notif.message,
                  actionUrl: '/dashboard/payment-recovery',
                },
              });
            }
          };

          if (match.organizationId) {
            await this.prisma.withTenantContext(match.organizationId, false, persistInbound);
          } else {
            await this.prisma.withFounderContext(persistInbound);
          }

          if (
            this.queueService &&
            match.organizationId &&
            (classified.replyClass === ReplyClass.OPT_OUT ||
              classified.replyClass === ReplyClass.DISPUTE)
          ) {
            await this.queueService.removePendingJobsWhere(
              'payment-recovery',
              (job) =>
                Boolean(
                  job.data?.organizationId === match.organizationId &&
                    ((match.invoice && job.data?.invoiceId === match.invoice.id) ||
                      (match.customer && job.data?.customerId === match.customer.id)),
                ),
            );
          }

          if (this.queueService && scheduledFollowUpJob) {
            const sj = scheduledFollowUpJob as {
              organizationId: string;
              invoiceId: string;
              reminderId: string;
              invoiceNumber: string;
              delayMs: number;
            };
            await this.queueService.enqueueIdempotent({
              queueName: 'payment-recovery',
              jobName: 'dispatch-overdue-reminder',
              idempotencyKey: `recovery__${sj.organizationId}__${sj.invoiceId}__promise_${sj.reminderId}`,
              delayMs: sj.delayMs,
              attempts: 4,
              backoffDelayMs: 2000,
              data: {
                organizationId: sj.organizationId,
                invoiceId: sj.invoiceId,
                reminderId: sj.reminderId,
                invoiceNumber: sj.invoiceNumber,
                cycleKey: `promise_${sj.reminderId}`,
              },
            });
          }

          if (match.organizationId) {
            await this.auditService.log({
              organizationId: match.organizationId,
              actorRole: 'WHATSAPP_WEBHOOK',
              action: 'WHATSAPP_INBOUND_REPLY',
              entityType: match.invoice ? 'Invoice' : 'WhatsappMessage',
              entityId: match.invoice?.id || waMessageId,
              afterJson: {
                fromPhone,
                waMessageId,
                category: classified.category,
                replyClass: classified.replyClass,
                confidence: classified.confidence,
                aiAction: classified.aiAction,
                invoiceStatusUnchangedOnClaimsPaid:
                  classified.replyClass === ReplyClass.CLAIMS_PAID,
              },
            });
          }

          processedMessages += 1;
        }

        const statuses = Array.isArray(value?.statuses) ? value.statuses : [];
        for (const st of statuses) {
          const waId = typeof st?.id === 'string' ? st.id.trim() : '';
          const rawStatus = String(st?.status || '').toLowerCase();
          if (!waId || !rawStatus) continue;

          const eventKey = `status:${waId}:${rawStatus}:${st?.timestamp || ''}`;
          const claimed = await this.tryClaimEvent(eventKey, 'STATUS', waId, st);
          if (!claimed) {
            deduplicated += 1;
            continue;
          }

          const mappedStatus =
            rawStatus === 'read'
              ? 'READ'
              : rawStatus === 'delivered'
                ? 'DELIVERED'
                : rawStatus === 'failed'
                  ? 'FAILED'
                  : 'SENT';

          const errorMsg =
            Array.isArray(st?.errors) && st.errors.length > 0
              ? `${st.errors[0]?.code ? `[${st.errors[0].code}] ` : ''}${st.errors[0]?.message || st.errors[0]?.title || 'WhatsApp delivery failed'}`
              : null;

          const now = new Date();
          const statusScope = matchedAccount
            ? { organizationId: matchedAccount.organizationId }
            : {};

          const applyStatus = async (tx: Prisma.TransactionClient) => {
            await tx.paymentReminder.updateMany({
              where: { ...statusScope, externalMessageId: waId },
              data: {
                status: mappedStatus,
                deliveryStatus: mappedStatus,
                errorMessage: mappedStatus === 'FAILED' ? errorMsg : null,
                deliveredAt:
                  mappedStatus === 'DELIVERED' || mappedStatus === 'READ'
                    ? now
                    : undefined,
                readAt: mappedStatus === 'READ' ? now : undefined,
              },
            });

            await tx.whatsappMessage.updateMany({
              where: { ...statusScope, waMessageId: waId },
              data: {
                status: mappedStatus,
                errorMessage: mappedStatus === 'FAILED' ? errorMsg : null,
              },
            });
          };

          if (matchedAccount) {
            await this.prisma.withTenantContext(
              matchedAccount.organizationId,
              false,
              applyStatus,
            );
          } else {
            await this.prisma.withFounderContext(applyStatus);
          }

          processedStatuses += 1;
        }
      }
    }

    return {
      received: true,
      processedMessages,
      processedStatuses,
      deduplicated,
    };
  }

  async listMessages(organizationId: string, invoiceId?: string) {
    return this.prisma.whatsappMessage.findMany({
      where: {
        organizationId,
        ...(invoiceId ? { invoiceId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async sendInvoiceDocument(
    input: SendWhatsAppInvoiceInput,
  ): Promise<SendWhatsAppInvoiceResult> {
    const normalized = this.validateAndNormalizeIndianMobile(input.toPhoneRaw);
    if (!normalized) {
      throw new BadRequestException(
        'Please enter a valid 10-digit Indian mobile number starting with 6-9 for WhatsApp sharing',
      );
    }

    const creds = await this.resolveCredentials(input.businessId);
    const configured = Boolean(creds.accessToken && creds.phoneNumberId);
    const formattedTotal = `₹${Number(input.grandTotal || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
    const formattedDate = new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(input.saleDate);

    const safeCustomer = (input.customerName || 'Customer').trim().slice(0, 80);
    const itemsPreview = input.itemsSummary.slice(0, 6).join('\n');
    const extraCount =
      input.itemsSummary.length > 6
        ? `\n+ ${input.itemsSummary.length - 6} more item(s)`
        : '';

    const shareText = [
      `Hello ${safeCustomer},`,
      `Thank you for shopping with *${input.storeName}*!`,
      ``,
      `*Invoice #:* ${input.invoiceNumber}`,
      `*Date:* ${formattedDate}`,
      `*Payment:* ${input.paymentMode}`,
      ``,
      itemsPreview ? `*Items:*\n${itemsPreview}${extraCount}\n` : '',
      `*Grand Total:* ${formattedTotal}`,
      input.storePhone ? `*Store Contact:* ${input.storePhone}` : null,
      ``,
      `Please find your PDF invoice attached.`,
    ]
      .filter((line) => line !== null && line !== '')
      .join('\n');

    const whatsappDirectLink = `https://wa.me/${normalized.e164Digits}?text=${encodeURIComponent(shareText)}`;

    if (!configured) {
      const missing: string[] = [];
      if (!creds.accessToken) missing.push('WHATSAPP_ACCESS_TOKEN');
      if (!creds.phoneNumberId) missing.push('WHATSAPP_PHONE_NUMBER_ID');
      return {
        providerConfigured: false,
        configurationPending: true,
        sent: false,
        mode: 'configuration-pending',
        status: 'CONFIGURATION_PENDING',
        externalMessageId: null,
        deliveryError: `Meta WhatsApp Cloud API credentials are not configured (${missing.join(', ')}). Download and attach the PDF via WhatsApp directly.`,
        recipientPhone: normalized.e164Digits,
        formattedPhone: normalized.formattedPlus91,
        shareText,
        whatsappDirectLink,
      };
    }

    const graphVersion = this.getGraphVersion();
    try {
      const formData = new FormData();
      formData.append('messaging_product', 'whatsapp');
      formData.append(
        'file',
        new Blob([new Uint8Array(input.pdfBuffer)], { type: 'application/pdf' }),
        input.filename,
      );

      const { resp: mediaResp, json: mediaJson } = await this.fetchMetaWithRetry(
        `https://graph.facebook.com/${graphVersion}/${creds.phoneNumberId}/media`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${creds.accessToken}` },
          body: formData as any,
        },
        1,
      );
      const mediaId = typeof mediaJson?.id === 'string' ? mediaJson.id.trim() : '';

      if (!mediaResp.ok || !mediaId) {
        const errMsg =
          mediaJson?.error?.message ||
          `WhatsApp media upload failed (HTTP ${mediaResp.status})`;
        await this.prisma.whatsappMessage.create({
          data: {
            organizationId: input.organizationId,
            customerId: input.customerId || null,
            invoiceId: input.invoiceId || null,
            direction: 'OUTBOUND',
            toPhone: normalized.e164Digits,
            messageType: 'document',
            bodyText: shareText.slice(0, 1000),
            status: 'FAILED',
            errorMessage: errMsg,
            rawPayloadJson: mediaJson as Prisma.InputJsonValue,
          },
        });
        return {
          providerConfigured: true,
          configurationPending: false,
          sent: false,
          mode: 'live-error',
          status: 'FAILED',
          externalMessageId: null,
          deliveryError: errMsg,
          recipientPhone: normalized.e164Digits,
          formattedPhone: normalized.formattedPlus91,
          shareText,
          whatsappDirectLink,
        };
      }

      const { resp: msgResp, json: msgJson } = await this.fetchMetaWithRetry(
        `https://graph.facebook.com/${graphVersion}/${creds.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${creds.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: normalized.e164Digits,
            type: 'document',
            document: {
              id: mediaId,
              filename: input.filename,
              caption: `${input.storeName} Invoice #${input.invoiceNumber} (${formattedTotal})`,
            },
          }),
        },
        1,
      );
      const messageId =
        typeof msgJson?.messages?.[0]?.id === 'string' && msgJson.messages[0].id.trim()
          ? msgJson.messages[0].id.trim()
          : null;

      if (!msgResp.ok || !messageId) {
        const errMsg =
          msgJson?.error?.message ||
          `WhatsApp document send failed (HTTP ${msgResp.status})`;
        await this.prisma.whatsappMessage.create({
          data: {
            organizationId: input.organizationId,
            customerId: input.customerId || null,
            invoiceId: input.invoiceId || null,
            direction: 'OUTBOUND',
            toPhone: normalized.e164Digits,
            messageType: 'document',
            bodyText: shareText.slice(0, 1000),
            status: 'FAILED',
            errorMessage: errMsg,
            rawPayloadJson: msgJson as Prisma.InputJsonValue,
          },
        });
        return {
          providerConfigured: true,
          configurationPending: false,
          sent: false,
          mode: 'live-error',
          status: 'FAILED',
          externalMessageId: null,
          deliveryError: errMsg,
          recipientPhone: normalized.e164Digits,
          formattedPhone: normalized.formattedPlus91,
          shareText,
          whatsappDirectLink,
        };
      }

      await this.prisma.whatsappMessage.create({
        data: {
          organizationId: input.organizationId,
          customerId: input.customerId || null,
          invoiceId: input.invoiceId || null,
          waMessageId: messageId,
          direction: 'OUTBOUND',
          toPhone: normalized.e164Digits,
          messageType: 'document',
          bodyText: shareText.slice(0, 1000),
          status: 'SENT',
          rawPayloadJson: msgJson as Prisma.InputJsonValue,
        },
      });

      return {
        providerConfigured: true,
        configurationPending: false,
        sent: true,
        mode: 'live',
        status: 'SENT',
        externalMessageId: messageId,
        deliveryError: null,
        recipientPhone: normalized.e164Digits,
        formattedPhone: normalized.formattedPlus91,
        shareText,
        whatsappDirectLink,
      };
    } catch (err: any) {
      const errMsg = err?.message || 'Network error calling WhatsApp Cloud API';
      this.logger.warn(`WhatsApp invoice send failed: ${errMsg}`);
      return {
        providerConfigured: true,
        configurationPending: false,
        sent: false,
        mode: 'live-error',
        status: 'FAILED',
        externalMessageId: null,
        deliveryError: errMsg,
        recipientPhone: normalized.e164Digits,
        formattedPhone: normalized.formattedPlus91,
        shareText,
        whatsappDirectLink,
      };
    }
  }

  // ===== Multi-Tenant Business WhatsApp Connection Management =====

  private ensureOwnerOrAdmin(user: RequestUser): string {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    const allowed =
      user.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN ||
      user.tenantRole === TenantRole.BUSINESS_OWNER ||
      user.tenantRole === TenantRole.BUSINESS_ADMIN;
    if (!allowed) {
      throw new ForbiddenException(
        'Only Business Owner or Business Admin can configure WhatsApp Cloud API accounts',
      );
    }
    return user.organizationId;
  }

  async listBusinessWhatsappAccounts(user: RequestUser) {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    const scopedBusinessId =
      user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId
        ? user.assignedBusinessId
        : undefined;

    const businesses = await this.prisma.business.findMany({
      where: {
        organizationId: user.organizationId,
        deletedAt: null,
        ...(scopedBusinessId ? { id: scopedBusinessId } : {}),
      },
      include: { whatsappAccount: true },
      orderBy: { createdAt: 'asc' },
    });

    const envStatus = this.getConfigStatus();
    return {
      envFallbackStatus: envStatus,
      accounts: businesses.map((biz) => {
        const wa = biz.whatsappAccount;
        return {
          businessId: biz.id,
          businessName: biz.name,
          connected: Boolean(wa && wa.status === 'CONNECTED' && wa.encryptedAccessToken),
          status: wa?.status || 'DISCONNECTED',
          connectionMode: wa?.connectionMode || 'MANUAL',
          metaAppId: wa?.metaAppId || null,
          wabaIdPreview: wa?.wabaId ? `...${wa.wabaId.slice(-4)}` : null,
          phoneNumberIdPreview: wa?.phoneNumberId
            ? `...${wa.phoneNumberId.slice(-4)}`
            : null,
          displayPhoneNumber: wa?.displayPhoneNumber || null,
          verifiedName: wa?.verifiedName || null,
          hasAccessToken: Boolean(wa?.encryptedAccessToken),
          hasAppSecret: Boolean(wa?.encryptedAppSecret),
          hasWebhookVerifyToken: Boolean(wa?.encryptedWebhookVerifyToken),
          defaultTemplateName: wa?.defaultTemplateName || envStatus.templateName,
          defaultTemplateLang: wa?.defaultTemplateLang || envStatus.templateLanguage,
          lastVerifiedAt: wa?.lastVerifiedAt || null,
          lastWebhookAt: wa?.lastWebhookAt || null,
          lastError: wa?.lastError || null,
        };
      }),
    };
  }

  async connectBusinessWhatsappAccount(
    user: RequestUser,
    businessId: string,
    dto: {
      connectionMode?: 'MANUAL' | 'EMBEDDED_SIGNUP';
      metaAppId?: string;
      wabaId: string;
      phoneNumberId: string;
      accessToken: string;
      appSecret?: string;
      webhookVerifyToken?: string;
      displayPhoneNumber?: string;
      defaultTemplateName?: string;
      defaultTemplateLang?: string;
      skipLiveVerify?: boolean;
    },
  ) {
    const orgId = this.ensureOwnerOrAdmin(user);
    assertAssignedBusinessAccess(user, businessId);

    const business = await this.prisma.business.findFirst({
      where: { id: businessId, organizationId: orgId, deletedAt: null },
    });
    if (!business) throw new NotFoundException('Business not found in organization');

    if (!dto.wabaId?.trim() || !dto.phoneNumberId?.trim() || !dto.accessToken?.trim()) {
      throw new BadRequestException(
        'wabaId, phoneNumberId, and accessToken are required',
      );
    }

    let status: 'CONNECTED' | 'PENDING_VERIFICATION' | 'ERROR' = 'PENDING_VERIFICATION';
    let verifiedName: string | null = null;
    let displayPhoneNumber = dto.displayPhoneNumber?.trim() || null;
    let lastVerifiedAt: Date | null = null;
    let lastError: string | null = null;

    if (!dto.skipLiveVerify) {
      const graphVersion = this.getGraphVersion();
      try {
        const resp = await fetch(
          `https://graph.facebook.com/${graphVersion}/${dto.phoneNumberId.trim()}?fields=display_phone_number,verified_name,quality_rating`,
          {
            headers: { Authorization: `Bearer ${dto.accessToken.trim()}` },
            signal: AbortSignal.timeout(6000),
          },
        );
        const body: any = await resp.json().catch(() => ({}));
        if (resp.ok && body?.id) {
          status = 'CONNECTED';
          displayPhoneNumber = body.display_phone_number || displayPhoneNumber;
          verifiedName = body.verified_name || null;
          lastVerifiedAt = new Date();
        } else {
          status = 'ERROR';
          lastError =
            body?.error?.message ||
            `Meta Graph phone verification failed (HTTP ${resp.status})`;
        }
      } catch (err: any) {
        status = 'ERROR';
        lastError = err?.message || 'Unable to verify credentials against Meta Graph API';
      }
    } else {
      status = 'CONNECTED';
      lastVerifiedAt = new Date();
    }

    const account = await this.prisma.whatsappAccount.upsert({
      where: { businessId },
      create: {
        organizationId: orgId,
        businessId,
        connectionMode: dto.connectionMode === 'EMBEDDED_SIGNUP' ? 'EMBEDDED_SIGNUP' : 'MANUAL',
        status,
        metaAppId: dto.metaAppId?.trim() || null,
        wabaId: dto.wabaId.trim(),
        phoneNumberId: dto.phoneNumberId.trim(),
        displayPhoneNumber,
        verifiedName,
        encryptedAccessToken: encryptSecret(dto.accessToken.trim()),
        encryptedAppSecret: dto.appSecret?.trim()
          ? encryptSecret(dto.appSecret.trim())
          : null,
        encryptedWebhookVerifyToken: dto.webhookVerifyToken?.trim()
          ? encryptSecret(dto.webhookVerifyToken.trim())
          : null,
        defaultTemplateName: dto.defaultTemplateName?.trim() || 'payment_reminder_v1',
        defaultTemplateLang: dto.defaultTemplateLang?.trim() || 'en_US',
        lastVerifiedAt,
        lastError,
      },
      update: {
        connectionMode: dto.connectionMode === 'EMBEDDED_SIGNUP' ? 'EMBEDDED_SIGNUP' : 'MANUAL',
        status,
        metaAppId: dto.metaAppId?.trim() || null,
        wabaId: dto.wabaId.trim(),
        phoneNumberId: dto.phoneNumberId.trim(),
        displayPhoneNumber,
        verifiedName,
        encryptedAccessToken: encryptSecret(dto.accessToken.trim()),
        encryptedAppSecret: dto.appSecret?.trim()
          ? encryptSecret(dto.appSecret.trim())
          : null,
        encryptedWebhookVerifyToken: dto.webhookVerifyToken?.trim()
          ? encryptSecret(dto.webhookVerifyToken.trim())
          : null,
        defaultTemplateName: dto.defaultTemplateName?.trim() || 'payment_reminder_v1',
        defaultTemplateLang: dto.defaultTemplateLang?.trim() || 'en_US',
        lastVerifiedAt,
        lastError,
      },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'WHATSAPP_ACCOUNT_CONNECTED',
      entityType: 'WhatsappAccount',
      entityId: account.id,
      afterJson: {
        businessId,
        status: account.status,
        wabaIdPreview: `...${account.wabaId?.slice(-4) || ''}`,
        phoneNumberIdPreview: `...${account.phoneNumberId?.slice(-4) || ''}`,
      },
    });

    return {
      businessId,
      status: account.status,
      connected: account.status === 'CONNECTED',
      displayPhoneNumber: account.displayPhoneNumber,
      verifiedName: account.verifiedName,
      lastVerifiedAt: account.lastVerifiedAt,
      lastError: account.lastError,
    };
  }

  async exchangeEmbeddedSignup(
    user: RequestUser,
    businessId: string,
    dto: { code: string; wabaId?: string; phoneNumberId?: string },
  ) {
    this.ensureOwnerOrAdmin(user);
    assertAssignedBusinessAccess(user, businessId);

    const metaAppId = process.env.WHATSAPP_META_APP_ID?.trim();
    const metaAppSecret = process.env.WHATSAPP_META_APP_SECRET?.trim();
    if (!metaAppId || !metaAppSecret) {
      throw new ServiceUnavailableException({
        code: 'META_EMBEDDED_SIGNUP_NOT_CONFIGURED',
        message:
          'Meta Embedded Signup requires WHATSAPP_META_APP_ID, WHATSAPP_META_APP_SECRET, and approved Tech Provider / Embedded Signup permissions in Meta Developers Console. Use manual WABA credential connection in the meantime.',
      });
    }

    if (!dto.code?.trim()) {
      throw new BadRequestException('OAuth authorization code from Meta Embedded Signup is required');
    }

    const graphVersion = this.getGraphVersion();
    const tokenResp = await fetch(
      `https://graph.facebook.com/${graphVersion}/oauth/access_token?client_id=${encodeURIComponent(
        metaAppId,
      )}&client_secret=${encodeURIComponent(metaAppSecret)}&code=${encodeURIComponent(
        dto.code.trim(),
      )}`,
      { signal: AbortSignal.timeout(8000) },
    );
    const tokenJson: any = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenJson?.access_token) {
      throw new BadRequestException(
        tokenJson?.error?.message || 'Meta Embedded Signup token exchange failed',
      );
    }

    if (!dto.wabaId || !dto.phoneNumberId) {
      throw new BadRequestException(
        'wabaId and phoneNumberId from Meta Embedded Signup session are required',
      );
    }

    return this.connectBusinessWhatsappAccount(user, businessId, {
      connectionMode: 'EMBEDDED_SIGNUP',
      metaAppId,
      wabaId: dto.wabaId,
      phoneNumberId: dto.phoneNumberId,
      accessToken: tokenJson.access_token,
      appSecret: metaAppSecret,
    });
  }

  async listBusinessTemplates(user: RequestUser, businessId: string) {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    assertAssignedBusinessAccess(user, businessId);
    const business = await this.prisma.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId, deletedAt: null },
    });
    if (!business) throw new NotFoundException('Business not found in organization');

    const creds = await this.resolveCredentials(businessId);
    if (!creds.accessToken || !creds.businessAccountId) {
      return {
        configured: false,
        mode: 'configuration-pending',
        templates: [],
        recommendedTemplate: {
          name: creds.templateName,
          language: creds.templateLanguage,
          category: 'UTILITY',
          sampleBody:
            'Namaste {{1}}, gentle reminder from {{2}} for Invoice #{{3}} of {{4}} due on {{5}}. Pay securely via {{6}}.',
        },
      };
    }

    const graphVersion = this.getGraphVersion();
    try {
      const resp = await fetch(
        `https://graph.facebook.com/${graphVersion}/${creds.businessAccountId}/message_templates?limit=25`,
        {
          headers: { Authorization: `Bearer ${creds.accessToken}` },
          signal: AbortSignal.timeout(6000),
        },
      );
      const data: any = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          configured: true,
          mode: 'live-error',
          error: data?.error?.message || `HTTP ${resp.status}`,
          templates: [],
        };
      }
      return {
        configured: true,
        mode: 'live',
        templates: Array.isArray(data?.data) ? data.data : [],
      };
    } catch (err: any) {
      return {
        configured: true,
        mode: 'live-error',
        error: err?.message || 'Failed to fetch Meta message templates',
        templates: [],
      };
    }
  }

  async sendBusinessTestMessage(
    user: RequestUser,
    businessId: string,
    dto: { toPhone: string; testMessage?: string },
  ) {
    const orgId = this.ensureOwnerOrAdmin(user);
    assertAssignedBusinessAccess(user, businessId);

    const business = await this.prisma.business.findFirst({
      where: { id: businessId, organizationId: orgId, deletedAt: null },
    });
    if (!business) throw new NotFoundException('Business not found in organization');

    const normalized = this.validateAndNormalizeIndianMobile(dto.toPhone);
    const toPhone = normalized?.e164Digits || this.normalizePhone(dto.toPhone);
    if (!toPhone) {
      throw new BadRequestException('Valid recipient WhatsApp phone number is required');
    }

    return this.sendPaymentReminderTemplate({
      organizationId: orgId,
      businessId,
      invoiceId: 'test',
      customerName: 'Authorized Test Recipient',
      businessName: business.name,
      invoiceNumber: 'TEST-CHECK',
      pendingAmount: 100,
      dueDate: new Date(),
      toPhoneRaw: toPhone,
      messageBody:
        dto.testMessage?.trim() ||
        `ShopGen AI WhatsApp connection test from ${business.name}.`,
    });
  }

  async disconnectBusinessWhatsappAccount(user: RequestUser, businessId: string) {
    const orgId = this.ensureOwnerOrAdmin(user);
    assertAssignedBusinessAccess(user, businessId);

    const existing = await this.prisma.whatsappAccount.findFirst({
      where: { businessId, organizationId: orgId },
    });
    if (!existing) {
      return { disconnected: true, businessId };
    }

    await this.prisma.whatsappAccount.update({
      where: { id: existing.id },
      data: {
        status: 'DISCONNECTED',
        encryptedAccessToken: null,
        encryptedAppSecret: null,
        encryptedWebhookVerifyToken: null,
        lastError: null,
      },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'WHATSAPP_ACCOUNT_DISCONNECTED',
      entityType: 'WhatsappAccount',
      entityId: existing.id,
      afterJson: { businessId },
    });

    return { disconnected: true, businessId };
  }
}
