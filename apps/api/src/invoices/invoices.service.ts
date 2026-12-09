import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GlobalRole, InvoiceStatus, Prisma, ReplyClass, TenantRole } from '@prisma/client';
import * as crypto from 'crypto';
import PDFDocument = require('pdfkit');
import Razorpay = require('razorpay');
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.module';
import { RequestUser } from '../auth/auth.types';
import { decryptSecret, encryptSecret } from '../common/crypto.util';
import { fromPaise, toPaise } from '../common/money.util';
import { assertAssignedBusinessAccess } from '../common/tenant-scope.util';
import { QueueService } from '../queue/queue.service';
import { WhatsappService } from './whatsapp.service';

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly storageService: StorageService,
    private readonly whatsappService: WhatsappService,
    @Optional() private readonly queueService?: QueueService,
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

  private normalizeDateString(raw?: string | null): string | null {
    if (!raw) return null;
    const cleaned = raw.trim().replace(/\./g, '-').replace(/\//g, '-');
    const ymd = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
    const dmy = cleaned.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    return null;
  }

  private deterministicExtract(rawText: string) {
    const safe = this.sanitizePromptText(rawText).trim();
    if (!safe) {
      return {
        customerName: null,
        customerPhone: null,
        invoiceNumber: null,
        invoiceDate: null,
        dueDate: null,
        lineItems: [],
        subtotal: null,
        taxAmount: null,
        totalAmount: null,
        amount: null,
        totalsValid: false,
        unreadable: true,
        ocrMethod: 'deterministic-text',
        missingFields: ['customerName', 'invoiceNumber', 'dueDate', 'totalAmount'],
        validationWarnings: ['No readable invoice text provided.'],
        confidenceScore: 0,
        needsOwnerConfirmation: true,
        lowConfidenceFlag: true,
        rawTextPreview: '',
      };
    }

    const invMatch = safe.match(
      /(?:invoice|inv|bill)\s*(?:no|number|num|#)\s*[:#\-,]?\s*([A-Z0-9][A-Z0-9\-\/]{1,23})/i,
    );
    const amtMatch = safe.match(
      /(?:grand\s*total|net\s*payable|total\s*payable|balance\s*due|amount\s*due|total\s*amount|total)\s*[:\-,]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    );
    const taxMatch = safe.match(
      /(?:total\s*tax|tax\s*amount|gst(?:\s*\(\d+%?\))?|tax)\s*[:\-,]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    );
    const custMatch = safe.match(
      /(?:bill\s*to|billed\s*to|customer\s*name|customer|party\s*name|party|m\/s)\s*[:\-,]?\s*([^\r\n]+)/i,
    );
    const phoneMatch = safe.match(
      /(?:phone|mobile|mob|tel|contact|whatsapp|ph)\s*(?:no|number|#)?\s*[:\-,]?\s*(\+?91[\s\-]?[6-9]\d{9}|0?[6-9]\d{9})/i,
    ) || safe.match(/(?:\+91[\s\-]?|0)?([6-9]\d{9})\b/);
    const invDateMatch = safe.match(
      /(?:invoice\s*date|inv\s*date|bill\s*date|dated)\s*[:\-,]?\s*(\d{4}[/-]\d{2}[/-]\d{2}|\d{2}[/-]\d{2}[/-]\d{4})/i,
    );
    const dateMatch = safe.match(
      /(?:due\s*date|due\s*on|payment\s*due)\s*[:\-,]?\s*(\d{4}[/-]\d{2}[/-]\d{2}|\d{2}[/-]\d{2}[/-]\d{4})/i,
    );

    const invoiceNumber = invMatch?.[1]?.trim() || null;
    const totalAmount = amtMatch
      ? Math.round((Number(amtMatch[1].replace(/,/g, '')) || 0) * 100) / 100
      : null;
    const taxAmount = taxMatch
      ? Math.round((Number(taxMatch[1].replace(/,/g, '')) || 0) * 100) / 100
      : null;
    const customerName = custMatch?.[1]?.trim()
      ? custMatch[1]
          .trim()
          .split(/\s{2,}|\s+(?=(?:invoice|inv|bill|date|due|gstin|phone)\b)/i)[0]
          .trim()
      : null;
    const normPhone = phoneMatch?.[1]
      ? this.whatsappService.validateAndNormalizeIndianMobile(phoneMatch[1])?.formattedPlus91 ||
        null
      : null;
    const invoiceDate = this.normalizeDateString(invDateMatch?.[1]);
    const dueDate = this.normalizeDateString(dateMatch?.[1]);

    const missingFields: string[] = [];
    if (!customerName) missingFields.push('customerName');
    if (!invoiceNumber) missingFields.push('invoiceNumber');
    if (!dueDate) missingFields.push('dueDate');
    if (totalAmount === null) missingFields.push('totalAmount');

    const warnings: string[] = [];
    if (missingFields.length > 0) {
      warnings.push(`Missing fields requiring owner entry: ${missingFields.join(', ')}.`);
    }

    const signals = [customerName, invoiceNumber, totalAmount !== null, dueDate].filter(Boolean).length;
    const confidenceScore = Number((25 + signals * 17).toFixed(2));

    return {
      customerName,
      customerPhone: normPhone,
      invoiceNumber,
      invoiceDate,
      dueDate,
      lineItems: [],
      subtotal: null,
      taxAmount,
      totalAmount,
      amount: totalAmount,
      totalsValid: totalAmount === null || totalAmount > 0,
      unreadable: false,
      ocrMethod: 'deterministic-text',
      missingFields,
      validationWarnings: warnings,
      confidenceScore,
      needsOwnerConfirmation: true,
      lowConfidenceFlag: confidenceScore < 75 || missingFields.length > 0,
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
    let textToParse = (rawText || '').trim();
    let isBinaryUpload = false;

    if (file) {
      const saved = await this.storageService.saveFile('invoices', file.originalname, file.buffer, {
        organizationId: orgId,
        uploadedById: user.id,
        mimeType: file.mimetype,
      });
      fileUrl = saved.url;
      const lowerName = (file.originalname || '').toLowerCase();
      const mime = (file.mimetype || '').toLowerCase();
      const isTextFile =
        lowerName.endsWith('.txt') ||
        lowerName.endsWith('.csv') ||
        lowerName.endsWith('.json') ||
        mime.startsWith('text/');
      isBinaryUpload = !isTextFile;
      if (!textToParse && isTextFile) {
        textToParse = file.buffer.toString('utf8').trim();
      }
    } else if (!textToParse) {
      throw new BadRequestException('Please upload an invoice file or paste invoice text');
    }

    let extracted: any = null;
    let extractionEngine: 'python-ai' | 'deterministic-fallback' = 'deterministic-fallback';
    let aiFallbackReason: string | null = null;
    const aiUrl = process.env.AI_SERVICE_URL?.trim();
    if (aiUrl) {
      try {
        const form = new FormData();
        if (file) {
          form.append(
            'file',
            new Blob([new Uint8Array(file.buffer)], {
              type: file.mimetype || 'application/octet-stream',
            }),
            file.originalname,
          );
        }
        if (textToParse) form.append('raw_text', textToParse);
        const resp = await fetch(`${aiUrl.replace(/\/$/, '')}/ocr/extract-invoice`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(15000),
        });
        if (resp.ok) {
          extracted = await resp.json();
          extractionEngine = 'python-ai';
        } else {
          aiFallbackReason = `AI microservice HTTP ${resp.status}`;
          this.logger.warn(`Invoice OCR fell back to safe parser (${aiFallbackReason})`);
        }
      } catch (err) {
        const isTimeout =
          err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
        aiFallbackReason = isTimeout ? 'AI service request timed out' : 'AI service unreachable';
        this.logger.warn(`Invoice OCR fell back to safe parser: ${aiFallbackReason}`);
        extracted = null;
      }
    } else {
      aiFallbackReason = 'AI_SERVICE_URL not configured';
    }

    if (!extracted) {
      if (isBinaryUpload && !textToParse) {
        extracted = {
          customerName: null,
          customerPhone: null,
          invoiceNumber: null,
          invoiceDate: null,
          dueDate: null,
          lineItems: [],
          subtotal: null,
          taxAmount: null,
          totalAmount: null,
          amount: null,
          totalsValid: false,
          unreadable: true,
          ocrMethod: 'unavailable-binary-fallback',
          missingFields: ['customerName', 'invoiceNumber', 'dueDate', 'totalAmount'],
          validationWarnings: [
            'AI OCR service is unavailable to read uploaded image or PDF files.',
          ],
          confidenceScore: 0,
          needsOwnerConfirmation: true,
          lowConfidenceFlag: true,
          rawTextPreview: '',
        };
      } else {
        extracted = this.deterministicExtract(textToParse);
      }
    }

    await this.prisma.usageRecord.create({
      data: {
        organizationId: orgId,
        userId: user.id,
        feature: 'INVOICE_OCR',
        tokensUsed: Math.max(1, Math.ceil((extracted?.rawTextPreview?.length || textToParse.length) / 4)),
        estimatedCostInr: 0.25,
        metadata: {
          confidenceScore: extracted.confidenceScore,
          extractionEngine,
          ocrMethod: extracted.ocrMethod ?? null,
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
    query: {
      status?: InvoiceStatus;
      storeId?: string;
      businessId?: string;
      customerId?: string;
      from?: string;
      to?: string;
    },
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
      if (query.businessId && query.businessId !== user.assignedBusinessId) {
        throw new ForbiddenException('You can only list invoices for your assigned business');
      }
      where.businessId = user.assignedBusinessId;
    } else if (query.businessId) {
      where.businessId = query.businessId;
    }
    if (query.customerId) {
      where.customerId = query.customerId;
    }
    if (query.from || query.to) {
      where.dueDate = {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lte: new Date(query.to) } : {}),
      };
    }

    const [invoices, paymentHistory] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        orderBy: { dueDate: 'asc' },
        include: {
          customer: true,
          business: {
            select: {
              id: true,
              name: true,
              merchantUpiId: true,
              merchantPayeeName: true,
              paymentProviderMode: true,
            },
          },
          store: { select: { id: true, name: true } },
          payments: { orderBy: { createdAt: 'desc' }, take: 10 },
          paymentReminders: { orderBy: { createdAt: 'desc' }, take: 10 },
          whatsappMessages: { orderBy: { createdAt: 'desc' }, take: 10 },
        },
      }),
      this.prisma.payment.findMany({
        where: {
          organizationId: orgId,
          invoiceId: { not: null },
          ...(where.businessId ? { businessId: where.businessId } : {}),
          ...(where.customerId ? { customerId: where.customerId } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: {
          customer: { select: { id: true, name: true, phone: true } },
          invoice: { select: { id: true, invoiceNumber: true, storeId: true } },
        },
      }),
    ]);

    const now = new Date();
    let totalBilledPaise = 0;
    let totalOutstandingPaise = 0;
    let overduePaise = 0;
    let paidPaise = 0;
    let upcoming30dPaise = 0;
    let disputedCount = 0;
    let cancelledCount = 0;
    let pendingCount = 0;
    let upcomingPromisesCount = 0;
    let remindersSentCount = 0;
    let remindersDeliveredCount = 0;
    let remindersFailedCount = 0;
    let humanReviewRepliesCount = 0;
    const customerReplies: Array<any> = [];
    const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    for (const inv of invoices) {
      const amtP = toPaise(inv.amount);
      const paidP = toPaise(inv.paidAmount);
      const remP = Math.max(0, amtP - paidP);
      if (inv.status !== InvoiceStatus.CANCELLED) {
        totalBilledPaise += amtP;
        paidPaise += paidP;
      }
      if (inv.status === InvoiceStatus.DISPUTED) disputedCount += 1;
      if (inv.status === InvoiceStatus.CANCELLED) cancelledCount += 1;

      if (inv.status !== InvoiceStatus.PAID && inv.status !== InvoiceStatus.CANCELLED) {
        totalOutstandingPaise += remP;
        if (inv.status !== InvoiceStatus.DISPUTED) pendingCount += 1;
        if (inv.dueDate < now || inv.status === InvoiceStatus.OVERDUE) {
          overduePaise += remP;
        } else if (inv.dueDate <= in30Days) {
          upcoming30dPaise += remP;
        }
      }

      for (const r of inv.paymentReminders || []) {
        if (['SENT', 'DELIVERED', 'READ'].includes(r.status)) remindersSentCount += 1;
        if (['DELIVERED', 'READ'].includes(r.status)) remindersDeliveredCount += 1;
        if (r.status === 'FAILED') remindersFailedCount += 1;
        if (r.promiseDate && r.promiseDate >= now && inv.status !== InvoiceStatus.PAID) {
          upcomingPromisesCount += 1;
        }
        if (r.needsHumanReview) humanReviewRepliesCount += 1;
        if (r.replyText) {
          customerReplies.push({
            reminderId: r.id,
            invoiceId: inv.id,
            invoiceNumber: inv.invoiceNumber,
            customerName: inv.customer?.name || 'Customer',
            replyText: r.replyText,
            replyClass: r.replyClass,
            replyConfidence: r.replyConfidence ? Number(r.replyConfidence) : null,
            needsHumanReview: r.needsHumanReview,
            promiseDate: r.promiseDate,
            aiAction: r.aiAction,
          });
        }
      }
    }

    const recoveryRatePct =
      totalBilledPaise > 0
        ? Number(((paidPaise / totalBilledPaise) * 100).toFixed(1))
        : 0;

    return {
      summary: {
        totalOutstanding: fromPaise(totalOutstandingPaise),
        overdueAmount: fromPaise(overduePaise),
        totalPaid: fromPaise(paidPaise),
        totalRecovered: fromPaise(paidPaise),
        recoveryRatePct,
        cashflowForecast30Days: fromPaise(upcoming30dPaise),
        pendingCount,
        disputedCount,
        cancelledCount,
        upcomingPromisesCount,
        remindersSentCount,
        remindersDeliveredCount,
        remindersFailedCount,
        humanReviewRepliesCount,
        overdueCount: invoices.filter(
          (i) =>
            i.status === InvoiceStatus.OVERDUE ||
            (i.status !== InvoiceStatus.PAID &&
              i.status !== InvoiceStatus.CANCELLED &&
              i.dueDate < now),
        ).length,
      },
      invoices,
      customerReplies: customerReplies.slice(0, 25),
      paymentHistory: paymentHistory.filter(
        (p) => !where.storeId || p.invoice?.storeId === where.storeId,
      ),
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
    assertAssignedBusinessAccess(user, inv.businessId);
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

      const updatedInvoice = await tx.invoice.update({
        where: { id: lockedInv.id },
        data: {
          paidAmount: fromPaise(newPaidPaise),
          status: nextStatus,
          paymentLinkStatus:
            nextStatus === InvoiceStatus.PAID
              ? 'PAID'
              : lockedInv.paymentLinkStatus === 'CREATED'
                ? 'PARTIAL'
                : lockedInv.paymentLinkStatus,
        },
        include: { customer: true },
      });

      if (nextStatus === InvoiceStatus.PAID) {
        await tx.paymentReminder.updateMany({
          where: {
            organizationId: orgId,
            invoiceId: lockedInv.id,
            status: { in: ['SCHEDULED', 'AWAITING_OWNER_APPROVAL', 'DRAFT'] },
          },
          data: {
            status: 'CANCELLED',
            deliveryStatus: 'PAID_CANCELLED',
            cancelledAt: new Date(),
            errorMessage: 'Cancelled automatically after invoice was paid in full',
          },
        });
      }

      return updatedInvoice;
    });

    if (updated.status === InvoiceStatus.PAID) {
      await this.queueService?.removePendingJobsWhere(
        'payment-recovery',
        (job) =>
          job.data?.organizationId === orgId && job.data?.invoiceId === updated.id,
      );
    }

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
    assertAssignedBusinessAccess(user, customer.businessId);

    const updated = await this.prisma.customer.update({
      where: { id: customer.id },
      data: {
        whatsappOptIn: Boolean(whatsappOptIn),
        whatsappOptOutAt: whatsappOptIn ? null : new Date(),
      },
    });

    if (!whatsappOptIn) {
      await this.prisma.paymentReminder.updateMany({
        where: {
          organizationId: orgId,
          customerId: customer.id,
          status: { in: ['SCHEDULED', 'AWAITING_OWNER_APPROVAL'] },
        },
        data: {
          status: 'CANCELLED',
          deliveryStatus: 'OPTED_OUT',
          errorMessage: 'Cancelled because customer opted out of WhatsApp reminders',
        },
      });
      await this.queueService?.removePendingJobsWhere(
        'payment-recovery',
        (job) =>
          job.data?.organizationId === orgId && job.data?.customerId === customer.id,
      );
    }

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
    assertAssignedBusinessAccess(user, inv.businessId);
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

    if (paused) {
      await this.queueService?.removePendingJobsWhere(
        'payment-recovery',
        (job) =>
          job.data?.organizationId === orgId && job.data?.invoiceId === inv.id,
      );
    }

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
      businessId: string;
      invoiceNumber: string;
      dueDate: Date;
      paymentLinkUrl?: string | null;
      customerId: string | null;
      customer: { id: string; name: string; phone: string | null; whatsappOptIn: boolean } | null;
      business?: { name: string } | null;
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
        businessId: inv.businessId,
        invoiceId: inv.id,
        customerId: inv.customerId,
        toPhoneRaw: inv.customer?.phone,
        businessName: inv.business?.name,
        customerName: inv.customer?.name || 'Customer',
        invoiceNumber: inv.invoiceNumber,
        pendingAmount: balance,
        dueDate: inv.dueDate,
        paymentLinkUrl: inv.paymentLinkUrl,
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
      include: { customer: true, business: { select: { id: true, name: true } } },
    });
    if (!inv) throw new NotFoundException('Invoice not found');
    assertAssignedBusinessAccess(user, inv.businessId);
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId &&
      user.assignedStoreId !== inv.storeId
    ) {
      throw new ForbiddenException('You can only send reminders for invoices in your assigned store');
    }
    if (inv.status === InvoiceStatus.CANCELLED || inv.status === InvoiceStatus.PAID) {
      throw new BadRequestException(`Cannot send reminders for a ${inv.status.toLowerCase()} invoice`);
    }
    if (inv.remindersPaused || inv.status === InvoiceStatus.DISPUTED) {
      throw new BadRequestException('Reminders are paused for this disputed invoice');
    }

    if (dto.channel === 'WHATSAPP' && inv.customer && !inv.customer.whatsappOptIn) {
      throw new BadRequestException('Customer has opted out of WhatsApp reminders');
    }

    const balance = fromPaise(Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount)));
    const businessLabel = inv.business?.name || 'our store';
    const paymentLinkSuffix = inv.paymentLinkUrl ? ` Pay securely: ${inv.paymentLinkUrl}` : '';
    const messageBody =
      dto.customMessage?.trim() ||
      `Namaste ${inv.customer?.name || 'Customer'}, gentle reminder from ${businessLabel} for Invoice #${inv.invoiceNumber} of ₹${balance.toLocaleString('en-IN')} due on ${inv.dueDate.toISOString().slice(0, 10)}.${paymentLinkSuffix} Please share payment confirmation. Thank you!`;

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
      include: {
        invoice: { include: { customer: true, business: { select: { name: true } } } },
      },
    });
    if (!reminder) throw new NotFoundException('Reminder not found');

    if (['SENT', 'DELIVERED', 'READ'].includes(reminder.status)) {
      throw new BadRequestException(`Reminder already dispatched with status ${reminder.status}`);
    }

    const inv = reminder.invoice;
    if (inv.status === InvoiceStatus.CANCELLED || inv.status === InvoiceStatus.PAID) {
      throw new BadRequestException(`Cannot send reminder for a ${inv.status.toLowerCase()} invoice`);
    }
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

    const classified = await this.whatsappService.classifyReplyText(
      replyText,
      reminder.customer?.name,
    );

    const updated = await this.prisma.$transaction(async (tx) => {
      const upd = await tx.paymentReminder.update({
        where: { id: reminder.id },
        data: {
          replyText: classified.safeReply,
          replyClass: classified.replyClass,
          replyConfidence: classified.confidence,
          needsHumanReview: classified.needsHumanReview,
          promiseDate: classified.promiseDate,
          aiAction: classified.aiAction,
        },
      });

      if (classified.replyClass === ReplyClass.OPT_OUT && reminder.customerId) {
        await tx.customer.update({
          where: { id: reminder.customerId },
          data: { whatsappOptIn: false, whatsappOptOutAt: new Date() },
        });
        await tx.paymentReminder.updateMany({
          where: {
            organizationId: orgId,
            customerId: reminder.customerId,
            status: { in: ['SCHEDULED', 'AWAITING_OWNER_APPROVAL', 'DRAFT'] },
          },
          data: {
            status: 'CANCELLED',
            deliveryStatus: 'OPTED_OUT_CANCELLED',
            cancelledAt: new Date(),
            errorMessage: 'Cancelled immediately upon customer opt-out reply.',
          },
        });
        await tx.notification.create({
          data: {
            organizationId: orgId,
            type: 'WHATSAPP_CUSTOMER_OPT_OUT',
            title: `Customer Opted Out (Invoice #${reminder.invoice.invoiceNumber})`,
            message: `${reminder.customer?.name || 'Customer'} replied "${classified.safeReply.slice(0, 120)}". Automated reminders stopped.`,
            actionUrl: '/dashboard/payment-recovery',
          },
        });
      } else if (classified.replyClass === ReplyClass.DISPUTE) {
        // NEVER automatically mark invoice PAID on CLAIMS_PAID.
        await tx.invoice.update({
          where: { id: reminder.invoiceId },
          data: { status: InvoiceStatus.DISPUTED, remindersPaused: true },
        });
        await tx.paymentReminder.updateMany({
          where: {
            organizationId: orgId,
            invoiceId: reminder.invoiceId,
            status: { in: ['SCHEDULED', 'AWAITING_OWNER_APPROVAL', 'DRAFT'] },
          },
          data: {
            status: 'CANCELLED',
            deliveryStatus: 'DISPUTE_CANCELLED',
            cancelledAt: new Date(),
            errorMessage: 'Cancelled due to customer invoice dispute.',
          },
        });
        await tx.notification.create({
          data: {
            organizationId: orgId,
            type: 'PAYMENT_DISPUTE_ALERT',
            title: `Payment Dispute on Invoice #${reminder.invoice.invoiceNumber}`,
            message: `${reminder.customer?.name || 'Customer'} replied: "${classified.safeReply.slice(0, 120)}". Auto-reminders paused.`,
            actionUrl: '/dashboard/payment-recovery',
          },
        });
      } else if (classified.replyClass === ReplyClass.CLAIMS_PAID) {
        await tx.notification.create({
          data: {
            organizationId: orgId,
            type: 'PAYMENT_CLAIM_VERIFICATION_NEEDED',
            title: `Verify Payment Claim on Invoice #${reminder.invoice.invoiceNumber}`,
            message: `${reminder.customer?.name || 'Customer'} claims payment: "${classified.safeReply.slice(0, 120)}". Invoice stays UNPAID until verified.`,
            actionUrl: '/dashboard/payment-recovery',
          },
        });
      } else if (
        classified.replyClass === ReplyClass.PROMISE_TO_PAY ||
        classified.replyClass === ReplyClass.NEED_TIME
      ) {
        await tx.notification.create({
          data: {
            organizationId: orgId,
            type:
              classified.replyClass === ReplyClass.PROMISE_TO_PAY
                ? 'PAYMENT_PROMISE_RECEIVED'
                : 'PAYMENT_EXTENSION_REQUESTED',
            title:
              classified.replyClass === ReplyClass.PROMISE_TO_PAY
                ? `Payment Promise on Invoice #${reminder.invoice.invoiceNumber}`
                : `Extension Requested on Invoice #${reminder.invoice.invoiceNumber}`,
            message: `${reminder.customer?.name || 'Customer'} replied: "${classified.safeReply.slice(0, 120)}".`,
            actionUrl: '/dashboard/payment-recovery',
          },
        });

        const balance = fromPaise(
          Math.max(0, toPaise(reminder.invoice.amount) - toPaise(reminder.invoice.paidAmount)),
        );
        if (
          balance > 0 &&
          classified.promiseDate &&
          reminder.customer?.whatsappOptIn !== false &&
          !reminder.invoice.remindersPaused &&
          reminder.invoice.status !== InvoiceStatus.PAID &&
          reminder.invoice.status !== InvoiceStatus.CANCELLED
        ) {
          await tx.paymentReminder.create({
            data: {
              organizationId: orgId,
              businessId: reminder.invoice.businessId,
              invoiceId: reminder.invoiceId,
              customerId: reminder.customerId,
              channel: 'WHATSAPP',
              templateName: reminder.templateName,
              scheduleRule: 'AI_PROMISE_FOLLOWUP',
              messageBody: `Namaste ${reminder.customer?.name || 'Customer'}, friendly follow-up for Invoice #${reminder.invoice.invoiceNumber} (₹${balance.toLocaleString('en-IN')}) per promised date ${classified.promiseDate.toISOString().slice(0, 10)}.`,
              scheduledFor: classified.promiseDate,
              ownerApproved: false,
              status: 'AWAITING_OWNER_APPROVAL',
              deliveryStatus: 'AWAITING_OWNER_APPROVAL',
              aiAction: `ai_followup:${classified.category}`,
            },
          });
        }
      }

      return upd;
    });

    if (
      this.queueService &&
      (classified.replyClass === ReplyClass.OPT_OUT ||
        classified.replyClass === ReplyClass.DISPUTE)
    ) {
      await this.queueService.removePendingJobsWhere(
        'payment-recovery',
        (job) =>
          Boolean(
            job.data?.organizationId === orgId &&
              ((reminder.invoiceId && job.data?.invoiceId === reminder.invoiceId) ||
                (reminder.customerId && job.data?.customerId === reminder.customerId)),
          ),
      );
    }

    return {
      ...updated,
      category: classified.category,
      confidence: classified.confidence,
      needsHumanReview: classified.needsHumanReview,
      summary: classified.summary,
    };
  }

  async markReplyReviewed(user: RequestUser, reminderId: string) {
    const orgId = this.ensureOrg(user);
    this.ensureOwnerOrAdminApproval(user);
    const existing = await this.prisma.paymentReminder.findFirst({
      where: { id: reminderId, organizationId: orgId },
    });
    if (!existing) throw new NotFoundException('Reminder not found');

    return this.prisma.paymentReminder.update({
      where: { id: existing.id },
      data: { needsHumanReview: false },
    });
  }

  async cancelReminder(user: RequestUser, reminderId: string) {
    const orgId = this.ensureOrg(user);
    this.ensureOwnerOrAdminApproval(user);
    const reminder = await this.prisma.paymentReminder.findFirst({
      where: { id: reminderId, organizationId: orgId },
      include: { invoice: true },
    });
    if (!reminder) throw new NotFoundException('Reminder not found');
    assertAssignedBusinessAccess(user, reminder.invoice.businessId);

    const updated = await this.prisma.paymentReminder.update({
      where: { id: reminder.id },
      data: {
        status: 'CANCELLED',
        deliveryStatus: 'MANUAL_CANCELLED',
        cancelledAt: new Date(),
        errorMessage: 'Cancelled by owner/admin.',
      },
    });

    await this.queueService?.removePendingJobsWhere(
      'payment-recovery',
      (job) =>
        job.data?.organizationId === orgId && job.data?.reminderId === reminder.id,
    );

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'PAYMENT_REMINDER_CANCELLED',
      entityType: 'PaymentReminder',
      entityId: reminder.id,
    });

    return updated;
  }

  async cancelInvoice(user: RequestUser, invoiceId: string, reason?: string) {
    const orgId = this.ensureOrg(user);
    this.ensureOwnerOrAdminApproval(user);
    const inv = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, organizationId: orgId },
    });
    if (!inv) throw new NotFoundException('Invoice not found');
    assertAssignedBusinessAccess(user, inv.businessId);
    if (inv.status === InvoiceStatus.PAID) {
      throw new BadRequestException('Cannot cancel a fully paid invoice');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const upd = await tx.invoice.update({
        where: { id: inv.id },
        data: {
          status: InvoiceStatus.CANCELLED,
          cancelledAt: new Date(),
          remindersPaused: true,
          notes: reason?.trim() || inv.notes,
        },
      });
      await tx.paymentReminder.updateMany({
        where: {
          organizationId: orgId,
          invoiceId: inv.id,
          status: { in: ['SCHEDULED', 'AWAITING_OWNER_APPROVAL', 'DRAFT'] },
        },
        data: {
          status: 'CANCELLED',
          deliveryStatus: 'INVOICE_CANCELLED',
          cancelledAt: new Date(),
          errorMessage: 'Cancelled automatically because invoice was cancelled.',
        },
      });
      return upd;
    });

    await this.queueService?.removePendingJobsWhere(
      'payment-recovery',
      (job) => job.data?.organizationId === orgId && job.data?.invoiceId === inv.id,
    );

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'INVOICE_CANCELLED',
      entityType: 'Invoice',
      entityId: inv.id,
      afterJson: { reason: reason || null },
    });

    return updated;
  }

  async generateInvoicePdf(user: RequestUser, invoiceId: string): Promise<{ buffer: Buffer; invoiceNumber: string }> {
    const orgId = this.ensureOrg(user);
    const inv = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, organizationId: orgId },
      include: {
        customer: true,
        business: true,
        store: true,
        payments: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
    });
    if (!inv) throw new NotFoundException('Invoice not found');
    assertAssignedBusinessAccess(user, inv.businessId);
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId &&
      user.assignedStoreId !== inv.storeId
    ) {
      throw new ForbiddenException('Access denied for invoices outside your assigned store');
    }

    const balance = fromPaise(Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount)));

    const buffer = await new Promise<Buffer>((resolve) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));

      doc.rect(0, 0, doc.page.width, 84).fill('#071f1a');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text(inv.business?.name || 'ShopGen AI Merchant', 40, 22);
      doc.fillColor('#a7f3d0').font('Helvetica').fontSize(10).text(
        [inv.store?.name, inv.store?.city, inv.business?.gstin ? `GSTIN: ${inv.business.gstin}` : null]
          .filter(Boolean)
          .join(' • '),
        40,
        48,
      );
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(14).text('RECOVERY INVOICE', doc.page.width - 210, 26, {
        width: 170,
        align: 'right',
      });

      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(12).text(`Invoice #${inv.invoiceNumber}`, 40, 108);
      doc.font('Helvetica').fontSize(10).fillColor('#475569');
      doc.text(`Status: ${inv.status}`, 40, 126);
      doc.text(`Due Date: ${inv.dueDate.toISOString().slice(0, 10)}`, 40, 141);
      doc.text(`Issued: ${inv.createdAt.toISOString().slice(0, 10)}`, 40, 156);

      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(11).text('Bill To:', 330, 108);
      doc.font('Helvetica').fontSize(10).fillColor('#334155');
      doc.text(inv.customer?.name || 'Customer', 330, 126);
      if (inv.customer?.phone) doc.text(`Phone: ${inv.customer.phone}`, 330, 141);

      doc.moveTo(40, 185).lineTo(doc.page.width - 40, 185).stroke('#cbd5e1');

      const rows = [
        ['Total Invoice Amount', `INR ${Number(inv.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`],
        ['Amount Paid', `INR ${Number(inv.paidAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`],
        ['Outstanding Balance Due', `INR ${balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`],
      ];
      let y = 205;
      rows.forEach(([label, val], idx) => {
        doc.font(idx === 2 ? 'Helvetica-Bold' : 'Helvetica').fontSize(11).fillColor('#0f172a');
        doc.text(label, 40, y);
        doc.text(val, 320, y, { width: doc.page.width - 360, align: 'right' });
        y += 24;
      });

      if (inv.paymentLinkUrl) {
        y += 10;
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#065f46').text('Merchant Payment Link:', 40, y);
        doc.font('Helvetica').fontSize(9).fillColor('#0f172a').text(inv.paymentLinkUrl, 40, y + 14, {
          width: doc.page.width - 80,
        });
        y += 42;
      }

      if (inv.notes) {
        doc.font('Helvetica').fontSize(9).fillColor('#475569').text(`Notes: ${inv.notes}`, 40, y + 10);
      }

      doc.fontSize(8).fillColor('#64748b').text('Generated by ShopGen AI', 40, doc.page.height - 50, {
        align: 'center',
        width: doc.page.width - 80,
      });
      doc.end();
    });

    return { buffer, invoiceNumber: inv.invoiceNumber };
  }

  async generatePaymentReceiptPdf(
    user: RequestUser,
    invoiceId: string,
    paymentId: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const orgId = this.ensureOrg(user);
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, invoiceId, organizationId: orgId },
      include: {
        invoice: { include: { business: true, store: true } },
        customer: true,
      },
    });
    if (!payment || !payment.invoice) throw new NotFoundException('Payment receipt not found');
    assertAssignedBusinessAccess(user, payment.invoice.businessId);

    const buffer = await new Promise<Buffer>((resolve) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));

      doc.rect(0, 0, doc.page.width, 80).fill('#071f1a');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(18).text(payment.invoice?.business?.name || 'ShopGen AI Merchant', 40, 24);
      doc.fillColor('#a7f3d0').font('Helvetica-Bold').fontSize(12).text('PAYMENT RECEIPT', doc.page.width - 200, 28, {
        width: 160,
        align: 'right',
      });

      doc.fillColor('#0f172a').font('Helvetica').fontSize(11);
      let y = 110;
      const entries = [
        ['Receipt Reference', payment.providerPaymentId || payment.internalOrderId || payment.id],
        ['Invoice Number', `#${payment.invoice?.invoiceNumber}`],
        ['Customer', payment.customer?.name || 'Customer'],
        ['Amount Received', `INR ${Number(payment.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`],
        ['Method / Channel', `${payment.method} (${payment.provider})`],
        ['Status', payment.status],
        ['Paid At', (payment.paidAt || payment.createdAt).toISOString()],
      ];
      for (const [k, v] of entries) {
        doc.font('Helvetica-Bold').text(`${k}:`, 40, y);
        doc.font('Helvetica').text(String(v), 200, y);
        y += 22;
      }
      doc.end();
    });

    return {
      buffer,
      filename: `Receipt-${payment.invoice.invoiceNumber}-${payment.id.slice(0, 8)}.pdf`,
    };
  }

  async shareInvoiceViaWhatsapp(
    user: RequestUser,
    invoiceId: string,
    toPhoneRaw?: string,
  ) {
    const orgId = this.ensureOrg(user);
    const inv = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, organizationId: orgId },
      include: { customer: true, business: true, store: true },
    });
    if (!inv) throw new NotFoundException('Invoice not found');
    assertAssignedBusinessAccess(user, inv.businessId);
    if (inv.customer && !inv.customer.whatsappOptIn) {
      throw new BadRequestException('Customer has opted out of WhatsApp messages');
    }

    const recipientPhone = toPhoneRaw?.trim() || inv.customer?.phone;
    const { buffer } = await this.generateInvoicePdf(user, invoiceId);
    const balance = fromPaise(Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount)));

    const res = await this.whatsappService.sendInvoiceDocument({
      organizationId: orgId,
      businessId: inv.businessId,
      invoiceId: inv.id,
      customerId: inv.customerId,
      toPhoneRaw: recipientPhone,
      customerName: inv.customer?.name || 'Customer',
      storeName: inv.business?.name || inv.store?.name || 'ShopGen AI Merchant',
      storePhone: inv.store?.phone || inv.business?.phone,
      invoiceNumber: inv.invoiceNumber,
      saleDate: inv.createdAt,
      grandTotal: balance > 0 ? balance : Number(inv.amount),
      paymentMode: inv.status,
      itemsSummary: inv.paymentLinkUrl
        ? [`Payment Link: ${inv.paymentLinkUrl}`]
        : [],
      pdfBuffer: buffer,
      filename: `Invoice-${inv.invoiceNumber}.pdf`,
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'INVOICE_WHATSAPP_SHARED',
      entityType: 'Invoice',
      entityId: inv.id,
      afterJson: { sent: res.sent, mode: res.mode, externalMessageId: res.externalMessageId },
    });

    return res;
  }

  // ===== Business-Scoped Customer Payment Links (Separate from ₹299 SaaS Subscription) =====

  async listMerchantPaymentConfigs(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    const scopedBusinessId =
      user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId
        ? user.assignedBusinessId
        : undefined;

    const businesses = await this.prisma.business.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        ...(scopedBusinessId ? { id: scopedBusinessId } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });

    return businesses.map((b) => ({
      businessId: b.id,
      businessName: b.name,
      paymentProviderMode: b.paymentProviderMode,
      merchantUpiId: b.merchantUpiId,
      merchantPayeeName: b.merchantPayeeName,
      hasRazorpayKeys: Boolean(b.encryptedRazorpayKeyId && b.encryptedRazorpayKeySecret),
      hasWebhookSecret: Boolean(b.encryptedRazorpayWebhookSec),
    }));
  }

  async updateMerchantPaymentConfig(
    user: RequestUser,
    businessId: string,
    dto: {
      merchantUpiId?: string;
      merchantPayeeName?: string;
      razorpayKeyId?: string;
      razorpayKeySecret?: string;
      razorpayWebhookSecret?: string;
      paymentProviderMode?: 'UPI_VPA' | 'RAZORPAY_MERCHANT' | 'NOT_CONFIGURED';
    },
  ) {
    const orgId = this.ensureOrg(user);
    this.ensureOwnerOrAdminApproval(user);
    assertAssignedBusinessAccess(user, businessId);

    const biz = await this.prisma.business.findFirst({
      where: { id: businessId, organizationId: orgId, deletedAt: null },
    });
    if (!biz) throw new NotFoundException('Business not found');

    const hasRzp =
      Boolean(dto.razorpayKeyId?.trim() && dto.razorpayKeySecret?.trim()) ||
      Boolean(biz.encryptedRazorpayKeyId && biz.encryptedRazorpayKeySecret);
    const upi =
      dto.merchantUpiId !== undefined ? dto.merchantUpiId.trim() || null : biz.merchantUpiId;

    const nextMode =
      dto.paymentProviderMode ||
      (hasRzp ? 'RAZORPAY_MERCHANT' : upi ? 'UPI_VPA' : 'NOT_CONFIGURED');

    const updated = await this.prisma.business.update({
      where: { id: biz.id },
      data: {
        merchantUpiId: upi,
        merchantPayeeName:
          dto.merchantPayeeName !== undefined
            ? dto.merchantPayeeName.trim() || null
            : biz.merchantPayeeName || biz.name,
        paymentProviderMode: nextMode,
        ...(dto.razorpayKeyId?.trim()
          ? { encryptedRazorpayKeyId: encryptSecret(dto.razorpayKeyId.trim()) }
          : {}),
        ...(dto.razorpayKeySecret?.trim()
          ? { encryptedRazorpayKeySecret: encryptSecret(dto.razorpayKeySecret.trim()) }
          : {}),
        ...(dto.razorpayWebhookSecret?.trim()
          ? { encryptedRazorpayWebhookSec: encryptSecret(dto.razorpayWebhookSecret.trim()) }
          : {}),
      },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'MERCHANT_PAYMENT_CONFIG_UPDATED',
      entityType: 'Business',
      entityId: biz.id,
      afterJson: {
        paymentProviderMode: updated.paymentProviderMode,
        hasUpi: Boolean(updated.merchantUpiId),
        hasRazorpayKeys: Boolean(updated.encryptedRazorpayKeyId),
      },
    });

    return {
      businessId: updated.id,
      businessName: updated.name,
      paymentProviderMode: updated.paymentProviderMode,
      merchantUpiId: updated.merchantUpiId,
      merchantPayeeName: updated.merchantPayeeName,
      hasRazorpayKeys: Boolean(updated.encryptedRazorpayKeyId && updated.encryptedRazorpayKeySecret),
      hasWebhookSecret: Boolean(updated.encryptedRazorpayWebhookSec),
    };
  }

  async createInvoicePaymentLink(user: RequestUser, invoiceId: string) {
    const orgId = this.ensureOrg(user);
    this.ensureOwnerOrAdminApproval(user);

    const inv = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, organizationId: orgId },
      include: { customer: true, business: true },
    });
    if (!inv) throw new NotFoundException('Invoice not found');
    assertAssignedBusinessAccess(user, inv.businessId);
    if (inv.status === InvoiceStatus.PAID || inv.status === InvoiceStatus.CANCELLED) {
      throw new BadRequestException(`Cannot create payment link for a ${inv.status.toLowerCase()} invoice`);
    }

    const balancePaise = Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount));
    if (balancePaise <= 0) {
      throw new BadRequestException('Invoice has zero outstanding balance');
    }
    const balanceInr = fromPaise(balancePaise);

    const biz = inv.business;
    const hasBusinessRzp = Boolean(
      biz.encryptedRazorpayKeyId && biz.encryptedRazorpayKeySecret,
    );

    if (hasBusinessRzp) {
      const keyId = decryptSecret(biz.encryptedRazorpayKeyId!);
      const keySecret = decryptSecret(biz.encryptedRazorpayKeySecret!);
      const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

      const resp = await fetch('https://api.razorpay.com/v1/payment_links', {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          amount: balancePaise,
          currency: 'INR',
          accept_partial: true,
          first_min_partial_amount: Math.min(balancePaise, 100),
          description: `${biz.name} Invoice #${inv.invoiceNumber}`,
          customer: {
            name: inv.customer?.name || 'Customer',
            contact: inv.customer?.phone || undefined,
            email: inv.customer?.email || undefined,
          },
          notes: {
            flowType: 'CUSTOMER_INVOICE_PAYMENT',
            organizationId: orgId,
            businessId: inv.businessId,
            invoiceId: inv.id,
            invoiceNumber: inv.invoiceNumber,
          },
        }),
      });
      const body: any = await resp.json().catch(() => ({}));
      if (!resp.ok || !body?.short_url) {
        throw new BadRequestException(
          body?.error?.description ||
            body?.error?.message ||
            `Business Razorpay payment link creation failed (HTTP ${resp.status})`,
        );
      }

      const updated = await this.prisma.invoice.update({
        where: { id: inv.id },
        data: {
          paymentLinkUrl: String(body.short_url),
          paymentLinkId: String(body.id || ''),
          paymentLinkStatus: 'CREATED',
        },
      });

      await this.auditService.log({
        organizationId: orgId,
        actorId: user.id,
        actorRole: user.tenantRole || user.globalRole,
        action: 'INVOICE_PAYMENT_LINK_CREATED',
        entityType: 'Invoice',
        entityId: inv.id,
        afterJson: { provider: 'BUSINESS_RAZORPAY_LINK', paymentLinkId: body.id, amountInr: balanceInr },
      });

      return {
        provider: 'BUSINESS_RAZORPAY_LINK',
        invoiceId: inv.id,
        amountInr: balanceInr,
        paymentLinkUrl: updated.paymentLinkUrl,
        paymentLinkId: updated.paymentLinkId,
        separatedFromSaasBilling: true,
      };
    }

    if (biz.merchantUpiId) {
      const upiUrl = `upi://pay?pa=${encodeURIComponent(biz.merchantUpiId)}&pn=${encodeURIComponent(
        biz.merchantPayeeName || biz.name,
      )}&am=${balanceInr.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`INV-${inv.invoiceNumber}`)}`;

      const updated = await this.prisma.invoice.update({
        where: { id: inv.id },
        data: {
          paymentLinkUrl: upiUrl,
          paymentLinkId: `upi_${inv.invoiceNumber}_${Date.now()}`,
          paymentLinkStatus: 'CREATED',
        },
      });

      return {
        provider: 'BUSINESS_UPI_INTENT',
        invoiceId: inv.id,
        amountInr: balanceInr,
        paymentLinkUrl: updated.paymentLinkUrl,
        paymentLinkId: updated.paymentLinkId,
        separatedFromSaasBilling: true,
      };
    }

    throw new ServiceUnavailableException({
      code: 'BUSINESS_PAYMENT_PROVIDER_NOT_CONFIGURED',
      message:
        'Configure this business’s own Razorpay Merchant keys or Business UPI ID before generating customer invoice payment links. Customer collections are strictly separated from ShopGen AI SaaS subscription billing.',
    });
  }

  async handleBusinessRazorpayWebhook(
    businessId: string,
    rawBody: string,
    signatureHeader?: string,
    eventIdHeader?: string,
  ) {
    const biz = await this.prisma.withFounderContext((tx) =>
      tx.business.findUnique({ where: { id: businessId } }),
    );
    if (!biz || biz.deletedAt) {
      throw new NotFoundException('Business merchant configuration not found');
    }
    if (!biz.encryptedRazorpayWebhookSec) {
      throw new ServiceUnavailableException(
        'Business Razorpay webhook secret is not configured',
      );
    }
    if (!signatureHeader) {
      throw new BadRequestException('Missing X-Razorpay-Signature header');
    }

    const webhookSecret = decryptSecret(biz.encryptedRazorpayWebhookSec);
    const expectedHex = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const suppliedBuf = Buffer.from(signatureHeader.trim(), 'hex');
    if (
      expectedBuf.length === 0 ||
      expectedBuf.length !== suppliedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, suppliedBuf)
    ) {
      throw new BadRequestException('Invalid business Razorpay webhook signature');
    }

    const payload = JSON.parse(rawBody);
    const eventType = String(payload?.event || '');
    const payEntity = payload?.payload?.payment?.entity;
    const linkEntity = payload?.payload?.payment_link?.entity;
    const notes = {
      ...(linkEntity?.notes || {}),
      ...(payEntity?.notes || {}),
    };

    const invoiceId = notes.invoiceId ? String(notes.invoiceId) : null;
    if (!invoiceId || notes.businessId !== businessId || notes.organizationId !== biz.organizationId) {
      return { ignored: true, reason: 'No matching business invoice metadata' };
    }

    const providerPaymentId = payEntity?.id ? String(payEntity.id) : null;
    const eventKey = `biz_inv_wh:${eventIdHeader?.trim() || crypto.createHash('sha256').update(rawBody).digest('hex')}`;

    const claimed = await this.prisma
      .withFounderContext((tx) =>
        tx.billingWebhookEvent.create({
          data: {
            eventKey,
            eventType: `BUSINESS_INVOICE_${eventType}`,
            organizationId: biz.organizationId,
          },
        }),
      )
      .then(() => true)
      .catch((err) => {
        if (err?.code === 'P2002') return false;
        throw err;
      });

    if (!claimed) {
      return { deduplicated: true, invoiceId };
    }

    if (!['payment_link.paid', 'payment_link.partially_paid', 'payment.captured'].includes(eventType)) {
      return { ignored: true, eventType };
    }

    const paidPaise = Number(payEntity?.amount || 0);
    if (!Number.isFinite(paidPaise) || paidPaise <= 0 || !providerPaymentId) {
      throw new BadRequestException('Invalid verified gateway payment amount or reference');
    }

    const result = await this.prisma.withTenantContext(
      biz.organizationId,
      false,
      async (tx) => {
        const dup = await tx.payment.findUnique({ where: { providerPaymentId } });
        if (dup) {
          throw new ConflictException('Duplicate invoice payment reference rejected');
        }

        await tx.$executeRaw`SELECT 1 FROM "invoices" WHERE id = ${invoiceId}::uuid FOR UPDATE`;
        const inv = await tx.invoice.findFirst({
          where: { id: invoiceId, organizationId: biz.organizationId, businessId },
        });
        if (!inv) throw new NotFoundException('Invoice not found for business');

        const remainingPaise = Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount));
        const appliedPaise = Math.min(paidPaise, remainingPaise);
        if (appliedPaise <= 0) {
          return { invoice: inv, appliedPaise: 0 };
        }

        const newPaidPaise = toPaise(inv.paidAmount) + appliedPaise;
        const nextStatus =
          newPaidPaise >= toPaise(inv.amount) ? InvoiceStatus.PAID : InvoiceStatus.PARTIAL;

        await tx.payment.create({
          data: {
            organizationId: biz.organizationId,
            businessId,
            invoiceId: inv.id,
            customerId: inv.customerId,
            amount: fromPaise(appliedPaise),
            method: payEntity?.method ? String(payEntity.method).toUpperCase() : 'UPI',
            provider: 'BUSINESS_RAZORPAY_LINK',
            providerOrderId: linkEntity?.id ? String(linkEntity.id) : null,
            providerPaymentId,
            status: 'CAPTURED',
            paidAt: new Date(),
            notes: `Verified via Business Razorpay webhook (${eventType})`,
          },
        });

        if (inv.customerId) {
          const cust = await tx.customer.findUnique({ where: { id: inv.customerId } });
          if (cust) {
            await tx.customer.update({
              where: { id: cust.id },
              data: {
                outstandingBalance: fromPaise(
                  Math.max(0, toPaise(cust.outstandingBalance) - appliedPaise),
                ),
              },
            });
          }
        }

        const updatedInv = await tx.invoice.update({
          where: { id: inv.id },
          data: {
            paidAmount: fromPaise(newPaidPaise),
            status: nextStatus,
            paymentLinkStatus: nextStatus === InvoiceStatus.PAID ? 'PAID' : 'PARTIAL',
          },
        });

        if (nextStatus === InvoiceStatus.PAID) {
          await tx.paymentReminder.updateMany({
            where: {
              organizationId: biz.organizationId,
              invoiceId: inv.id,
              status: { in: ['SCHEDULED', 'AWAITING_OWNER_APPROVAL', 'DRAFT'] },
            },
            data: {
              status: 'CANCELLED',
              deliveryStatus: 'PAID_CANCELLED',
              cancelledAt: new Date(),
              errorMessage: 'Cancelled automatically after verified payment link settlement.',
            },
          });
        }

        return { invoice: updatedInv, appliedPaise };
      },
    );

    if (result.invoice.status === InvoiceStatus.PAID) {
      await this.queueService?.removePendingJobsWhere(
        'payment-recovery',
        (job) =>
          job.data?.organizationId === biz.organizationId && job.data?.invoiceId === invoiceId,
      );
    }

    return {
      reconciled: true,
      invoiceId,
      status: result.invoice.status,
      appliedInr: fromPaise(result.appliedPaise),
    };
  }
}
