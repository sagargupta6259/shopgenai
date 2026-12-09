import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InvoiceStatus, MovementType, PaymentMode, Prisma, TenantRole } from '@prisma/client';
import * as fs from 'fs';
import PDFDocument = require('pdfkit');
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestUser } from '../auth/auth.types';
import { fromPaise, toPaise } from '../common/money.util';
import {
  assertAssignedBusinessAccess,
  resolveScopedBusinessId,
} from '../common/tenant-scope.util';
import { StorageService } from '../storage/storage.module';
import { WhatsappService } from '../invoices/whatsapp.service';

@Injectable()
export class SalesService {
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

  private async recalculateDailySummary(
    tx: any,
    organizationId: string,
    businessId: string,
    storeId: string,
    date: Date,
  ) {
    const dayStart = new Date(date);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);

    const [sales, returns, expenses] = await Promise.all([
      tx.sale.findMany({
        where: {
          organizationId,
          storeId,
          saleDate: { gte: dayStart, lt: dayEnd },
        },
        include: { items: true },
      }),
      tx.return.findMany({
        where: {
          organizationId,
          storeId,
          createdAt: { gte: dayStart, lt: dayEnd },
        },
      }),
      tx.expense.findMany({
        where: {
          organizationId,
          storeId,
          expenseDate: { gte: dayStart, lt: dayEnd },
        },
      }),
    ]);

    let grossSalesPaise = 0;
    let discountsPaise = 0;
    let cogsPaise = 0;

    for (const sale of sales) {
      grossSalesPaise += toPaise(sale.subtotal) + toPaise(sale.taxAmount);
      discountsPaise += toPaise(sale.discountAmount);
      cogsPaise += toPaise(sale.totalCogs);
    }

    let returnsPaise = 0;
    let returnCogsPaise = 0;
    for (const r of returns) {
      returnsPaise += toPaise(r.refundAmount);
      returnCogsPaise += toPaise(r.cogsReversed);
    }

    const expensesPaise = expenses.reduce((sum: number, e: any) => sum + toPaise(e.amount), 0);
    const revenuePaise = grossSalesPaise - returnsPaise - discountsPaise;
    const netCogsPaise = cogsPaise - returnCogsPaise;
    const grossProfitPaise = revenuePaise - netCogsPaise;
    const netProfitPaise = grossProfitPaise - expensesPaise;

    await tx.dailySummary.upsert({
      where: { storeId_summaryDate: { storeId, summaryDate: dayStart } },
      update: {
        grossSales: fromPaise(grossSalesPaise),
        returnsAmount: fromPaise(returnsPaise),
        discountsAmount: fromPaise(discountsPaise),
        revenue: fromPaise(revenuePaise),
        cogs: fromPaise(netCogsPaise),
        grossProfit: fromPaise(grossProfitPaise),
        expenses: fromPaise(expensesPaise),
        netProfit: fromPaise(netProfitPaise),
        orderCount: sales.length,
      },
      create: {
        organizationId,
        businessId,
        storeId,
        summaryDate: dayStart,
        grossSales: fromPaise(grossSalesPaise),
        returnsAmount: fromPaise(returnsPaise),
        discountsAmount: fromPaise(discountsPaise),
        revenue: fromPaise(revenuePaise),
        cogs: fromPaise(netCogsPaise),
        grossProfit: fromPaise(grossProfitPaise),
        expenses: fromPaise(expensesPaise),
        netProfit: fromPaise(netProfitPaise),
        orderCount: sales.length,
      },
    });
  }

  async listSales(
    user: RequestUser,
    query: { storeId?: string; from?: string; to?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const where: any = { organizationId: orgId };
    if (query.storeId) where.storeId = query.storeId;
    if (user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId) {
      where.businessId = user.assignedBusinessId;
    }
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId
    ) {
      where.storeId = user.assignedStoreId;
    }
    if (query.from || query.to) {
      where.saleDate = {};
      if (query.from) where.saleDate.gte = new Date(query.from);
      if (query.to) where.saleDate.lte = new Date(query.to);
    }

    const sales = await this.prisma.sale.findMany({
      where,
      orderBy: { saleDate: 'desc' },
      take: 100,
      include: {
        store: { select: { id: true, name: true, city: true } },
        customer: { select: { id: true, name: true, phone: true } },
        items: { include: { product: { select: { id: true, name: true, sku: true } } } },
        returns: true,
      },
    });

    if (user.tenantRole === TenantRole.STAFF) {
      return sales.map((s) => ({
        ...s,
        totalCogs: undefined,
        grossProfit: undefined,
        items: s.items.map((i) => ({ ...i, cogsSnapshot: undefined })),
      }));
    }

    return sales;
  }

  private formatSaleResponse(user: RequestUser, sale: any) {
    if (user.tenantRole === TenantRole.STAFF) {
      return {
        ...sale,
        totalCogs: undefined,
        grossProfit: undefined,
        items: (sale.items || []).map((i: any) => ({ ...i, cogsSnapshot: undefined })),
      };
    }
    return {
      ...sale,
      saleId: sale.id,
      revenue: Number(sale.totalAmount),
      cogs: Number(sale.totalCogs),
      grossProfit: Number(sale.grossProfit),
      invoicePdfUrl: sale.invoicePdfKey ? `/api/files/${sale.invoicePdfKey}` : null,
    };
  }

  private async findSaleByIdempotencyKey(organizationId: string, idempotencyKey: string) {
    return this.prisma.sale.findUnique({
      where: {
        organizationId_idempotencyKey: {
          organizationId,
          idempotencyKey,
        },
      },
      include: {
        items: { include: { product: { select: { id: true, name: true, sku: true, taxRate: true } } } },
        store: { select: { id: true, name: true, city: true, address: true, phone: true } },
        business: { select: { id: true, name: true, phone: true, email: true, address: true, gstin: true } },
        customer: true,
      },
    });
  }

  async createSale(
    user: RequestUser,
    dto: {
      storeId: string;
      customerId?: string;
      customerName?: string;
      customerPhone?: string;
      discount?: number;
      paymentMode: PaymentMode;
      saleDate?: string;
      idempotencyKey?: string;
      items: Array<{ productId: string; qty: number; price?: number; discount?: number }>;
    },
  ) {
    const orgId = this.ensureOrg(user);
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Sale must contain at least one item');
    }

    const rawCustomerName = dto.customerName?.trim() || null;
    const rawCustomerPhone = dto.customerPhone?.trim() || null;
    let normalizedMobile: { e164Digits: string; tenDigits: string; formattedPlus91: string } | null = null;
    if (rawCustomerPhone) {
      normalizedMobile = this.whatsappService.validateAndNormalizeIndianMobile(rawCustomerPhone);
      if (!normalizedMobile) {
        throw new BadRequestException(
          'Please enter a valid 10-digit Indian mobile number starting with 6-9',
        );
      }
    }

    const idempotencyKey = dto.idempotencyKey?.trim() || null;
    if (idempotencyKey) {
      const existingSale = await this.findSaleByIdempotencyKey(orgId, idempotencyKey);
      if (existingSale) {
        return this.formatSaleResponse(user, existingSale);
      }
    }

    const store = await this.prisma.store.findFirst({
      where: { id: dto.storeId, organizationId: orgId, deletedAt: null },
    });
    if (!store) throw new NotFoundException('Store not found');
    assertAssignedBusinessAccess(user, store.businessId);

    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId &&
      user.assignedStoreId !== store.id
    ) {
      throw new ForbiddenException('You can only bill for your assigned store');
    }

    if (dto.discount !== undefined && (!Number.isFinite(Number(dto.discount)) || Number(dto.discount) < 0)) {
      throw new BadRequestException('Order discount cannot be negative');
    }

    if (!Object.values(PaymentMode).includes(dto.paymentMode)) {
      throw new BadRequestException('Invalid payment mode');
    }

    const saleDate = dto.saleDate ? new Date(dto.saleDate) : new Date();
    const allowPriceOverride = user.tenantRole !== TenantRole.STAFF;

    let createdSale: any;
    let idempotencyHit = false;
    try {
      createdSale = await this.prisma.$transaction(async (tx) => {
      let resolvedCustomerId: string | null = dto.customerId || null;
      let resolvedCustomerName: string | null = rawCustomerName;
      let resolvedCustomerPhone: string | null = normalizedMobile?.formattedPlus91 || null;

      if (resolvedCustomerId) {
        const custCheck = await tx.customer.findFirst({
          where: { id: resolvedCustomerId, organizationId: orgId, deletedAt: null },
        });
        if (!custCheck) {
          throw new NotFoundException('Customer not found in this organization');
        }
        resolvedCustomerName = rawCustomerName || custCheck.name;
        if (!resolvedCustomerPhone && custCheck.phone) {
          const custPhoneNorm = this.whatsappService.validateAndNormalizeIndianMobile(custCheck.phone);
          resolvedCustomerPhone = custPhoneNorm?.formattedPlus91 || custCheck.phone;
        }
        if (normalizedMobile && !custCheck.phone) {
          await tx.customer.update({
            where: { id: custCheck.id },
            data: { phone: normalizedMobile.formattedPlus91, whatsappOptIn: true },
          });
        }
      } else if (normalizedMobile) {
        const existingCustomer = await tx.customer.findFirst({
          where: {
            organizationId: orgId,
            businessId: store.businessId,
            deletedAt: null,
            OR: [
              { phone: normalizedMobile.formattedPlus91 },
              { phone: normalizedMobile.e164Digits },
              { phone: normalizedMobile.tenDigits },
              { phone: { endsWith: normalizedMobile.tenDigits } },
            ],
          },
        });
        if (existingCustomer) {
          resolvedCustomerId = existingCustomer.id;
          resolvedCustomerName = rawCustomerName || existingCustomer.name;
        } else {
          const newCust = await tx.customer.create({
            data: {
              organizationId: orgId,
              businessId: store.businessId,
              storeId: store.id,
              name: rawCustomerName || `Customer ${normalizedMobile.tenDigits}`,
              phone: normalizedMobile.formattedPlus91,
              whatsappOptIn: true,
            },
          });
          resolvedCustomerId = newCust.id;
          resolvedCustomerName = newCust.name;
        }
      }

      let subtotalPaise = 0;
      let taxTotalPaise = 0;
      let totalCogsPaise = 0;

      const preparedItems: Array<{
        productId: string;
        qty: number;
        unitPrice: number;
        discountAmount: number;
        taxRate: number;
        taxAmount: number;
        cogsSnapshot: number;
        lineTotal: number;
      }> = [];

      for (const item of dto.items) {
        const qty = Number(item.qty);
        if (!Number.isInteger(qty) || qty <= 0) {
          throw new BadRequestException('Quantity must be a positive integer');
        }
        if (item.discount !== undefined && (!Number.isFinite(Number(item.discount)) || Number(item.discount) < 0)) {
          throw new BadRequestException('Item discount cannot be negative');
        }
        if (allowPriceOverride && item.price !== undefined && (!Number.isFinite(Number(item.price)) || Number(item.price) < 0)) {
          throw new BadRequestException('Item price cannot be negative');
        }

        const product = await tx.product.findFirst({
          where: { id: item.productId, organizationId: orgId, deletedAt: null },
        });
        if (!product) throw new NotFoundException(`Product ${item.productId} not found`);
        if (product.businessId !== store.businessId) {
          throw new BadRequestException(
            `Product "${product.name}" belongs to a different business than store "${store.name}"`,
          );
        }

        const storePrice = await tx.storeProductPrice.findUnique({
          where: { storeId_productId: { storeId: store.id, productId: product.id } },
        });

        // If store-level stock record exists, enforce store stock before global check
        if (storePrice && storePrice.availableQty < qty) {
          throw new BadRequestException(
            `Insufficient stock in ${store.name} for ${product.name} (available: ${storePrice.availableQty}, requested: ${qty})`,
          );
        }

        const prodDec = await tx.product.updateMany({
          where: { id: product.id, availableQty: { gte: qty } },
          data: { availableQty: { decrement: qty } },
        });
        if (prodDec.count === 0) {
          throw new BadRequestException(
            `Insufficient stock for ${product.name} (available: ${product.availableQty}, requested: ${qty})`,
          );
        }

        if (storePrice) {
          const storeDec = await tx.storeProductPrice.updateMany({
            where: { id: storePrice.id, availableQty: { gte: qty } },
            data: { availableQty: { decrement: qty } },
          });
          if (storeDec.count === 0) {
            throw new BadRequestException(
              `Insufficient stock in ${store.name} for ${product.name}`,
            );
          }
        }

        const unitPrice =
          allowPriceOverride && item.price !== undefined
            ? fromPaise(toPaise(item.price))
            : Number(storePrice?.sellingPrice ?? product.sellingPrice);
        const unitCost = Number(storePrice?.avgCost ?? product.avgCost);

        const unitPricePaise = toPaise(unitPrice);
        const lineDiscountPaise = toPaise(item.discount || 0);
        if (lineDiscountPaise > unitPricePaise * qty) {
          throw new BadRequestException(`Item discount cannot exceed line amount for ${product.name}`);
        }
        const lineSubPaise = unitPricePaise * qty - lineDiscountPaise;
        const taxRate = Number(product.taxRate || 0);
        const lineTaxPaise = Math.round((Math.max(0, lineSubPaise) * taxRate) / 100);
        const lineTotalPaise = Math.max(0, lineSubPaise) + lineTaxPaise;
        const lineCogsPaise = toPaise(unitCost) * qty;

        subtotalPaise += unitPricePaise * qty;
        taxTotalPaise += lineTaxPaise;
        totalCogsPaise += lineCogsPaise;

        preparedItems.push({
          productId: product.id,
          qty,
          unitPrice,
          discountAmount: fromPaise(lineDiscountPaise),
          taxRate,
          taxAmount: fromPaise(lineTaxPaise),
          cogsSnapshot: fromPaise(lineCogsPaise),
          lineTotal: fromPaise(lineTotalPaise),
        });

        // Deduct from oldest inventory batches (FIFO batch tracking for expiry)
        let remainingToDeduct = qty;
        const batches = await tx.inventoryBatch.findMany({
          where: { organizationId: orgId, storeId: store.id, productId: product.id, qtyLeft: { gt: 0 } },
          orderBy: { createdAt: 'asc' },
        });
        for (const batch of batches) {
          if (remainingToDeduct <= 0) break;
          const take = Math.min(batch.qtyLeft, remainingToDeduct);
          await tx.inventoryBatch.update({
            where: { id: batch.id },
            data: { qtyLeft: { decrement: take } },
          });
          remainingToDeduct -= take;
        }

        await tx.inventoryMovement.create({
          data: {
            organizationId: orgId,
            storeId: store.id,
            productId: product.id,
            type: MovementType.SALE,
            qtyDelta: -qty,
            unitCost,
            notes: 'POS Sale deduction',
          },
        });
      }

      const orderDiscountPaise = toPaise(dto.discount || 0);
      const itemDiscountsPaise = preparedItems.reduce(
        (sum, i) => sum + toPaise(i.discountAmount),
        0,
      );
      const totalDiscountPaise = orderDiscountPaise + itemDiscountsPaise;
      if (totalDiscountPaise > subtotalPaise + taxTotalPaise) {
        throw new BadRequestException('Total discount cannot exceed bill total');
      }
      const totalAmountPaise = Math.max(
        0,
        subtotalPaise + taxTotalPaise - totalDiscountPaise,
      );
      const grossProfitPaise = totalAmountPaise - totalCogsPaise;

      const invoiceNumber = `SG-${Date.now().toString().slice(-8)}-${Math.floor(Math.random() * 900 + 100)}`;
      const isCredit = dto.paymentMode === PaymentMode.CREDIT;

      const sale = await tx.sale.create({
        data: {
          organizationId: orgId,
          businessId: store.businessId,
          storeId: store.id,
          customerId: resolvedCustomerId,
          customerName: resolvedCustomerName,
          customerPhone: resolvedCustomerPhone,
          invoiceNumber,
          idempotencyKey,
          saleDate,
          subtotal: fromPaise(subtotalPaise),
          discountAmount: fromPaise(totalDiscountPaise),
          taxAmount: fromPaise(taxTotalPaise),
          totalAmount: fromPaise(totalAmountPaise),
          totalCogs: fromPaise(totalCogsPaise),
          grossProfit: fromPaise(grossProfitPaise),
          paymentMode: dto.paymentMode,
          paymentStatus: isCredit ? 'CREDIT_PENDING' : 'PAID',
          createdById: user.id,
          items: {
            create: preparedItems.map((i) => ({
              organizationId: orgId,
              productId: i.productId,
              qty: i.qty,
              unitPrice: i.unitPrice,
              discountAmount: i.discountAmount,
              taxRate: i.taxRate,
              taxAmount: i.taxAmount,
              cogsSnapshot: i.cogsSnapshot,
              lineTotal: i.lineTotal,
            })),
          },
        },
        include: {
          items: { include: { product: { select: { id: true, name: true, sku: true, taxRate: true } } } },
          store: { select: { id: true, name: true, city: true, address: true, phone: true } },
          business: { select: { id: true, name: true, phone: true, email: true, address: true, gstin: true } },
          customer: true,
        },
      });

      if (resolvedCustomerId) {
        const cust = await tx.customer.findUnique({ where: { id: resolvedCustomerId } });
        if (cust) {
          const newOrderCount = cust.orderCount + 1;
          const newTotalSpent = fromPaise(toPaise(cust.totalSpent) + totalAmountPaise);
          const segment =
            newTotalSpent >= 25000 ? 'VIP' : newOrderCount >= 3 ? 'REPEAT_BUYER' : 'REGULAR';
          await tx.customer.update({
            where: { id: cust.id },
            data: {
              totalSpent: newTotalSpent,
              orderCount: newOrderCount,
              lastOrderAt: saleDate,
              segment,
              ...(isCredit
                ? { outstandingBalance: { increment: fromPaise(totalAmountPaise) } }
                : {}),
            },
          });
        }

        if (isCredit) {
          const dueDate = new Date(saleDate.getTime() + 15 * 24 * 60 * 60 * 1000);
          await tx.invoice.create({
            data: {
              organizationId: orgId,
              businessId: store.businessId,
              storeId: store.id,
              customerId: resolvedCustomerId,
              invoiceNumber,
              amount: fromPaise(totalAmountPaise),
              paidAmount: 0,
              dueDate,
              status: InvoiceStatus.PENDING,
              confirmedByOwner: true,
            },
          });
        }
      }

      await this.recalculateDailySummary(
        tx,
        orgId,
        store.businessId,
        store.id,
        saleDate,
      );

      return sale;
    });
    } catch (err) {
      if (
        idempotencyKey &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const existingSale = await this.findSaleByIdempotencyKey(orgId, idempotencyKey);
        if (existingSale) {
          idempotencyHit = true;
          createdSale = existingSale;
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }

    if (!idempotencyHit) {
      await this.auditService.log({
        organizationId: orgId,
        actorId: user.id,
        actorRole: user.tenantRole || user.globalRole,
        action: 'SALE_CREATED',
        entityType: 'Sale',
        entityId: createdSale.id,
        afterJson: {
          invoiceNumber: createdSale.invoiceNumber,
          revenue: createdSale.totalAmount,
          paymentMode: createdSale.paymentMode,
          customerPhone: createdSale.customerPhone,
        },
      });
    }

    try {
      const persisted = await this.ensureSaleInvoicePdf(user, createdSale.id);
      createdSale = persisted.sale;
    } catch {
      // Non-fatal: PDF can also be generated on demand if storage fails transiently
    }

    return this.formatSaleResponse(user, createdSale);
  }

  async returnSaleItem(
    user: RequestUser,
    saleId: string,
    dto: { saleItemId: string; qty: number; restockFlag?: boolean; reason?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const qty = Number(dto.qty);
    if (!Number.isInteger(qty) || qty <= 0) {
      throw new BadRequestException('Return quantity must be a positive integer');
    }

    const saleHeader = await this.prisma.sale.findFirst({
      where: { id: saleId, organizationId: orgId },
      select: { id: true, businessId: true, storeId: true, saleDate: true, totalAmount: true },
    });
    if (!saleHeader) throw new NotFoundException('Sale not found');
    assertAssignedBusinessAccess(user, saleHeader.businessId);

    if (
      user.tenantRole === TenantRole.STORE_MANAGER &&
      user.assignedStoreId &&
      user.assignedStoreId !== saleHeader.storeId
    ) {
      throw new ForbiddenException('Store managers can only process returns for their assigned store');
    }

    const restockFlag = dto.restockFlag !== false;

    const ret = await this.prisma.$transaction(async (tx) => {
      // Lock the sale item row inside the transaction so concurrent return requests cannot double-refund
      await tx.$executeRaw`SELECT 1 FROM "sale_items" WHERE id = ${dto.saleItemId}::uuid FOR UPDATE`;

      const sale = await tx.sale.findFirst({
        where: { id: saleId, organizationId: orgId },
        include: { items: { include: { returns: true } } },
      });
      if (!sale) throw new NotFoundException('Sale not found');

      const saleItem = sale.items.find((i) => i.id === dto.saleItemId);
      if (!saleItem) throw new NotFoundException('Sale item not found');

      const alreadyReturnedQty = saleItem.returns.reduce((s, r) => s + r.qty, 0);
      const remainingQty = saleItem.qty - alreadyReturnedQty;
      if (qty > remainingQty) {
        throw new BadRequestException(
          remainingQty <= 0
            ? 'All units of this item have already been returned'
            : `Only ${remainingQty} unit(s) remaining eligible for return`,
        );
      }

      // Prorate order-level discount across items so revenue = sales - returns - discounts avoids double deduction
      const totalLineTotalsPaise = sale.items.reduce((s, i) => s + toPaise(i.lineTotal), 0);
      const saleNetPaidPaise = toPaise(sale.totalAmount);
      const itemNetPaidPaise =
        totalLineTotalsPaise > 0
          ? Math.round(toPaise(saleItem.lineTotal) * (saleNetPaidPaise / totalLineTotalsPaise))
          : 0;

      const alreadyReturnedRevPaise = saleItem.returns.reduce(
        (s, r) => s + toPaise(r.refundAmount),
        0,
      );
      const alreadyReturnedCogsPaise = saleItem.returns.reduce(
        (s, r) => s + toPaise(r.cogsReversed),
        0,
      );

      const isFinalReturn = qty === remainingQty;
      const refundPaise = isFinalReturn
        ? Math.max(0, itemNetPaidPaise - alreadyReturnedRevPaise)
        : Math.round((itemNetPaidPaise * qty) / saleItem.qty);
      const cogsReversedPaise = isFinalReturn
        ? Math.max(0, toPaise(saleItem.cogsSnapshot) - alreadyReturnedCogsPaise)
        : Math.round((toPaise(saleItem.cogsSnapshot) * qty) / saleItem.qty);

      const refundAmount = fromPaise(refundPaise);
      const cogsReversed = fromPaise(cogsReversedPaise);
      const perUnitCost = fromPaise(Math.round(cogsReversedPaise / qty));

      const created = await tx.return.create({
        data: {
          organizationId: orgId,
          businessId: sale.businessId,
          storeId: sale.storeId,
          saleId: sale.id,
          saleItemId: saleItem.id,
          qty,
          refundAmount,
          cogsReversed,
          restockFlag,
          reason: dto.reason || null,
        },
      });

      if (restockFlag) {
        await tx.product.update({
          where: { id: saleItem.productId },
          data: { availableQty: { increment: qty } },
        });
        await tx.storeProductPrice.updateMany({
          where: { storeId: sale.storeId, productId: saleItem.productId },
          data: { availableQty: { increment: qty } },
        });
        await tx.inventoryBatch.create({
          data: {
            organizationId: orgId,
            storeId: sale.storeId,
            productId: saleItem.productId,
            batchCode: `RET-${Date.now().toString().slice(-6)}`,
            qtyReceived: qty,
            qtyLeft: qty,
            unitCost: perUnitCost,
          },
        });
        await tx.inventoryMovement.create({
          data: {
            organizationId: orgId,
            storeId: sale.storeId,
            productId: saleItem.productId,
            type: MovementType.RETURN,
            qtyDelta: qty,
            unitCost: perUnitCost,
            referenceId: created.id,
            notes: dto.reason || 'Customer sale return',
          },
        });
      }

      await this.recalculateDailySummary(
        tx,
        orgId,
        sale.businessId,
        sale.storeId,
        sale.saleDate,
      );

      return created;
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'SALE_RETURN_RECORDED',
      entityType: 'Return',
      entityId: ret.id,
      afterJson: { saleId, refundAmount: ret.refundAmount, restockFlag },
    });

    return ret;
  }

  private async loadAuthorizedSale(user: RequestUser, saleId: string) {
    const orgId = this.ensureOrg(user);
    const sale = await this.prisma.sale.findFirst({
      where: { id: saleId, organizationId: orgId },
      include: {
        business: true,
        store: true,
        customer: true,
        items: { include: { product: true } },
      },
    });
    if (!sale) throw new NotFoundException('Sale not found');
    assertAssignedBusinessAccess(user, sale.businessId);
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId &&
      user.assignedStoreId !== sale.storeId
    ) {
      throw new ForbiddenException('Access denied for invoices outside your assigned store');
    }
    return sale;
  }

  private renderInvoicePdfBuffer(sale: any): Promise<Buffer> {
    const formatCurrency = (val: any) =>
      `INR ${Number(val || 0).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    const formattedDateTime = new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(sale.saleDate));

    const customerDisplayName = sale.customerName || sale.customer?.name || 'Walk-in Customer';
    const customerDisplayPhone = sale.customerPhone || sale.customer?.phone || null;
    const shopAddress =
      [sale.store?.address, sale.store?.city].filter(Boolean).join(', ') ||
      sale.business?.address ||
      'India';
    const shopContact =
      [sale.store?.phone || sale.business?.phone, sale.business?.email]
        .filter(Boolean)
        .join('  |  ') || 'ShopGen AI Merchant';

    return new Promise((resolve) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));

      // Top dark emerald header band
      doc.rect(40, 36, 515, 76).fill('#071412');
      doc
        .fillColor('#10B981')
        .font('Helvetica-Bold')
        .fontSize(10)
        .text('SHOPGEN AI  |  TAX INVOICE', 56, 48);
      doc
        .fillColor('#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(18)
        .text(sale.business?.name || 'ShopGen AI Store', 56, 63, { width: 320 });
      doc
        .fillColor('#CBD5E1')
        .font('Helvetica')
        .fontSize(9)
        .text(`${sale.store?.name || 'Main Store'}  •  ${shopAddress}`, 56, 86, { width: 330 });

      doc
        .fillColor('#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(11)
        .text(`Invoice #${sale.invoiceNumber}`, 360, 52, { width: 180, align: 'right' });
      doc
        .fillColor('#94A3B8')
        .font('Helvetica')
        .fontSize(8.5)
        .text(`${formattedDateTime} IST`, 360, 69, { width: 180, align: 'right' })
        .text(
          sale.business?.gstin ? `GSTIN: ${sale.business.gstin}` : 'Retail GST Receipt',
          360,
          82,
          { width: 180, align: 'right' },
        );

      // Shop Contact & Customer Metadata Boxes
      const metaY = 126;
      doc.roundedRect(40, metaY, 250, 72, 6).strokeColor('#CBD5E1').lineWidth(0.8).stroke();
      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('BILLED BY', 52, metaY + 10);
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(sale.business?.name || 'Merchant', 52, metaY + 24, { width: 226 });
      doc
        .fillColor('#475569')
        .font('Helvetica')
        .fontSize(8.5)
        .text(shopAddress, 52, metaY + 38, { width: 226 })
        .text(shopContact, 52, metaY + 51, { width: 226 });

      doc.roundedRect(305, metaY, 250, 72, 6).strokeColor('#CBD5E1').lineWidth(0.8).stroke();
      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('BILLED TO (CUSTOMER)', 317, metaY + 10);
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(customerDisplayName, 317, metaY + 24, { width: 226 });
      doc
        .fillColor('#475569')
        .font('Helvetica')
        .fontSize(8.5)
        .text(
          customerDisplayPhone ? `Mobile: ${customerDisplayPhone}` : 'Walk-in Sale (No mobile provided)',
          317,
          metaY + 39,
          { width: 226 },
        )
        .text(`Payment: ${sale.paymentMode} (${sale.paymentStatus})`, 317, metaY + 52, { width: 226 });

      // Items Table Header
      let y = 216;
      doc.rect(40, y, 515, 22).fill('#ECFDF5');
      doc.fillColor('#065F46').font('Helvetica-Bold').fontSize(8.5);
      doc.text('#', 48, y + 7, { width: 22 });
      doc.text('ITEM DESCRIPTION', 74, y + 7, { width: 190 });
      doc.text('QTY', 270, y + 7, { width: 35, align: 'right' });
      doc.text('UNIT PRICE', 312, y + 7, { width: 74, align: 'right' });
      doc.text('GST', 392, y + 7, { width: 65, align: 'right' });
      doc.text('TOTAL', 462, y + 7, { width: 85, align: 'right' });
      y += 26;

      // Table Rows
      sale.items.forEach((item: any, idx: number) => {
        if (y > 685) {
          doc.addPage();
          y = 50;
        }
        doc.fillColor('#0F172A').font('Helvetica').fontSize(9);
        doc.text(String(idx + 1), 48, y + 4, { width: 22 });
        doc.font('Helvetica-Bold').text(item.product?.name || 'Item', 74, y + 4, { width: 190 });
        doc.font('Helvetica');
        doc.text(String(item.qty), 270, y + 4, { width: 35, align: 'right' });
        doc.text(formatCurrency(item.unitPrice), 312, y + 4, { width: 74, align: 'right' });
        const taxLabel =
          Number(item.taxAmount) > 0
            ? `${formatCurrency(item.taxAmount)} (${Number(item.taxRate || 0)}%)`
            : 'INR 0.00';
        doc.text(taxLabel, 386, y + 4, { width: 74, align: 'right' });
        doc.font('Helvetica-Bold').text(formatCurrency(item.lineTotal), 462, y + 4, {
          width: 85,
          align: 'right',
        });
        y += 22;
        doc
          .moveTo(40, y)
          .lineTo(555, y)
          .strokeColor('#E2E8F0')
          .lineWidth(0.5)
          .stroke();
        y += 4;
      });

      // Totals Summary Card
      y += 10;
      if (y > 680) {
        doc.addPage();
        y = 50;
      }
      const boxX = 330;
      const boxW = 225;
      doc.roundedRect(boxX, y, boxW, 96, 6).fillAndStroke('#F8FAFC', '#CBD5E1');
      doc.fillColor('#475569').font('Helvetica').fontSize(9);
      doc.text('Subtotal:', boxX + 14, y + 12);
      doc.text(formatCurrency(sale.subtotal), boxX + 100, y + 12, { width: 112, align: 'right' });

      doc.text('Discount (-):', boxX + 14, y + 29);
      doc.text(formatCurrency(sale.discountAmount), boxX + 100, y + 29, { width: 112, align: 'right' });

      doc.text('Applicable GST (+):', boxX + 14, y + 46);
      doc.text(formatCurrency(sale.taxAmount), boxX + 100, y + 46, { width: 112, align: 'right' });

      doc
        .moveTo(boxX + 12, y + 63)
        .lineTo(boxX + boxW - 12, y + 63)
        .strokeColor('#CBD5E1')
        .stroke();

      doc.fillColor('#071412').font('Helvetica-Bold').fontSize(11.5);
      doc.text('Grand Total:', boxX + 14, y + 71);
      doc.fillColor('#059669').text(formatCurrency(sale.totalAmount), boxX + 95, y + 71, {
        width: 117,
        align: 'right',
      });

      // Footer
      doc
        .fillColor('#64748B')
        .font('Helvetica')
        .fontSize(8.5)
        .text('Thank you for shopping with us!  •  ShopGen AI Digital Invoice', 40, y + 115, {
          width: 515,
          align: 'center',
        });

      doc.end();
    });
  }

  async ensureSaleInvoicePdf(
    user: RequestUser,
    saleId: string,
  ): Promise<{ buffer: Buffer; filename: string; storageKey: string; sale: any }> {
    const sale = await this.loadAuthorizedSale(user, saleId);
    const filename = `invoice-${sale.invoiceNumber}.pdf`;

    if (sale.invoicePdfKey && sale.invoicePdfKey.includes('/')) {
      const [folder, keyFile] = sale.invoicePdfKey.split('/');
      try {
        const localPath = this.storageService.resolveSafeLocalPath(folder, keyFile);
        const existingBuffer = await fs.promises.readFile(localPath);
        if (existingBuffer.length > 0) {
          return { buffer: existingBuffer, filename, storageKey: sale.invoicePdfKey, sale };
        }
      } catch {
        // Regenerate once if missing on local disk
      }
    }

    const buffer = await this.renderInvoicePdfBuffer(sale);
    const saved = await this.storageService.saveFile('invoices', filename, buffer, {
      organizationId: sale.organizationId,
      uploadedById: user.id,
      mimeType: 'application/pdf',
    });

    const updatedSale = await this.prisma.sale.update({
      where: { id: sale.id },
      data: { invoicePdfKey: saved.key },
      include: {
        business: true,
        store: true,
        customer: true,
        items: { include: { product: true } },
      },
    });

    return { buffer, filename, storageKey: saved.key, sale: updatedSale };
  }

  async generateInvoicePdf(user: RequestUser, saleId: string): Promise<Buffer> {
    const { buffer } = await this.ensureSaleInvoicePdf(user, saleId);
    return buffer;
  }

  async shareSaleOnWhatsapp(
    user: RequestUser,
    saleId: string,
    dto: { phone?: string; customerName?: string; forceResend?: boolean },
  ) {
    const { buffer, filename, storageKey, sale } = await this.ensureSaleInvoicePdf(user, saleId);
    const orgId = this.ensureOrg(user);

    const rawPhone = dto.phone?.trim() || sale.customerPhone || sale.customer?.phone;
    const normalized = this.whatsappService.validateAndNormalizeIndianMobile(rawPhone);
    if (!normalized) {
      throw new BadRequestException(
        'Please enter a valid 10-digit Indian mobile number starting with 6-9',
      );
    }

    const resolvedName =
      dto.customerName?.trim() || sale.customerName || sale.customer?.name || 'Customer';

    // Persist newly supplied contact on the same sale (never creating duplicate sale or invoice)
    if (
      (dto.phone?.trim() && sale.customerPhone !== normalized.formattedPlus91) ||
      (dto.customerName?.trim() && sale.customerName !== resolvedName)
    ) {
      await this.prisma.sale.update({
        where: { id: sale.id },
        data: {
          customerPhone: normalized.formattedPlus91,
          customerName: resolvedName,
        },
      });
    }

    // Prevent accidental duplicate Cloud API dispatch on rapid retries within 60 seconds
    if (
      !dto.forceResend &&
      sale.whatsappStatus === 'SENT' &&
      sale.whatsappMessageId &&
      sale.customerPhone === normalized.formattedPlus91 &&
      sale.whatsappSentAt &&
      Date.now() - new Date(sale.whatsappSentAt).getTime() < 60_000
    ) {
      const itemsSummary = sale.items.map(
        (i: any) =>
          `• ${i.product?.name || 'Item'} x${i.qty} — ₹${Number(i.lineTotal).toLocaleString('en-IN')}`,
      );
      return {
        providerConfigured: true,
        configurationPending: false,
        sent: true,
        deduplicated: true,
        mode: 'live',
        status: 'SENT',
        externalMessageId: sale.whatsappMessageId,
        deliveryError: null,
        recipientPhone: normalized.e164Digits,
        formattedPhone: normalized.formattedPlus91,
        shareText: '',
        whatsappDirectLink: `https://wa.me/${normalized.e164Digits}?text=${encodeURIComponent(
          `Invoice #${sale.invoiceNumber} (${itemsSummary.join(', ')}) — Total ₹${Number(sale.totalAmount).toLocaleString('en-IN')}`,
        )}`,
        saleId: sale.id,
        invoiceNumber: sale.invoiceNumber,
        invoicePdfKey: storageKey,
        invoicePdfUrl: `/api/files/${storageKey}`,
        whatsappSentAt: sale.whatsappSentAt,
      };
    }

    const itemsSummary = sale.items.map(
      (i: any) =>
        `• ${i.product?.name || 'Item'} x${i.qty} = ₹${Number(i.lineTotal).toLocaleString('en-IN')}`,
    );

    const waResult = await this.whatsappService.sendInvoiceDocument({
      organizationId: orgId,
      customerId: sale.customerId,
      toPhoneRaw: normalized.e164Digits,
      customerName: resolvedName,
      storeName: sale.business?.name
        ? `${sale.business.name} (${sale.store?.name || 'Main Store'})`
        : sale.store?.name || 'ShopGen AI Store',
      storePhone: sale.store?.phone || sale.business?.phone || null,
      invoiceNumber: sale.invoiceNumber,
      saleDate: new Date(sale.saleDate),
      grandTotal: Number(sale.totalAmount),
      paymentMode: sale.paymentMode,
      itemsSummary,
      pdfBuffer: buffer,
      filename,
    });

    const sentAt = waResult.sent ? new Date() : sale.whatsappSentAt;
    await this.prisma.sale.update({
      where: { id: sale.id },
      data: {
        whatsappStatus: waResult.status,
        ...(waResult.sent
          ? {
              whatsappSentAt: sentAt,
              whatsappMessageId: waResult.externalMessageId,
            }
          : {}),
      },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: waResult.sent ? 'SALE_WHATSAPP_SENT' : 'SALE_WHATSAPP_PREPARED',
      entityType: 'Sale',
      entityId: sale.id,
      afterJson: {
        invoiceNumber: sale.invoiceNumber,
        recipientPhone: waResult.formattedPhone,
        status: waResult.status,
        externalMessageId: waResult.externalMessageId,
      },
    });

    return {
      ...waResult,
      deduplicated: false,
      saleId: sale.id,
      invoiceNumber: sale.invoiceNumber,
      invoicePdfKey: storageKey,
      invoicePdfUrl: `/api/files/${storageKey}`,
      whatsappSentAt: sentAt,
    };
  }

  async listExpenses(
    user: RequestUser,
    query: { storeId?: string; from?: string; to?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const where: any = { organizationId: orgId };
    if (query.storeId) where.storeId = query.storeId;
    if (user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId) {
      where.businessId = user.assignedBusinessId;
    }
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId
    ) {
      where.storeId = user.assignedStoreId;
    }
    if (query.from || query.to) {
      where.expenseDate = {};
      if (query.from) where.expenseDate.gte = new Date(query.from);
      if (query.to) where.expenseDate.lte = new Date(query.to);
    }

    return this.prisma.expense.findMany({
      where,
      orderBy: { expenseDate: 'desc' },
      include: { store: { select: { id: true, name: true } } },
    });
  }

  async createExpense(
    user: RequestUser,
    dto: {
      storeId: string;
      category: string;
      description?: string;
      amount: number;
      expenseDate?: string;
      paymentMode?: PaymentMode;
    },
  ) {
    const orgId = this.ensureOrg(user);
    if (!dto.category?.trim()) {
      throw new BadRequestException('Expense category is required');
    }
    if (!Number.isFinite(Number(dto.amount)) || Number(dto.amount) <= 0) {
      throw new BadRequestException('Expense amount must be greater than zero');
    }

    const store = await this.prisma.store.findFirst({
      where: { id: dto.storeId, organizationId: orgId, deletedAt: null },
    });
    if (!store) throw new NotFoundException('Store not found');
    assertAssignedBusinessAccess(user, store.businessId);

    if (
      user.tenantRole === TenantRole.STORE_MANAGER &&
      user.assignedStoreId &&
      user.assignedStoreId !== store.id
    ) {
      throw new ForbiddenException('Store managers can only record expenses for their assigned store');
    }

    const expenseDate = dto.expenseDate ? new Date(dto.expenseDate) : new Date();
    const amount = fromPaise(toPaise(dto.amount));

    const expense = await this.prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          organizationId: orgId,
          businessId: store.businessId,
          storeId: store.id,
          category: dto.category.trim(),
          description: dto.description?.trim() || null,
          amount,
          expenseDate,
          paymentMode: dto.paymentMode || PaymentMode.CASH,
          createdById: user.id,
        },
      });

      await this.recalculateDailySummary(
        tx,
        orgId,
        store.businessId,
        store.id,
        expenseDate,
      );

      return created;
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'EXPENSE_RECORDED',
      entityType: 'Expense',
      entityId: expense.id,
      afterJson: { category: expense.category, amount: expense.amount },
    });

    return expense;
  }

  async listCustomers(user: RequestUser, businessId?: string) {
    const orgId = this.ensureOrg(user);
    const scopedBusinessId = resolveScopedBusinessId(user, businessId);
    const where: any = { organizationId: orgId, deletedAt: null };
    if (scopedBusinessId) where.businessId = scopedBusinessId;
    return this.prisma.customer.findMany({
      where,
      orderBy: { totalSpent: 'desc' },
      include: {
        _count: { select: { sales: true, invoices: true } },
      },
    });
  }

  async createCustomer(
    user: RequestUser,
    dto: {
      businessId?: string;
      storeId?: string;
      name: string;
      phone?: string;
      email?: string;
      address?: string;
      gstin?: string;
      whatsappOptIn?: boolean;
    },
  ) {
    const orgId = this.ensureOrg(user);
    if (!dto.name?.trim()) {
      throw new BadRequestException('Customer name is required');
    }
    let businessId = resolveScopedBusinessId(user, dto.businessId);
    if (businessId) {
      const bizCheck = await this.prisma.business.findFirst({
        where: { id: businessId, organizationId: orgId, deletedAt: null },
      });
      if (!bizCheck) throw new NotFoundException('Business not found');
    } else {
      const biz = await this.prisma.business.findFirst({
        where: { organizationId: orgId, deletedAt: null },
      });
      if (!biz) throw new BadRequestException('No business found');
      businessId = biz.id;
    }

    if (dto.storeId) {
      const storeCheck = await this.prisma.store.findFirst({
        where: { id: dto.storeId, organizationId: orgId, deletedAt: null },
      });
      if (!storeCheck) throw new NotFoundException('Store not found');
      assertAssignedBusinessAccess(user, storeCheck.businessId);
    }

    return this.prisma.customer.create({
      data: {
        organizationId: orgId,
        businessId,
        storeId: dto.storeId || null,
        name: dto.name.trim(),
        phone: dto.phone?.trim() || null,
        email: dto.email?.trim() || null,
        address: dto.address?.trim() || null,
        gstin: dto.gstin?.trim() || null,
        whatsappOptIn: dto.whatsappOptIn !== false,
      },
    });
  }
}
