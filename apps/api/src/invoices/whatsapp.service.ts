import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { InvoiceStatus, Prisma, ReplyClass } from '@prisma/client';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

export interface WhatsAppConfigStatus {
  provider: 'META_WHATSAPP_CLOUD_API';
  mode: 'live' | 'configuration-pending';
  configured: boolean;
  configurationPending: boolean;
  webhookConfigured: boolean;
  templateName: string;
  templateLanguage: string;
  phoneNumberIdPreview: string | null;
  businessAccountIdPreview: string | null;
  missingCredentials: string[];
  missingWebhookConfig: string[];
}

export interface SendWhatsAppReminderInput {
  organizationId: string;
  invoiceId: string;
  customerId?: string | null;
  reminderId?: string | null;
  toPhoneRaw?: string | null;
  customerName: string;
  invoiceNumber: string;
  pendingAmount: number;
  dueDate: Date;
  messageBody: string;
}

export interface SendWhatsAppReminderResult {
  providerConfigured: boolean;
  configurationPending: boolean;
  sent: boolean;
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

const VALID_REPLY_CLASSES = new Set<string>([
  ReplyClass.PROMISE_TO_PAY,
  ReplyClass.CLAIMS_PAID,
  ReplyClass.DISPUTE,
  ReplyClass.NEED_TIME,
  ReplyClass.OTHER,
]);

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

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

    return {
      accessToken,
      phoneNumberId,
      businessAccountId,
      webhookVerifyToken,
      appSecret,
      templateName,
      templateLanguage,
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

    return {
      provider: 'META_WHATSAPP_CLOUD_API',
      mode: configured ? 'live' : 'configuration-pending',
      configured,
      configurationPending: !configured,
      webhookConfigured,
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
    } else if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
      tenDigits = digits.slice(1);
    } else if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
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
      .replace(/ignore\s+(all\s+)?previous\s+instructions/gi, '[FILTERED]')
      .replace(/system\s+prompt/gi, '[FILTERED]')
      .trim()
      .slice(0, 4000);
  }

  async classifyReplyText(
    replyText: string,
    customerName?: string,
  ): Promise<{
    safeReply: string;
    replyClass: ReplyClass;
    aiAction: string;
    promiseDate: Date | null;
  }> {
    const safeReply = this.sanitizeText(replyText);
    const lower = safeReply.toLowerCase();

    let replyClass: ReplyClass = ReplyClass.OTHER;
    let aiAction = 'flag_for_human';
    let promiseDate: Date | null = null;

    const aiUrl = process.env.AI_SERVICE_URL?.trim();
    let usedRemoteAi = false;
    if (aiUrl) {
      try {
        const resp = await fetch(`${aiUrl}/ai/classify-reply`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(2500),
          body: JSON.stringify({
            replyText: safeReply,
            customerName,
          }),
        });
        if (resp.ok) {
          const parsed = await resp.json();
          if (parsed?.replyClass && VALID_REPLY_CLASSES.has(parsed.replyClass)) {
            replyClass = parsed.replyClass as ReplyClass;
            aiAction = parsed.aiAction || aiAction;
            promiseDate = parsed.promiseDate
              ? new Date(parsed.promiseDate)
              : null;
            usedRemoteAi = true;
          }
        }
      } catch {
        usedRemoteAi = false;
      }
    }

    if (!usedRemoteAi) {
      if (
        /dispute|kharab|damaged|wrong|nahi\s*dunga|galat|defective|issue|broken|complaint/i.test(
          lower,
        )
      ) {
        replyClass = ReplyClass.DISPUTE;
        aiAction = 'pause_reminders_alert_owner';
      } else if (
        /already\s*paid|paid\s*already|pay\s*kar\s*diya|bhej\s*diya|kar\s*diya|utr|receipt|payment\s*done|done\s*payment|transferred|\bpaid\b/i.test(
          lower,
        )
      ) {
        replyClass = ReplyClass.CLAIMS_PAID;
        aiAction = 'request_payment_confirmation';
      } else if (
        /kal|tomorrow|shaam|evening|aaj|today|promise|will\s*pay|de\s*dunga|bhej\s*dunga|by\s*\d+|monday|tuesday|wednesday|thursday|friday|saturday|sunday/i.test(
          lower,
        )
      ) {
        replyClass = ReplyClass.PROMISE_TO_PAY;
        aiAction = 'schedule_followup';
        promiseDate = new Date(
          Date.now() +
            (lower.includes('kal') || lower.includes('tomorrow') ? 1 : 0) *
              86400000,
        );
      } else if (
        /next\s*week|need\s*(more\s*)?time|baad|delay|extension|wait|thoda\s*waqt|hafta|mahine/i.test(
          lower,
        )
      ) {
        replyClass = ReplyClass.NEED_TIME;
        aiAction = 'schedule_7_day_reminder';
        promiseDate = new Date(Date.now() + 7 * 86400000);
      }
    }

    return { safeReply, replyClass, aiAction, promiseDate };
  }

  async sendPaymentReminderTemplate(
    input: SendWhatsAppReminderInput,
  ): Promise<SendWhatsAppReminderResult> {
    const env = this.readEnv();
    const config = this.getConfigStatus();
    const toPhone = this.normalizePhone(input.toPhoneRaw);

    const whatsappDirectLink = toPhone
      ? `https://wa.me/${toPhone}?text=${encodeURIComponent(input.messageBody)}`
      : null;

    if (!config.configured) {
      return {
        providerConfigured: false,
        configurationPending: true,
        sent: false,
        mode: 'configuration-pending',
        status: 'CONFIGURATION_PENDING',
        deliveryStatus: 'CONFIGURATION_PENDING',
        externalMessageId: null,
        deliveryError: `Meta WhatsApp Cloud API is in configuration-pending mode. Missing: ${config.missingCredentials.join(', ')}`,
        templateName: env.templateName,
        templateLanguage: env.templateLanguage,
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
      name: env.templateName,
      language: { code: env.templateLanguage },
    };

    if (env.templateName !== 'hello_world') {
      templatePayload.components = [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: (input.customerName || 'Customer').slice(0, 60) },
            { type: 'text', text: (input.invoiceNumber || 'N/A').slice(0, 40) },
            { type: 'text', text: formattedAmount },
            { type: 'text', text: formattedDueDate },
          ],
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

    let resp: Response;
    let waJson: any = {};
    try {
      resp = await fetch(
        `https://graph.facebook.com/v21.0/${env.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.accessToken}`,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(10000),
          body: JSON.stringify(requestBody),
        },
      );
      waJson = await resp.json().catch(() => ({}));
    } catch (err: any) {
      const deliveryError = err?.message || 'Network error calling Meta WhatsApp Cloud API';
      this.logger.warn(`WhatsApp Cloud API network error: ${deliveryError}`);
      return {
        providerConfigured: true,
        configurationPending: false,
        sent: false,
        mode: 'live-error',
        status: 'FAILED',
        deliveryStatus: 'FAILED',
        externalMessageId: null,
        deliveryError,
        templateName: env.templateName,
        templateLanguage: env.templateLanguage,
        recipientPhone: toPhone,
        whatsappDirectLink,
      };
    }

    const messageId =
      typeof waJson?.messages?.[0]?.id === 'string' && waJson.messages[0].id.trim()
        ? waJson.messages[0].id.trim()
        : null;

    if (!resp.ok || !messageId) {
      const errorCode = waJson?.error?.code ? `[${waJson.error.code}] ` : '';
      const deliveryError =
        `${errorCode}${waJson?.error?.message || `Meta WhatsApp API error (HTTP ${resp.status})`}`.trim();
      this.logger.warn(`WhatsApp Cloud API failed response: ${deliveryError}`);
      return {
        providerConfigured: true,
        configurationPending: false,
        sent: false,
        mode: 'live-error',
        status: 'FAILED',
        deliveryStatus: 'FAILED',
        externalMessageId: null,
        deliveryError,
        templateName: env.templateName,
        templateLanguage: env.templateLanguage,
        recipientPhone: toPhone,
        whatsappDirectLink,
        rawResponse: waJson,
      };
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
      templateName: env.templateName,
      templateLanguage: env.templateLanguage,
      recipientPhone: toPhone,
      whatsappDirectLink,
      rawResponse: waJson,
    };
  }

  verifyWebhookChallenge(
    mode?: string,
    token?: string,
    challenge?: string,
  ): string {
    const { webhookVerifyToken } = this.readEnv();
    if (!webhookVerifyToken) {
      throw new ServiceUnavailableException(
        'WHATSAPP_WEBHOOK_VERIFY_TOKEN is not configured',
      );
    }

    const expectedBuf = Buffer.from(webhookVerifyToken, 'utf8');
    const suppliedBuf = Buffer.from(token || '', 'utf8');
    const tokensMatch =
      expectedBuf.length === suppliedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, suppliedBuf);

    if (mode !== 'subscribe' || !tokensMatch || !challenge) {
      throw new ForbiddenException('Invalid Meta webhook verification parameters');
    }

    return challenge;
  }

  verifyWebhookSignature(rawBody: string, signatureHeader?: string): void {
    const { appSecret } = this.readEnv();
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
  ) {
    if (contextWaMessageId) {
      const byContextReminder = await this.prisma.paymentReminder.findFirst({
        where: { externalMessageId: contextWaMessageId },
        include: { invoice: true, customer: true },
      });
      if (byContextReminder) {
        return {
          organizationId: byContextReminder.organizationId,
          customer: byContextReminder.customer,
          invoice: byContextReminder.invoice,
          reminder: byContextReminder,
        };
      }
    }

    const digits = fromPhone.replace(/\D/g, '');
    const last10 = digits.slice(-10);
    if (!last10) {
      return { organizationId: null, customer: null, invoice: null, reminder: null };
    }

    const customer = await this.prisma.customer.findFirst({
      where: {
        deletedAt: null,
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
      return { organizationId: null, customer: null, invoice: null, reminder: null };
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
          customerId: customer.id,
          status: { not: InvoiceStatus.PAID },
        },
        orderBy: { createdAt: 'desc' },
      }));

    return {
      organizationId: customer.organizationId,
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
  ): { type: string; title: string; message: string } {
    const invLabel = invoiceNumber ? `Invoice #${invoiceNumber}` : 'Customer Invoice';
    const preview = safeReply.slice(0, 120);

    switch (replyClass) {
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
          message: `${customerName} claims payment via WhatsApp: "${preview}". Invoice remains UNPAID until payment is verified.`,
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
          type: 'WHATSAPP_CUSTOMER_REPLY',
          title: `WhatsApp Reply from ${customerName}`,
          message: `${customerName} (${invLabel}) replied: "${preview}".`,
        };
    }
  }

  async handleIncomingWebhook(rawBody: string, signatureHeader?: string) {
    this.verifyWebhookSignature(rawBody, signatureHeader);

    let payload: any;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      throw new BadRequestException('Invalid JSON webhook payload');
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
          const match = await this.findMatchingContextForPhone(fromPhone, contextId);

          const classified = await this.classifyReplyText(
            bodyText,
            match.customer?.name,
          );

          await this.prisma.$transaction(async (tx) => {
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
                  promiseDate: classified.promiseDate,
                  aiAction: classified.aiAction,
                },
              });
            }

            if (match.customer && /^(stop|unsubscribe|opt\s*out)$/i.test(classified.safeReply)) {
              await tx.customer.update({
                where: { id: match.customer.id },
                data: { whatsappOptIn: false },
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
            }

            if (match.organizationId) {
              const notif = this.buildNotificationForReply(
                classified.replyClass,
                match.invoice?.invoiceNumber,
                match.customer?.name || fromPhone || 'Customer',
                classified.safeReply,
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
          });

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
                replyClass: classified.replyClass,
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
          await this.prisma.paymentReminder.updateMany({
            where: { externalMessageId: waId },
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

          await this.prisma.whatsappMessage.updateMany({
            where: { waMessageId: waId },
            data: {
              status: mappedStatus,
              errorMessage: mappedStatus === 'FAILED' ? errorMsg : null,
            },
          });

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

    const config = this.getConfigStatus();
    const env = this.readEnv();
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
    const extraCount = input.itemsSummary.length > 6 ? `\n+ ${input.itemsSummary.length - 6} more item(s)` : '';

    const shareText = [
      `Hello ${safeCustomer},`,
      `Thank you for shopping with *${input.storeName}*!`,
      ``,
      `*Invoice #:* ${input.invoiceNumber}`,
      `*Date:* ${formattedDate}`,
      `*Payment:* ${input.paymentMode}`,
      ``,
      `*Items:*`,
      `${itemsPreview}${extraCount}`,
      ``,
      `*Grand Total:* ${formattedTotal}`,
      input.storePhone ? `*Store Contact:* ${input.storePhone}` : null,
      ``,
      `Please find your PDF invoice attached.`,
    ]
      .filter((line) => line !== null)
      .join('\n');

    const whatsappDirectLink = `https://wa.me/${normalized.e164Digits}?text=${encodeURIComponent(shareText)}`;

    if (!config.configured) {
      return {
        providerConfigured: false,
        configurationPending: true,
        sent: false,
        mode: 'configuration-pending',
        status: 'CONFIGURATION_PENDING',
        externalMessageId: null,
        deliveryError: `Meta WhatsApp Cloud API credentials are not configured (${config.missingCredentials.join(', ')}). Download and attach the PDF via WhatsApp directly.`,
        recipientPhone: normalized.e164Digits,
        formattedPhone: normalized.formattedPlus91,
        shareText,
        whatsappDirectLink,
      };
    }

    try {
      // 1. Upload generated PDF invoice to WhatsApp Cloud Media API
      const formData = new FormData();
      formData.append('messaging_product', 'whatsapp');
      formData.append(
        'file',
        new Blob([new Uint8Array(input.pdfBuffer)], { type: 'application/pdf' }),
        input.filename,
      );

      const mediaResp = await fetch(
        `https://graph.facebook.com/v21.0/${env.phoneNumberId}/media`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.accessToken}`,
          },
          signal: AbortSignal.timeout(12000),
          body: formData as any,
        },
      );
      const mediaJson: any = await mediaResp.json().catch(() => ({}));
      const mediaId = typeof mediaJson?.id === 'string' ? mediaJson.id.trim() : '';

      if (!mediaResp.ok || !mediaId) {
        const errMsg =
          mediaJson?.error?.message ||
          `WhatsApp media upload failed (HTTP ${mediaResp.status})`;
        await this.prisma.whatsappMessage.create({
          data: {
            organizationId: input.organizationId,
            customerId: input.customerId || null,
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

      // 2. Send PDF Document message bound to uploaded mediaId
      const msgResp = await fetch(
        `https://graph.facebook.com/v21.0/${env.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.accessToken}`,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(12000),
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
      );
      const msgJson: any = await msgResp.json().catch(() => ({}));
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
}
