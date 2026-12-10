import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import * as crypto from 'crypto';
import * as nodemailer from 'nodemailer';
import { Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { AuditService } from '../audit/audit.service';
import { buildBrandedNotificationEmail } from './email-templates';

export const EMAIL_DELIVERY_QUEUE = 'email-delivery';

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  template?: string;
  organizationId?: string | null;
  userId?: string | null;
  replyTo?: string | null;
  skipSuppressionCheck?: boolean;
  metadata?: Record<string, any>;
}

export interface SendEmailResult {
  sent: boolean;
  queued?: boolean;
  logId?: string;
  provider: string;
  status: string;
  providerMessageId?: string | null;
  suppressed?: boolean;
  error?: string;
}

@Injectable()
export class EmailService implements OnModuleInit {
  private readonly logger = new Logger(EmailService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
    private readonly auditService: AuditService,
  ) {}

  onModuleInit() {
    if (!this.queueService.isRedisConfigured()) return;

    this.queueService.registerWorker(EMAIL_DELIVERY_QUEUE, async (job: Job) => {
      if (job.name === 'send-transactional-email') {
        const { logId, payload } = job.data || {};
        if (!payload?.to) return { skipped: true };
        const result = await this.deliverNow(payload, logId, job.attemptsMade + 1);
        if (!result.sent && result.status === 'FAILED') {
          throw new Error(result.error || 'Email delivery failed');
        }
        return result;
      }
      return { ignored: true };
    });
  }

  getTransportConfig() {
    const providerExplicit = (process.env.EMAIL_PROVIDER?.trim() || '').toLowerCase();
    const providerKey =
      process.env.EMAIL_PROVIDER_KEY?.trim() ||
      process.env.RESEND_API_KEY?.trim() ||
      process.env.BREVO_API_KEY?.trim() ||
      '';
    const emailFrom = process.env.EMAIL_FROM?.trim() || '';
    const emailFromName = process.env.EMAIL_FROM_NAME?.trim() || 'ShopGen AI';
    const smtpUser = process.env.SMTP_USER?.trim() || '';
    const smtpPass = process.env.SMTP_PASS?.trim() || '';
    const inferredGmailHost =
      !process.env.SMTP_HOST?.trim() && smtpUser.endsWith('@gmail.com') && smtpPass
        ? 'smtp.gmail.com'
        : '';
    const smtpHost = process.env.SMTP_HOST?.trim() || inferredGmailHost;
    const defaultPort = inferredGmailHost ? 465 : 587;
    const smtpPort = Number(process.env.SMTP_PORT || defaultPort) || defaultPort;
    const smtpSecure =
      process.env.SMTP_SECURE === 'true' || smtpPort === 465 || Boolean(inferredGmailHost);

    let provider: 'resend' | 'brevo' | 'smtp' | 'unconfigured' = 'unconfigured';
    if (providerExplicit === 'brevo' && providerKey && emailFrom) {
      provider = 'brevo';
    } else if (
      (providerExplicit === 'resend' || providerKey.startsWith('re_')) &&
      providerKey &&
      emailFrom
    ) {
      provider = 'resend';
    } else if (smtpHost && emailFrom) {
      provider = 'smtp';
    } else if (providerExplicit === 'smtp' && smtpHost && emailFrom) {
      provider = 'smtp';
    }

    const configured = provider !== 'unconfigured';
    const missingEnvVars: string[] = [];
    if (!emailFrom) missingEnvVars.push('EMAIL_FROM');
    if (!configured && !providerKey && !smtpHost) {
      missingEnvVars.push('EMAIL_PROVIDER_KEY (Resend/Brevo) or SMTP_HOST');
    }

    return {
      configured,
      provider,
      emailFrom,
      emailFromName,
      formattedFrom: emailFrom ? `${emailFromName} <${emailFrom}>` : '',
      providerKey,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPass,
      smtpSecure,
      webhookSecretConfigured: Boolean(
        process.env.EMAIL_WEBHOOK_SECRET?.trim() ||
          process.env.RESEND_WEBHOOK_SECRET?.trim(),
      ),
      missingEnvVars,
    };
  }

  async resolveOrgSenderSettings(organizationId?: string | null): Promise<{
    replyTo: string | null;
    customDomain: string | null;
    customFromName: string | null;
    domainVerified: boolean;
  }> {
    if (!organizationId) {
      return { replyTo: null, customDomain: null, customFromName: null, domainVerified: false };
    }
    try {
      const setting = await this.prisma.platformSetting.findUnique({
        where: { key: `EMAIL_DOMAIN:${organizationId}` },
      });
      const val = (setting?.valueJson as any) || {};
      return {
        replyTo: typeof val.replyTo === 'string' && val.replyTo.includes('@') ? val.replyTo : null,
        customDomain: typeof val.customDomain === 'string' ? val.customDomain : null,
        customFromName: typeof val.customFromName === 'string' ? val.customFromName : null,
        domainVerified: Boolean(val.domainVerified),
      };
    } catch {
      return { replyTo: null, customDomain: null, customFromName: null, domainVerified: false };
    }
  }

  async getBusinessEmailSettings(organizationId: string) {
    const orgSetting = await this.resolveOrgSenderSettings(organizationId);
    const transport = this.getTransportConfig();
    return {
      ...orgSetting,
      platformConfigured: transport.configured,
      platformProvider: transport.provider,
      verifiedSender: transport.emailFrom || null,
    };
  }

  async updateBusinessEmailSettings(
    organizationId: string,
    actorId: string,
    actorRole: string,
    dto: { replyTo?: string; customDomain?: string; customFromName?: string },
  ) {
    const replyTo = dto.replyTo?.trim() || null;
    if (replyTo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo)) {
      throw new BadRequestException('Invalid replyTo email address');
    }
    const customDomain = dto.customDomain?.trim().toLowerCase() || null;
    if (customDomain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(customDomain)) {
      throw new BadRequestException('Invalid custom domain format');
    }
    const customFromName = dto.customFromName?.trim().slice(0, 80) || null;

    const existing = await this.resolveOrgSenderSettings(organizationId);
    const domainChanged = customDomain && customDomain !== existing.customDomain;

    await this.prisma.platformSetting.upsert({
      where: { key: `EMAIL_DOMAIN:${organizationId}` },
      update: {
        valueJson: {
          replyTo,
          customDomain,
          customFromName,
          domainVerified: domainChanged ? false : existing.domainVerified,
          updatedBy: actorId,
        },
      },
      create: {
        key: `EMAIL_DOMAIN:${organizationId}`,
        valueJson: {
          replyTo,
          customDomain,
          customFromName,
          domainVerified: false,
          updatedBy: actorId,
        },
      },
    });

    await this.auditService.log({
      organizationId,
      actorId,
      actorRole,
      action: 'EMAIL_DOMAIN_SETTINGS_UPDATED',
      entityType: 'PlatformSetting',
      entityId: `EMAIL_DOMAIN:${organizationId}`,
      afterJson: { replyTo, customDomain, customFromName },
    });

    return this.getBusinessEmailSettings(organizationId);
  }

  private async isSuppressedRecipient(email: string): Promise<{
    suppressed: boolean;
    reason?: string;
  }> {
    const norm = email.trim().toLowerCase();
    try {
      const priorBounce = await this.prisma.emailDeliveryLog.findFirst({
        where: {
          recipientEmail: norm,
          status: { in: ['BOUNCED', 'COMPLAINED'] },
        },
        orderBy: { createdAt: 'desc' },
        select: { status: true, bounceReason: true },
      });
      if (priorBounce) {
        return {
          suppressed: true,
          reason: `Recipient previously ${priorBounce.status}: ${priorBounce.bounceReason || 'hard bounce'}`,
        };
      }
    } catch {
      // Safe fail-open for suppression check if DB unavailable in unit mock
    }
    return { suppressed: false };
  }

  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    const recipient = input.to.trim().toLowerCase();
    if (!input.skipSuppressionCheck) {
      const sup = await this.isSuppressedRecipient(recipient);
      if (sup.suppressed) {
        const log = await this.createLogSafe({
          organizationId: input.organizationId || null,
          userId: input.userId || null,
          recipientEmail: recipient,
          provider: 'suppression-guard',
          template: input.template || 'TRANSACTIONAL',
          subject: input.subject,
          status: 'SUPPRESSED_BOUNCED',
          lastError: sup.reason,
          metadataJson: input.metadata || {},
        });
        return {
          sent: false,
          suppressed: true,
          logId: log?.id,
          provider: 'suppression-guard',
          status: 'SUPPRESSED_BOUNCED',
          error: sup.reason,
        };
      }
    }

    return this.deliverNow({ ...input, to: recipient }, undefined, 1);
  }

  async enqueueEmail(
    input: SendEmailInput & { idempotencyKey?: string },
  ): Promise<SendEmailResult> {
    const recipient = input.to.trim().toLowerCase();
    const transport = this.getTransportConfig();

    if (!transport.configured) {
      return this.sendEmail({ ...input, to: recipient });
    }

    if (!input.skipSuppressionCheck) {
      const sup = await this.isSuppressedRecipient(recipient);
      if (sup.suppressed) {
        return this.sendEmail({ ...input, to: recipient });
      }
    }

    const log = await this.createLogSafe({
      organizationId: input.organizationId || null,
      userId: input.userId || null,
      recipientEmail: recipient,
      senderEmail: transport.emailFrom || null,
      replyTo: input.replyTo || null,
      provider: transport.provider,
      template: input.template || 'TRANSACTIONAL',
      subject: input.subject,
      status: 'QUEUED',
      metadataJson: input.metadata || {},
    });

    if (this.queueService.isRedisConfigured()) {
      const enq = await this.queueService.enqueueIdempotent({
        queueName: EMAIL_DELIVERY_QUEUE,
        jobName: 'send-transactional-email',
        idempotencyKey:
          input.idempotencyKey ||
          `email-${log?.id || crypto.randomUUID()}`,
        data: {
          logId: log?.id || null,
          payload: { ...input, to: recipient },
        },
        attempts: 3,
        backoffDelayMs: 4000,
      });
      if (enq.queued || enq.deduplicated) {
        return {
          sent: false,
          queued: true,
          logId: log?.id,
          provider: transport.provider,
          status: 'QUEUED',
        };
      }
    }

    return this.deliverNow({ ...input, to: recipient }, log?.id, 1);
  }

  private async deliverNow(
    input: SendEmailInput,
    existingLogId?: string,
    attemptNum = 1,
  ): Promise<SendEmailResult> {
    const cfg = this.getTransportConfig();
    const orgSettings = await this.resolveOrgSenderSettings(input.organizationId);
    const replyTo = input.replyTo || orgSettings.replyTo || undefined;

    if (!cfg.configured) {
      const log = await this.upsertLogSafe(existingLogId, {
        organizationId: input.organizationId || null,
        userId: input.userId || null,
        recipientEmail: input.to.trim().toLowerCase(),
        senderEmail: cfg.emailFrom || null,
        replyTo: replyTo || null,
        provider: 'unconfigured',
        template: input.template || 'TRANSACTIONAL',
        subject: input.subject,
        status: 'CONFIG_PENDING',
        attempts: attemptNum,
        lastError: `Missing configuration: ${cfg.missingEnvVars.join(', ')}`,
        metadataJson: input.metadata || {},
      });

      return {
        sent: false,
        logId: log?.id,
        provider: 'unconfigured',
        status: 'CONFIG_PENDING',
        error: `Email provider not configured (${cfg.missingEnvVars.join(', ')})`,
      };
    }

    const fromDisplay = orgSettings.customFromName
      ? `${orgSettings.customFromName} <${cfg.emailFrom}>`
      : cfg.formattedFrom;

    try {
      let providerMessageId: string | null = null;

      if (cfg.provider === 'resend') {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.providerKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromDisplay,
            to: [input.to],
            ...(replyTo ? { reply_to: replyTo } : {}),
            subject: input.subject,
            html: input.html,
            text: input.text,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.message || data?.error || `Resend HTTP ${res.status}`);
        }
        providerMessageId = data?.id ? String(data.id) : null;
      } else if (cfg.provider === 'brevo') {
        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': cfg.providerKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            sender: {
              name: orgSettings.customFromName || cfg.emailFromName,
              email: cfg.emailFrom,
            },
            to: [{ email: input.to }],
            ...(replyTo ? { replyTo: { email: replyTo } } : {}),
            subject: input.subject,
            htmlContent: input.html,
            textContent: input.text,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass) {
            const fallbackTransporter = nodemailer.createTransport({
              host: cfg.smtpHost,
              port: cfg.smtpPort,
              secure: cfg.smtpSecure,
              auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
            });
            const info = await fallbackTransporter.sendMail({
              from: fromDisplay,
              to: input.to,
              ...(replyTo ? { replyTo } : {}),
              subject: input.subject,
              html: input.html,
              text: input.text,
            });
            providerMessageId = info?.messageId ? String(info.messageId) : null;
          } else {
            throw new Error(data?.message || `Brevo HTTP ${res.status}`);
          }
        } else {
          providerMessageId = data?.messageId ? String(data.messageId) : null;
        }
      } else {
        // SMTP transport (Amazon SES SMTP, Brevo SMTP, custom domain SMTP)
        const transporter = nodemailer.createTransport({
          host: cfg.smtpHost,
          port: cfg.smtpPort,
          secure: cfg.smtpSecure,
          ...(cfg.smtpUser
            ? { auth: { user: cfg.smtpUser, pass: cfg.smtpPass } }
            : {}),
        });
        const info = await transporter.sendMail({
          from: fromDisplay,
          to: input.to,
          ...(replyTo ? { replyTo } : {}),
          subject: input.subject,
          html: input.html,
          text: input.text,
        });
        providerMessageId = info?.messageId ? String(info.messageId) : null;
      }

      const log = await this.upsertLogSafe(existingLogId, {
        organizationId: input.organizationId || null,
        userId: input.userId || null,
        recipientEmail: input.to.trim().toLowerCase(),
        senderEmail: cfg.emailFrom,
        replyTo: replyTo || null,
        provider: cfg.provider,
        template: input.template || 'TRANSACTIONAL',
        subject: input.subject,
        status: 'SENT',
        providerMessageId,
        attempts: attemptNum,
        lastError: null,
        sentAt: new Date(),
        metadataJson: input.metadata || {},
      });

      this.logger.log(
        JSON.stringify({
          event: 'transactional_email_sent',
          provider: cfg.provider,
          template: input.template || 'TRANSACTIONAL',
          logId: log?.id || null,
          providerMessageId,
        }),
      );

      return {
        sent: true,
        logId: log?.id,
        provider: cfg.provider,
        status: 'SENT',
        providerMessageId,
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message.slice(0, 300) : 'Email delivery failed';
      const log = await this.upsertLogSafe(existingLogId, {
        organizationId: input.organizationId || null,
        userId: input.userId || null,
        recipientEmail: input.to.trim().toLowerCase(),
        senderEmail: cfg.emailFrom,
        replyTo: replyTo || null,
        provider: cfg.provider,
        template: input.template || 'TRANSACTIONAL',
        subject: input.subject,
        status: 'FAILED',
        attempts: attemptNum,
        lastError: msg,
        metadataJson: input.metadata || {},
      });

      this.logger.warn(
        JSON.stringify({
          event: 'transactional_email_failed',
          provider: cfg.provider,
          template: input.template || 'TRANSACTIONAL',
          attempt: attemptNum,
          error: msg,
        }),
      );

      return {
        sent: false,
        logId: log?.id,
        provider: cfg.provider,
        status: 'FAILED',
        error: msg,
      };
    }
  }

  async sendBrandedNotificationEmail(input: {
    to: string;
    subject: string;
    title: string;
    bodyText: string;
    ctaLabel?: string;
    ctaUrl?: string;
    template?: string;
    organizationId?: string | null;
    userId?: string | null;
  }) {
    const rendered = buildBrandedNotificationEmail({
      title: input.title,
      bodyText: input.bodyText,
      ctaLabel: input.ctaLabel,
      ctaUrl: input.ctaUrl,
    });
    return this.sendEmail({
      to: input.to,
      subject: input.subject || rendered.subject,
      html: rendered.html,
      text: rendered.text,
      template: input.template || 'NOTIFICATION',
      organizationId: input.organizationId,
      userId: input.userId,
    });
  }

  async processWebhook(
    provider: string,
    rawBody: string,
    signatureHeader: string | undefined,
    payload: any,
  ) {
    const secret =
      process.env.EMAIL_WEBHOOK_SECRET?.trim() ||
      process.env.RESEND_WEBHOOK_SECRET?.trim();
    if (!secret && process.env.NODE_ENV === 'production') {
      throw new ForbiddenException('Email webhook signature verification secret is required in production');
    }
    if (secret) {
      if (!signatureHeader) {
        throw new ForbiddenException('Missing email webhook signature');
      }
      const expectedHex = crypto
        .createHmac('sha256', secret)
        .update(rawBody || JSON.stringify(payload || {}))
        .digest('hex');
      const sigNormalized = signatureHeader.replace(/^sha256=/i, '').trim();
      const a = Buffer.from(sigNormalized);
      const b = Buffer.from(expectedHex);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        throw new ForbiddenException('Invalid email webhook signature');
      }
    }

    const rawType = String(
      payload?.type || payload?.event || payload?.eventType || '',
    ).toLowerCase();
    const msgId =
      payload?.data?.email_id ||
      payload?.data?.messageId ||
      payload?.['message-id'] ||
      payload?.providerMessageId ||
      null;
    const recipientEmail = (
      payload?.data?.to?.[0] ||
      payload?.email ||
      payload?.recipientEmail ||
      ''
    )
      .toString()
      .trim()
      .toLowerCase();
    const reason =
      payload?.data?.bounce?.message ||
      payload?.reason ||
      payload?.bounceReason ||
      null;

    let nextStatus: 'DELIVERED' | 'BOUNCED' | 'COMPLAINED' | null = null;
    if (rawType.includes('deliver')) nextStatus = 'DELIVERED';
    else if (rawType.includes('bounce')) nextStatus = 'BOUNCED';
    else if (rawType.includes('complain') || rawType.includes('spam')) {
      nextStatus = 'COMPLAINED';
    }

    if (!nextStatus) {
      return { processed: true, ignored: true, event: rawType || 'unknown' };
    }

    let matched = 0;
    if (msgId) {
      const upd = await this.prisma.emailDeliveryLog.updateMany({
        where: { providerMessageId: String(msgId) },
        data: {
          status: nextStatus,
          ...(nextStatus === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
          ...(nextStatus === 'BOUNCED' || nextStatus === 'COMPLAINED'
            ? { bouncedAt: new Date(), bounceReason: reason ? String(reason).slice(0, 300) : rawType }
            : {}),
        },
      });
      matched = upd.count;
    }

    if (matched === 0 && recipientEmail) {
      const latest = await this.prisma.emailDeliveryLog.findFirst({
        where: { recipientEmail },
        orderBy: { createdAt: 'desc' },
      });
      if (latest) {
        await this.prisma.emailDeliveryLog.update({
          where: { id: latest.id },
          data: {
            status: nextStatus,
            ...(nextStatus === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
            ...(nextStatus === 'BOUNCED' || nextStatus === 'COMPLAINED'
              ? { bouncedAt: new Date(), bounceReason: reason ? String(reason).slice(0, 300) : rawType }
              : {}),
          },
        });
        matched = 1;
      }
    }

    return {
      processed: true,
      provider,
      event: rawType,
      status: nextStatus,
      updatedLogs: matched,
    };
  }

  async listOrgLogs(organizationId: string, limit = 50) {
    return this.prisma.emailDeliveryLog.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(100, Math.max(1, limit)),
    });
  }

  async listFounderLogs(filters?: { status?: string; search?: string; limit?: number }) {
    const where: any = {};
    if (filters?.status) where.status = filters.status;
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      where.OR = [
        { recipientEmail: { contains: q, mode: 'insensitive' } },
        { subject: { contains: q, mode: 'insensitive' } },
        { template: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [logs, grouped] = await Promise.all([
      this.prisma.emailDeliveryLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: Math.min(150, Math.max(1, filters?.limit || 50)),
      }),
      this.prisma.emailDeliveryLog.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
    ]);

    return {
      logs,
      countsByStatus: Object.fromEntries(grouped.map((g) => [g.status, g._count._all])),
    };
  }

  private async createLogSafe(data: any) {
    try {
      return await this.prisma.emailDeliveryLog.create({
        data: {
          id: crypto.randomUUID(),
          ...data,
        },
      });
    } catch {
      return null;
    }
  }

  private async upsertLogSafe(existingId: string | undefined, data: any) {
    if (!existingId) return this.createLogSafe(data);
    try {
      return await this.prisma.emailDeliveryLog.update({
        where: { id: existingId },
        data: {
          status: data.status,
          providerMessageId: data.providerMessageId ?? undefined,
          attempts: data.attempts,
          lastError: data.lastError ?? undefined,
          sentAt: data.sentAt ?? undefined,
        },
      });
    } catch {
      return this.createLogSafe(data);
    }
  }
}
