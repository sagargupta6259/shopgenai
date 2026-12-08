import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { GlobalRole, InvoiceStatus, Prisma, ReplyClass, TenantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.module';
import { RequestUser } from '../auth/auth.types';
import { fromPaise, toPaise } from '../common/money.util';
import { WhatsappService } from './whatsapp.service';

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly storageService: StorageService,
    private readonly whatsappService: WhatsappService,
  ) {}

  private ensureOrg(user: RequestUser): string {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    return user.organizationId;
  }

  private ensureOwnerOrAdminApproval(user: RequestUser): void {
    const canApprove =
      user.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN ||
      user.tenantRole === TenantRole.BUSINESS_OWNER ||
      user.tenantRole === TenantRole.BUSINESS_ADMIN;
    if (!canApprove) {
      throw new ForbiddenException(
        'Owner approval (BUSINESS_OWNER or BUSINESS_ADMIN) is required before sending reminders',
      );
    }
  }

  private sanitizePromptText(input: string): string {
    return this.whatsappService.sanitizeText(input);
  }

  private deterministicExtract(rawText: string) {
    const safe = this.sanitizePromptText(rawText);
    const invMatch = safe.match(/(?:invoice|inv|bill)\s*(?:no|number|#|:)?\s*[:#-]?\s*([A-Z0-9\-\/]{3,24})/i);
    const amtMatch = safe.match(/(?:total|amount|grand\s*total|balance\s*due|₹|rs\.?|inr)\s*[:\-]?\s*₹?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
    const custMatch = safe.match(/(?:bill\s*to|customer|party|m\/s|to)\s*[:\-]?\s*([A-Za-z0-9 &.,'-]{3,60})/i);
    const dateMatch = safe.match(/(?:due\s*date|due\s*on|payment\s*due)\s*[:\-]?\s*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})/i);

    const invoiceNumber = invMatch?.[1]?.trim() || `INV-${Date.now().toString().slice(-6)}`;
    const amount = amtMatch ? Number(amtMatch[1].replace(/,/g, '')) || 0 : 0;
    const customerName = custMatch?.[1]?.trim() || 'Unknown Customer';
    const dueDate = dateMatch?.[1]
      ? dateMatch[1].includes('/')
        ? dateMatch[1].split('/').reverse().join('-')
        : dateMatch[1]
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const signals = [invMatch, amtMatch && amount > 0, custMatch, dateMatch].filter(Boolean).length;
    const confidenceScore = Number((45 + signals * 13).toFixed(2));

    return {
      customerName,
      invoiceNumber,
      amount,
      dueDate,
      confidenceScore,
      needsOwnerConfirmation: true,
      lowConfidenceFlag: confidenceScore < 75,
      rawTextPreview: safe.slice(0, 800),
    };
  }

  async extractAndStageInvoice(
    user: RequestUser,
    file?: Express.Multer.File,
    rawText?: string,
  ) {
    const orgId = this.ensureOrg(user);
    let fileUrl: string | null = null;
    let textToParse = rawText || '';

    if (file) {
      const saved = await this.storageService.saveFile('invoices', file.originalname, file.buffer, {
        organizationId: orgId,
        uploadedById: user.id,
        mimeType: file.mimetype,
      });
      fileUrl = saved.url;
      if (!textToParse) {
        textToParse = file.buffer.toString('utf8');
      }
    }

    let extracted: any = null;
    let extractionEngine: 'python-ai' | 'deterministic-fallback' = 'deterministic-fallback';
    let aiFallbackReason: string | null = null;
    const aiUrl = process.env.AI_SERVICE_URL?.trim();
    if (aiUrl) {
      try {
        const form = new FormData();
        if (file) {
          form.append('file', new Blob([new Uint8Array(file.buffer)]), file.originalname);
        }
        if (textToParse) form.append('raw_text', textToParse);
        const resp = await fetch(`${aiUrl.replace(/\/$/, '')}/ocr/extract-invoice`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(3000),
        });
        if (resp.ok) {
          extracted = await resp.json();
          extractionEngine = 'python-ai';
        } else {
          aiFallbackReason = `AI microservice HTTP ${resp.status}`;
          this.logger.warn(`Invoice OCR fell back to deterministic parser (${aiFallbackReason})`);
        }
      } catch (err) {
        aiFallbackReason = err instanceof Error ? err.message : 'AI service unreachable';
        this.logger.warn(`Invoice OCR fell back to deterministic parser: ${aiFallbackReason}`);
        extracted = null;
      }
    } else {
      aiFallbackReason = 'AI_SERVICE_URL not configured';
    }

    if (!extracted) {
      extracted = this.deterministicExtract(textToParse);
    }

    await this.prisma.usageRecord.create({
      data: {
        organizationId: orgId,
        userId: user.id,
        feature: 'INVOICE_OCR',
        tokensUsed: Math.ceil(textToParse.length / 4),
        estimatedCostInr: 0.25,
        metadata: {
          confidenceScore: extracted.confidenceScore,
          extractionEngine,
          aiFallbackReason,
        },
      },
    });

    return {
      fileUrl,
      extracted,
      extractionEngine,
      ...(aiFallbackReason ? { aiFallbackReason } : {}),
    };
  }

  async createInvoice(
    user: RequestUser,
    dto: {
      storeId: string;
      customerId?: string;
      customerName?: string;
      customerPhone?: string;
      invoiceNumber: string;
      amount: number;
      dueDate: string;
      ocrConfidence?: number;
      fileUrl?: string;
      confirmedByOwner?: boolean;
      notes?: string;
    },
  ) {
    const orgId = this.ensureOrg(user);
    const store = await this.prisma.store.findFirst({
      where: { id: dto.storeId, organizationId: orgId, deletedAt: null },
    });
    if (!store) throw new NotFoundException('Store not found');
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId &&
      user.assignedStoreId !== store.id
    ) {
      throw new ForbiddenException('You can only create invoices for your assigned store');
    }
    if (
      user.tenantRole !== TenantRole.BUSINESS_OWNER &&
      user.assignedBusinessId &&
      user.assignedBusinessId !== store.businessId
    ) {
      throw new ForbiddenException('You can only create invoices for your assigned business');
    }

    if (!Number.isFinite(Number(dto.amount)) || Number(dto.amount) <= 0) {
      throw new BadRequestException('Invoice amount must be positive');
    }
    if (dto.customerId) {
      const existingCust = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, organizationId: orgId, deletedAt: null },
      });
      if (!existingCust) throw new NotFoundException('Customer not found in this organization');
    }

    const amount = fromPaise(toPaise(dto.amount));
    const due = new Date(dto.dueDate);
    const status = due < new Date() ? InvoiceStatus.OVERDUE : InvoiceStatus.PENDING;

    const invoice = await this.prisma.$transaction(async (tx) => {
      let customerId = dto.customerId || null;
      if (!customerId && dto.customerName?.trim()) {
        const cust = await tx.customer.create({
          data: {
            organizationId: orgId,
            businessId: store.businessId,
            storeId: store.id,
            name: dto.customerName.trim(),
            phone: dto.customerPhone?.trim() || null,
          },
        });
        customerId = cust.id;
      }

      const created = await tx.invoice.create({
        data: {
          organizationId: orgId,
          businessId: store.businessId,
          storeId: store.id,
          customerId,
          invoiceNumber: dto.invoiceNumber.trim(),
          amount,
          paidAmount: 0,
          dueDate: due,
          status,
          ocrConfidence: dto.ocrConfidence ?? null,
          fileUrl: dto.fileUrl || null,
          confirmedByOwner: dto.confirmedByOwner !== false,
          notes: dto.notes?.trim() || null,
        },
        include: { customer: true, store: { select: { id: true, name: true } } },
      });

      if (customerId) {
        await tx.customer.update({
          where: { id: customerId },
          data: { outstandingBalance: { increment: amount } },
        });
      }

      return created;
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'INVOICE_CREATED',
      entityType: 'Invoice',
      entityId: invoice.id,
      afterJson: { invoiceNumber: invoice.invoiceNumber, amount },
    });

    return invoice;
  }

  async listInvoices(
    user: RequestUser,
    query: { status?: InvoiceStatus; storeId?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const where: any = { organizationId: orgId };
    if (query.status) where.status = query.status;
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId
    ) {
      if (query.storeId && query.storeId !== user.assignedStoreId) {
        throw new ForbiddenException('You can only list invoices for your assigned store');
      }
      where.storeId = user.assignedStoreId;
    } else if (query.storeId) {
      where.storeId = query.storeId;
    }
    if (user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId) {
      where.businessId = user.assignedBusinessId;
    }

    const invoices = await this.prisma.invoice.findMany({
      where,
      orderBy: { dueDate: 'asc' },
      include: {
        customer: true,
        store: { select: { id: true, name: true } },
        paymentReminders: { orderBy: { createdAt: 'desc' }, take: 5 },
        whatsappMessages: { orderBy: { createdAt: 'desc' }, take: 10 },
      },
    });

    const now = new Date();
    let totalOutstandingPaise = 0;
    let overduePaise = 0;
    let paidPaise = 0;
    let upcoming30dPaise = 0;
    const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    for (const inv of invoices) {
      const amtP = toPaise(inv.amount);
      const paidP = toPaise(inv.paidAmount);
      const remP = Math.max(0, amtP - paidP);
      paidPaise += paidP;
      if (inv.status !== InvoiceStatus.PAID) {
        totalOutstandingPaise += remP;
        if (inv.dueDate < now || inv.status === InvoiceStatus.OVERDUE) {
          overduePaise += remP;
        } else if (inv.dueDate <= in30Days) {
          upcoming30dPaise += remP;
        }
      }
    }

    return {
      summary: {
        totalOutstanding: fromPaise(totalOutstandingPaise),
        overdueAmount: fromPaise(overduePaise),
        totalPaid: fromPaise(paidPaise),
        cashflowForecast30Days: fromPaise(upcoming30dPaise),
        overdueCount: invoices.filter(
          (i) => i.status === InvoiceStatus.OVERDUE || (i.status !== InvoiceStatus.PAID && i.dueDate < now),
        ).length,
      },
      invoices,
      whatsappStatus: this.whatsappService.getConfigStatus(),
    };
  }

  async recordInvoicePayment(
    user: RequestUser,
    invoiceId: string,
    dto: { amount: number; method?: string; notes?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const inv = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, organizationId: orgId },
    });
    if (!inv) throw new NotFoundException('Invoice not found');
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId &&
      user.assignedStoreId !== inv.storeId
    ) {
      throw new ForbiddenException('You can only record payments for invoices in your assigned store');
    }

    const payPaise = toPaise(dto.amount);
    if (!Number.isFinite(Number(dto.amount)) || payPaise <= 0) {
      throw new BadRequestException('Payment amount must be positive');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      // Lock the invoice row inside the transaction so concurrent payment submissions serialize cleanly
      await tx.$executeRaw`SELECT 1 FROM "invoices" WHERE id = ${invoiceId}::uuid FOR UPDATE`;

      const lockedInv = await tx.invoice.findFirst({
        where: { id: invoiceId, organizationId: orgId },
      });
      if (!lockedInv) throw new NotFoundException('Invoice not found');

      const remainingInvoicePaise = Math.max(
        0,
        toPaise(lockedInv.amount) - toPaise(lockedInv.paidAmount),
      );
      if (remainingInvoicePaise === 0) {
        throw new BadRequestException('Invoice is already paid in full');
      }
      const appliedPaise = Math.min(payPaise, remainingInvoicePaise);
      const newPaidPaise = toPaise(lockedInv.paidAmount) + appliedPaise;
      const nextStatus =
        newPaidPaise >= toPaise(lockedInv.amount) ? InvoiceStatus.PAID : InvoiceStatus.PARTIAL;

      await tx.payment.create({
        data: {
          organizationId: orgId,
          businessId: lockedInv.businessId,
          invoiceId: lockedInv.id,
          customerId: lockedInv.customerId,
          amount: fromPaise(appliedPaise),
          method: dto.method || 'UPI',
          provider: 'MANUAL_RECOVERY',
          status: 'CAPTURED',
          paidAt: new Date(),
          notes: dto.notes || null,
        },
      });

      if (lockedInv.customerId) {
        const cust = await tx.customer.findUnique({ where: { id: lockedInv.customerId } });
        if (cust) {
          const nextOutstanding = fromPaise(
            Math.max(0, toPaise(cust.outstandingBalance) - appliedPaise),
          );
          await tx.customer.update({
            where: { id: lockedInv.customerId },
            data: { outstandingBalance: nextOutstanding },
          });
        }
      }

      return tx.invoice.update({
        where: { id: lockedInv.id },
        data: { paidAmount: fromPaise(newPaidPaise), status: nextStatus },
        include: { customer: true },
      });
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'INVOICE_PAYMENT_RECORDED',
      entityType: 'Invoice',
      entityId: inv.id,
      afterJson: { paidAmount: dto.amount, status: updated.status },
    });

    return updated;
  }

  async updateCustomerOptIn(
    user: RequestUser,
    customerId: string,
    whatsappOptIn: boolean,
  ) {
    const orgId = this.ensureOrg(user);
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId: orgId, deletedAt: null },
    });
    if (!customer) throw new NotFoundException('Customer not found');

    const updated = await this.prisma.customer.update({
      where: { id: customer.id },
      data: { whatsappOptIn: Boolean(whatsappOptIn) },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'CUSTOMER_WHATSAPP_OPT_IN_UPDATED',
      entityType: 'Customer',
      entityId: customer.id,
      afterJson: { whatsappOptIn: Boolean(whatsappOptIn) },
    });

    return updated;
  }

  async setInvoiceRemindersPaused(
    user: RequestUser,
    invoiceId: string,
    paused: boolean,
  ) {
    const orgId = this.ensureOrg(user);
    this.ensureOwnerOrAdminApproval(user);
    const inv = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, organizationId: orgId },
    });
    if (!inv) throw new NotFoundException('Invoice not found');
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId &&
      user.assignedStoreId !== inv.storeId
    ) {
      throw new ForbiddenException('You can only record payments for invoices in your assigned store');
    }

    const updated = await this.prisma.invoice.update({
      where: { id: inv.id },
      data: { remindersPaused: Boolean(paused) },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: paused ? 'INVOICE_REMINDERS_PAUSED' : 'INVOICE_REMINDERS_RESUMED',
      entityType: 'Invoice',
      entityId: inv.id,
      afterJson: { remindersPaused: Boolean(paused) },
    });

    return updated;
  }

  private async dispatchReminderMessage(params: {
    organizationId: string;
    inv: {
      id: string;
      invoiceNumber: string;
      dueDate: Date;
      customerId: string | null;
      customer: { id: string; name: string; phone: string | null; whatsappOptIn: boolean } | null;
    };
    channel: 'WHATSAPP' | 'EMAIL';
    ownerApproved: boolean;
    messageBody: string;
    balance: number;
  }) {
    const { organizationId, inv, channel, ownerApproved, messageBody, balance } = params;
    const config = this.whatsappService.getConfigStatus();
    const isEmailConfigured = Boolean(process.env.EMAIL_PROVIDER_KEY?.trim());

    if (!ownerApproved) {
      return {
        providerConfigured: channel === 'WHATSAPP' ? config.configured : isEmailConfigured,
        configurationPending: channel === 'WHATSAPP' ? !config.configured : !isEmailConfigured,
        sent: false,
        mode: 'awaiting-approval' as const,
        status: 'AWAITING_OWNER_APPROVAL',
        deliveryStatus: 'AWAITING_OWNER_APPROVAL',
        externalMessageId: null as string | null,
        deliveryError: null as string | null,
        templateName: channel === 'WHATSAPP' ? config.templateName : 'polite_payment_reminder_v1',
        whatsappDirectLink:
          channel === 'WHATSAPP' && inv.customer?.phone
            ? `https://wa.me/${this.whatsappService.normalizePhone(inv.customer.phone) || inv.customer.phone}?text=${encodeURIComponent(messageBody)}`
            : null,
        recipientPhone: this.whatsappService.normalizePhone(inv.customer?.phone),
        rawResponse: null as unknown,
      };
    }

    if (channel === 'WHATSAPP') {
      return this.whatsappService.sendPaymentReminderTemplate({
        organizationId,
        invoiceId: inv.id,
        customerId: inv.customerId,
        toPhoneRaw: inv.customer?.phone,
        customerName: inv.customer?.name || 'Customer',
        invoiceNumber: inv.invoiceNumber,
        pendingAmount: balance,
        dueDate: inv.dueDate,
        messageBody,
      });
    }

    return {
      providerConfigured: isEmailConfigured,
      configurationPending: !isEmailConfigured,
      sent: isEmailConfigured,
      mode: isEmailConfigured ? ('live' as const) : ('configuration-pending' as const),
      status: isEmailConfigured ? 'SENT' : 'CONFIGURATION_PENDING',
      deliveryStatus: isEmailConfigured ? 'SENT' : 'CONFIGURATION_PENDING',
      externalMessageId: null as string | null,
      deliveryError: isEmailConfigured
        ? null
        : 'EMAIL_PROVIDER_KEY is not configured yet (configuration-pending mode).',
      templateName: 'polite_payment_reminder_v1',
      whatsappDirectLink: null as string | null,
      recipientPhone: null as string | null,
      rawResponse: null as unknown,
    };
  }

  async createOrSendReminder(
    user: RequestUser,
    invoiceId: string,
    dto: { channel: 'WHATSAPP' | 'EMAIL'; ownerApproved: boolean; customMessage?: string },
  ) {
    const orgId = this.ensureOrg(user);
    if (dto.ownerApproved) {
      this.ensureOwnerOrAdminApproval(user);
    }

    const inv = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, organizationId: orgId },
      include: { customer: true },
    });
    if (!inv) throw new NotFoundException('Invoice not found');
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId &&
      user.assignedStoreId !== inv.storeId
    ) {
      throw new ForbiddenException('You can only send reminders for invoices in your assigned store');
    }
    if (inv.remindersPaused || inv.status === InvoiceStatus.DISPUTED) {
      throw new BadRequestException('Reminders are paused for this disputed invoice');
    }

    if (dto.channel === 'WHATSAPP' && inv.customer && !inv.customer.whatsappOptIn) {
      throw new BadRequestException('Customer has opted out of WhatsApp reminders');
    }

    const balance = fromPaise(Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount)));
    const messageBody =
      dto.customMessage?.trim() ||
      `Namaste ${inv.customer?.name || 'Customer'}, gentle reminder for Invoice #${inv.invoiceNumber} of ₹${balance.toLocaleString('en-IN')} due on ${inv.dueDate.toISOString().slice(0, 10)}. Please share payment confirmation. Thank you!`;

    const dispatch = await this.dispatchReminderMessage({
      organizationId: orgId,
      inv,
      channel: dto.channel,
      ownerApproved: Boolean(dto.ownerApproved),
      messageBody,
      balance,
    });

    const reminder = await this.prisma.$transaction(async (tx) => {
      const created = await tx.paymentReminder.create({
        data: {
          organizationId: orgId,
          invoiceId: inv.id,
          customerId: inv.customerId,
          channel: dto.channel,
          templateName: dispatch.templateName,
          messageBody,
          ownerApproved: Boolean(dto.ownerApproved),
          sentAt: dispatch.sent ? new Date() : null,
          status: dispatch.status,
          deliveryStatus: dispatch.deliveryStatus,
          externalMessageId: dispatch.externalMessageId,
          errorMessage: dispatch.deliveryError,
        },
      });

      if (dto.channel === 'WHATSAPP') {
        await tx.whatsappMessage.create({
          data: {
            organizationId: orgId,
            customerId: inv.customerId,
            invoiceId: inv.id,
            reminderId: created.id,
            waMessageId: dispatch.externalMessageId,
            direction: 'OUTBOUND',
            toPhone: dispatch.recipientPhone,
            messageType: 'template',
            templateName: dispatch.templateName,
            bodyText: messageBody,
            status: dispatch.status,
            errorMessage: dispatch.deliveryError,
            rawPayloadJson: dispatch.rawResponse
              ? (dispatch.rawResponse as Prisma.InputJsonValue)
              : undefined,
          },
        });
      }

      return created;
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'PAYMENT_REMINDER_CREATED',
      entityType: 'PaymentReminder',
      entityId: reminder.id,
      afterJson: {
        invoiceId: inv.id,
        channel: dto.channel,
        ownerApproved: Boolean(dto.ownerApproved),
        status: reminder.status,
        externalMessageId: reminder.externalMessageId,
      },
    });

    return {
      reminder,
      providerConfigured: dispatch.providerConfigured,
      configurationPending: dispatch.configurationPending,
      sent: dispatch.sent,
      mode: dispatch.mode,
      externalMessageId: dispatch.externalMessageId,
      deliveryError: dispatch.deliveryError,
      whatsappDirectLink: dispatch.whatsappDirectLink,
    };
  }

  async approveAndSendReminder(user: RequestUser, reminderId: string) {
    const orgId = this.ensureOrg(user);
    this.ensureOwnerOrAdminApproval(user);

    const reminder = await this.prisma.paymentReminder.findFirst({
      where: { id: reminderId, organizationId: orgId },
      include: { invoice: { include: { customer: true } } },
    });
    if (!reminder) throw new NotFoundException('Reminder not found');

    if (['SENT', 'DELIVERED', 'READ'].includes(reminder.status)) {
      throw new BadRequestException(`Reminder already dispatched with status ${reminder.status}`);
    }

    const inv = reminder.invoice;
    if (inv.remindersPaused || inv.status === InvoiceStatus.DISPUTED) {
      throw new BadRequestException('Reminders are paused for this disputed invoice');
    }

    if (reminder.channel === 'WHATSAPP' && inv.customer && !inv.customer.whatsappOptIn) {
      throw new BadRequestException('Customer has opted out of WhatsApp reminders');
    }

    const balance = fromPaise(Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount)));
    const channel = reminder.channel === 'EMAIL' ? 'EMAIL' : 'WHATSAPP';

    const dispatch = await this.dispatchReminderMessage({
      organizationId: orgId,
      inv,
      channel,
      ownerApproved: true,
      messageBody: reminder.messageBody,
      balance,
    });

    const updated = await this.prisma.$transaction(async (tx) => {
      const upd = await tx.paymentReminder.update({
        where: { id: reminder.id },
        data: {
          ownerApproved: true,
          templateName: dispatch.templateName,
          sentAt: dispatch.sent ? new Date() : null,
          status: dispatch.status,
          deliveryStatus: dispatch.deliveryStatus,
          externalMessageId: dispatch.externalMessageId,
          errorMessage: dispatch.deliveryError,
        },
      });

      if (channel === 'WHATSAPP') {
        await tx.whatsappMessage.create({
          data: {
            organizationId: orgId,
            customerId: inv.customerId,
            invoiceId: inv.id,
            reminderId: upd.id,
            waMessageId: dispatch.externalMessageId,
            direction: 'OUTBOUND',
            toPhone: dispatch.recipientPhone,
            messageType: 'template',
            templateName: dispatch.templateName,
            bodyText: reminder.messageBody,
            status: dispatch.status,
            errorMessage: dispatch.deliveryError,
            rawPayloadJson: dispatch.rawResponse
              ? (dispatch.rawResponse as Prisma.InputJsonValue)
              : undefined,
          },
        });
      }

      return upd;
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'PAYMENT_REMINDER_APPROVED',
      entityType: 'PaymentReminder',
      entityId: updated.id,
      afterJson: {
        status: updated.status,
        externalMessageId: updated.externalMessageId,
      },
    });

    return {
      reminder: updated,
      providerConfigured: dispatch.providerConfigured,
      configurationPending: dispatch.configurationPending,
      sent: dispatch.sent,
      mode: dispatch.mode,
      externalMessageId: dispatch.externalMessageId,
      deliveryError: dispatch.deliveryError,
      whatsappDirectLink: dispatch.whatsappDirectLink,
    };
  }

  async classifyCustomerReply(
    user: RequestUser,
    reminderId: string,
    replyText: string,
  ) {
    const orgId = this.ensureOrg(user);
    const reminder = await this.prisma.paymentReminder.findFirst({
      where: { id: reminderId, organizationId: orgId },
      include: { invoice: true, customer: true },
    });
    if (!reminder) throw new NotFoundException('Reminder not found');

    const { safeReply, replyClass, aiAction, promiseDate } =
      await this.whatsappService.classifyReplyText(
        replyText,
        reminder.customer?.name,
      );

    const updated = await this.prisma.$transaction(async (tx) => {
      const upd = await tx.paymentReminder.update({
        where: { id: reminder.id },
        data: {
          replyText: safeReply,
          replyClass,
          promiseDate,
          aiAction,
        },
      });

      // NEVER automatically mark invoice PAID on CLAIMS_PAID.
      if (replyClass === ReplyClass.DISPUTE) {
        await tx.invoice.update({
          where: { id: reminder.invoiceId },
          data: { status: InvoiceStatus.DISPUTED, remindersPaused: true },
        });
        await tx.notification.create({
          data: {
            organizationId: orgId,
            type: 'PAYMENT_DISPUTE_ALERT',
            title: `Payment Dispute on Invoice #${reminder.invoice.invoiceNumber}`,
            message: `${reminder.customer?.name || 'Customer'} replied: "${safeReply.slice(0, 120)}". Auto-reminders paused.`,
            actionUrl: '/dashboard/payment-recovery',
          },
        });
      } else if (replyClass === ReplyClass.CLAIMS_PAID) {
        await tx.notification.create({
          data: {
            organizationId: orgId,
            type: 'PAYMENT_CLAIM_VERIFICATION_NEEDED',
            title: `Verify Payment Claim on Invoice #${reminder.invoice.invoiceNumber}`,
            message: `${reminder.customer?.name || 'Customer'} claims payment: "${safeReply.slice(0, 120)}". Invoice stays UNPAID until verified.`,
            actionUrl: '/dashboard/payment-recovery',
          },
        });
      } else if (replyClass === ReplyClass.PROMISE_TO_PAY) {
        await tx.notification.create({
          data: {
            organizationId: orgId,
            type: 'PAYMENT_PROMISE_RECEIVED',
            title: `Payment Promise on Invoice #${reminder.invoice.invoiceNumber}`,
            message: `${reminder.customer?.name || 'Customer'} promised payment: "${safeReply.slice(0, 120)}".`,
            actionUrl: '/dashboard/payment-recovery',
          },
        });
      }

      return upd;
    });

    return updated;
  }
}
