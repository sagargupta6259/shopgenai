import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MovementType, TenantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestUser } from '../auth/auth.types';
import {
  calculateWeightedAverageCost,
  fromPaise,
  toPaise,
} from '../common/money.util';

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private ensureOrg(user: RequestUser): string {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    return user.organizationId;
  }

  async listSuppliers(user: RequestUser, businessId?: string) {
    const orgId = this.ensureOrg(user);
    const where: any = { organizationId: orgId, deletedAt: null };
    if (businessId) where.businessId = businessId;
    return this.prisma.supplier.findMany({
      where,
      orderBy: { name: 'asc' },
    });
  }

  async createSupplier(
    user: RequestUser,
    dto: {
      businessId?: string;
      name: string;
      phone?: string;
      email?: string;
      gstin?: string;
      address?: string;
      leadDays?: number;
    },
  ) {
    const orgId = this.ensureOrg(user);
    let businessId = dto.businessId;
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

    return this.prisma.supplier.create({
      data: {
        organizationId: orgId,
        businessId,
        name: dto.name.trim(),
        phone: dto.phone?.trim() || null,
        email: dto.email?.trim() || null,
        gstin: dto.gstin?.trim() || null,
        address: dto.address?.trim() || null,
        leadDays: Number(dto.leadDays) || 3,
      },
    });
  }

  async listPurchases(
    user: RequestUser,
    query: { storeId?: string; from?: string; to?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const where: any = { organizationId: orgId };
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId
    ) {
      if (query.storeId && query.storeId !== user.assignedStoreId) {
        throw new ForbiddenException('You can only access purchases for your assigned store');
      }
      where.storeId = user.assignedStoreId;
    } else if (query.storeId) {
      where.storeId = query.storeId;
    }
    if (user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId) {
      where.store = { businessId: user.assignedBusinessId };
    }
    if (query.from || query.to) {
      where.purchaseDate = {};
      if (query.from) where.purchaseDate.gte = new Date(query.from);
      if (query.to) where.purchaseDate.lte = new Date(query.to);
    }

    const purchases = await this.prisma.purchase.findMany({
      where,
      orderBy: { purchaseDate: 'desc' },
      include: {
        store: { select: { id: true, name: true } },
        supplier: { select: { id: true, name: true } },
        items: { include: { product: { select: { id: true, name: true, sku: true } } } },
      },
    });

    if (user.tenantRole === TenantRole.STAFF) {
      return purchases.map((p) => ({
        ...p,
        items: p.items.map((i) => ({ ...i, unitCost: undefined, lineTotal: undefined })),
      }));
    }
    return purchases;
  }

  async createPurchase(
    user: RequestUser,
    dto: {
      storeId: string;
      supplierId?: string;
      invoiceNumber?: string;
      purchaseDate?: string;
      discountAmount?: number;
      paidAmount?: number;
      paymentStatus?: string;
      notes?: string;
      items: Array<{
        productId: string;
        qty: number;
        unitCost: number;
        taxRate?: number;
        expiryDate?: string;
      }>;
    },
  ) {
    const orgId = this.ensureOrg(user);
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('At least one purchase item is required');
    }

    const store = await this.prisma.store.findFirst({
      where: { id: dto.storeId, organizationId: orgId, deletedAt: null },
    });
    if (!store) throw new NotFoundException('Store not found');

    if (
      user.tenantRole === TenantRole.STORE_MANAGER &&
      user.assignedStoreId &&
      user.assignedStoreId !== store.id
    ) {
      throw new ForbiddenException('Store manager can only record purchases for assigned store');
    }

    if (dto.supplierId) {
      const supplier = await this.prisma.supplier.findFirst({
        where: { id: dto.supplierId, organizationId: orgId, deletedAt: null },
      });
      if (!supplier) throw new NotFoundException('Supplier not found in this organization');
    }

    if (
      (dto.discountAmount !== undefined && (!Number.isFinite(Number(dto.discountAmount)) || Number(dto.discountAmount) < 0)) ||
      (dto.paidAmount !== undefined && (!Number.isFinite(Number(dto.paidAmount)) || Number(dto.paidAmount) < 0))
    ) {
      throw new BadRequestException('Purchase discount and paid amounts cannot be negative');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      let subtotalPaise = 0;
      let taxTotalPaise = 0;

      const preparedItems: Array<{
        productId: string;
        qty: number;
        unitCost: number;
        taxRate: number;
        lineTotal: number;
        expiryDate: Date | null;
      }> = [];

      for (const item of dto.items) {
        const qty = Number(item.qty);
        const unitCost = Number(item.unitCost);
        if (!Number.isInteger(qty) || qty <= 0 || !Number.isFinite(unitCost) || unitCost < 0) {
          throw new BadRequestException('Invalid quantity or unit cost');
        }
        const product = await tx.product.findFirst({
          where: { id: item.productId, organizationId: orgId, deletedAt: null },
        });
        if (!product) throw new NotFoundException(`Product ${item.productId} not found`);

        const unitCostPaise = toPaise(unitCost);
        const lineSubPaise = unitCostPaise * qty;
        const taxRate = Number(item.taxRate ?? product.taxRate ?? 0);
        const lineTaxPaise = Math.round((lineSubPaise * taxRate) / 100);
        const lineTotalPaise = lineSubPaise + lineTaxPaise;

        subtotalPaise += lineSubPaise;
        taxTotalPaise += lineTaxPaise;

        preparedItems.push({
          productId: product.id,
          qty,
          unitCost: fromPaise(unitCostPaise),
          taxRate,
          lineTotal: fromPaise(lineTotalPaise),
          expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
        });
      }

      const discountPaise = toPaise(dto.discountAmount || 0);
      const totalPaise = Math.max(0, subtotalPaise + taxTotalPaise - discountPaise);
      const paidPaise =
        dto.paidAmount !== undefined ? toPaise(dto.paidAmount) : totalPaise;

      const purchase = await tx.purchase.create({
        data: {
          organizationId: orgId,
          businessId: store.businessId,
          storeId: store.id,
          supplierId: dto.supplierId || null,
          invoiceNumber: dto.invoiceNumber?.trim() || null,
          purchaseDate: dto.purchaseDate ? new Date(dto.purchaseDate) : new Date(),
          subtotal: fromPaise(subtotalPaise),
          taxAmount: fromPaise(taxTotalPaise),
          discountAmount: fromPaise(discountPaise),
          totalAmount: fromPaise(totalPaise),
          paidAmount: fromPaise(paidPaise),
          paymentStatus:
            dto.paymentStatus ||
            (paidPaise >= totalPaise ? 'PAID' : paidPaise > 0 ? 'PARTIAL' : 'PENDING'),
          notes: dto.notes?.trim() || null,
          createdById: user.id,
        },
      });

      for (const item of preparedItems) {
        const pItem = await tx.purchaseItem.create({
          data: {
            organizationId: orgId,
            purchaseId: purchase.id,
            productId: item.productId,
            qty: item.qty,
            unitCost: item.unitCost,
            taxRate: item.taxRate,
            lineTotal: item.lineTotal,
            expiryDate: item.expiryDate,
          },
        });

        await tx.inventoryBatch.create({
          data: {
            organizationId: orgId,
            storeId: store.id,
            productId: item.productId,
            purchaseItemId: pItem.id,
            batchCode: `BATCH-${Date.now().toString().slice(-6)}`,
            qtyReceived: item.qty,
            qtyLeft: item.qty,
            unitCost: item.unitCost,
            expiryDate: item.expiryDate,
          },
        });

        const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
        const newAvgCost = calculateWeightedAverageCost(
          product.availableQty,
          Number(product.avgCost),
          item.qty,
          item.unitCost,
        );

        await tx.product.update({
          where: { id: product.id },
          data: {
            availableQty: { increment: item.qty },
            purchasePrice: item.unitCost,
            avgCost: newAvgCost,
          },
        });

        const storePrice = await tx.storeProductPrice.findUnique({
          where: { storeId_productId: { storeId: store.id, productId: product.id } },
        });
        const storeNewAvg = calculateWeightedAverageCost(
          storePrice?.availableQty ?? 0,
          Number(storePrice?.avgCost ?? product.avgCost),
          item.qty,
          item.unitCost,
        );
        await tx.storeProductPrice.upsert({
          where: { storeId_productId: { storeId: store.id, productId: product.id } },
          update: {
            availableQty: { increment: item.qty },
            avgCost: storeNewAvg,
          },
          create: {
            organizationId: orgId,
            storeId: store.id,
            productId: product.id,
            sellingPrice: product.sellingPrice,
            availableQty: item.qty,
            avgCost: item.unitCost,
          },
        });

        await tx.inventoryMovement.create({
          data: {
            organizationId: orgId,
            storeId: store.id,
            productId: product.id,
            type: MovementType.PURCHASE,
            qtyDelta: item.qty,
            unitCost: item.unitCost,
            referenceId: purchase.id,
            notes: `Purchase ${purchase.invoiceNumber || purchase.id}`,
          },
        });
      }

      if (dto.supplierId && totalPaise > paidPaise) {
        const balanceDelta = fromPaise(totalPaise - paidPaise);
        await tx.supplier.update({
          where: { id: dto.supplierId },
          data: { balance: { increment: balanceDelta } },
        });
      }

      return tx.purchase.findUnique({
        where: { id: purchase.id },
        include: { items: true, supplier: true, store: true },
      });
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'PURCHASE_CREATED',
      entityType: 'Purchase',
      entityId: result?.id,
      afterJson: { totalAmount: result?.totalAmount, storeId: store.id },
    });

    return result;
  }

  async adjustStock(
    user: RequestUser,
    dto: { storeId: string; productId: string; qtyDelta: number; notes?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const qtyDelta = Number(dto.qtyDelta);
    if (!Number.isInteger(qtyDelta) || qtyDelta === 0) {
      throw new BadRequestException('Stock adjustment quantity must be a non-zero integer');
    }

    const store = await this.prisma.store.findFirst({
      where: { id: dto.storeId, organizationId: orgId, deletedAt: null },
    });
    if (!store) throw new NotFoundException('Store not found');

    if (
      user.tenantRole === TenantRole.STORE_MANAGER &&
      user.assignedStoreId &&
      user.assignedStoreId !== store.id
    ) {
      throw new ForbiddenException('Store managers can only adjust stock for their assigned store');
    }

    const product = await this.prisma.product.findFirst({
      where: { id: dto.productId, organizationId: orgId, deletedAt: null },
    });
    if (!product) throw new NotFoundException('Product not found');

    if (product.availableQty + qtyDelta < 0) {
      throw new BadRequestException('Stock adjustment cannot result in negative quantity');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (qtyDelta < 0) {
        const decAmount = Math.abs(qtyDelta);
        const prodDec = await tx.product.updateMany({
          where: { id: product.id, availableQty: { gte: decAmount } },
          data: { availableQty: { decrement: decAmount } },
        });
        if (prodDec.count === 0) {
          throw new BadRequestException('Stock adjustment cannot result in negative quantity');
        }

        const existingStorePrice = await tx.storeProductPrice.findUnique({
          where: { storeId_productId: { storeId: store.id, productId: product.id } },
        });
        if (existingStorePrice) {
          const storeDec = await tx.storeProductPrice.updateMany({
            where: { id: existingStorePrice.id, availableQty: { gte: decAmount } },
            data: { availableQty: { decrement: decAmount } },
          });
          if (storeDec.count === 0) {
            throw new BadRequestException(
              `Store stock in ${store.name} cannot become negative (current: ${existingStorePrice.availableQty})`,
            );
          }
        }
      } else {
        await tx.product.update({
          where: { id: product.id },
          data: { availableQty: { increment: qtyDelta } },
        });

        await tx.storeProductPrice.upsert({
          where: { storeId_productId: { storeId: store.id, productId: product.id } },
          update: { availableQty: { increment: qtyDelta } },
          create: {
            organizationId: orgId,
            storeId: store.id,
            productId: product.id,
            sellingPrice: product.sellingPrice,
            availableQty: qtyDelta,
            avgCost: product.avgCost,
          },
        });
      }

      const prodUpd = await tx.product.findUniqueOrThrow({ where: { id: product.id } });

      await tx.inventoryMovement.create({
        data: {
          organizationId: orgId,
          storeId: store.id,
          productId: product.id,
          type: MovementType.ADJUSTMENT,
          qtyDelta,
          unitCost: product.avgCost,
          notes: dto.notes || 'Manual stock adjustment',
        },
      });

      return prodUpd;
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'STOCK_ADJUSTED',
      entityType: 'Product',
      entityId: product.id,
      afterJson: { storeId: store.id, qtyDelta, notes: dto.notes || null },
    });

    return updated;
  }

  async transferStock(
    user: RequestUser,
    dto: { fromStoreId: string; toStoreId: string; productId: string; qty: number; notes?: string },
  ) {
    const orgId = this.ensureOrg(user);
    if (dto.fromStoreId === dto.toStoreId) {
      throw new BadRequestException('Source and destination stores must differ');
    }
    const qty = Number(dto.qty);
    if (!Number.isInteger(qty) || qty <= 0) {
      throw new BadRequestException('Transfer quantity must be a positive integer');
    }

    const [fromStore, toStore] = await Promise.all([
      this.prisma.store.findFirst({
        where: { id: dto.fromStoreId, organizationId: orgId, deletedAt: null },
      }),
      this.prisma.store.findFirst({
        where: { id: dto.toStoreId, organizationId: orgId, deletedAt: null },
      }),
    ]);
    if (!fromStore || !toStore) {
      throw new NotFoundException('Source or destination store not found');
    }

    if (
      user.tenantRole === TenantRole.STORE_MANAGER &&
      user.assignedStoreId &&
      user.assignedStoreId !== fromStore.id
    ) {
      throw new ForbiddenException('Store managers can only transfer stock out of their assigned store');
    }

    const product = await this.prisma.product.findFirst({
      where: { id: dto.productId, organizationId: orgId, deletedAt: null },
    });
    if (!product) throw new NotFoundException('Product not found');

    const transfer = await this.prisma.$transaction(async (tx) => {
      const fromStock = await tx.storeProductPrice.findUnique({
        where: { storeId_productId: { storeId: fromStore.id, productId: product.id } },
      });

      const availableAtSource = fromStock
        ? fromStock.availableQty
        : product.storeId === fromStore.id
          ? product.availableQty
          : 0;

      if (availableAtSource < qty) {
        throw new BadRequestException(
          `Insufficient stock at source store ${fromStore.name} (available: ${availableAtSource})`,
        );
      }

      if (fromStock) {
        const dec = await tx.storeProductPrice.updateMany({
          where: { id: fromStock.id, availableQty: { gte: qty } },
          data: { availableQty: { decrement: qty } },
        });
        if (dec.count === 0) {
          throw new BadRequestException('Insufficient stock at source store');
        }
      } else {
        await tx.storeProductPrice.create({
          data: {
            organizationId: orgId,
            storeId: fromStore.id,
            productId: product.id,
            sellingPrice: product.sellingPrice,
            availableQty: availableAtSource - qty,
            avgCost: product.avgCost,
          },
        });
      }

      await tx.storeProductPrice.upsert({
        where: { storeId_productId: { storeId: toStore.id, productId: product.id } },
        update: { availableQty: { increment: qty } },
        create: {
          organizationId: orgId,
          storeId: toStore.id,
          productId: product.id,
          sellingPrice: product.sellingPrice,
          availableQty: qty,
          avgCost: product.avgCost,
        },
      });

      const createdTransfer = await tx.stockTransfer.create({
        data: {
          organizationId: orgId,
          fromStoreId: fromStore.id,
          toStoreId: toStore.id,
          productId: product.id,
          qty,
          unitCost: product.avgCost,
          notes: dto.notes || null,
        },
      });

      await tx.inventoryMovement.createMany({
        data: [
          {
            organizationId: orgId,
            storeId: fromStore.id,
            productId: product.id,
            type: MovementType.TRANSFER_OUT,
            qtyDelta: -qty,
            unitCost: product.avgCost,
            referenceId: createdTransfer.id,
            notes: `Transfer to store ${toStore.name}`,
          },
          {
            organizationId: orgId,
            storeId: toStore.id,
            productId: product.id,
            type: MovementType.TRANSFER_IN,
            qtyDelta: qty,
            unitCost: product.avgCost,
            referenceId: createdTransfer.id,
            notes: `Transfer from store ${fromStore.name}`,
          },
        ],
      });

      return createdTransfer;
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'STOCK_TRANSFERRED',
      entityType: 'StockTransfer',
      entityId: transfer.id,
      afterJson: {
        fromStoreId: fromStore.id,
        toStoreId: toStore.id,
        productId: product.id,
        qty,
      },
    });

    return transfer;
  }

  async getInventoryIntelligence(user: RequestUser, storeId?: string) {
    const orgId = this.ensureOrg(user);
    let effectiveStoreId = storeId;
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId
    ) {
      if (storeId && storeId !== user.assignedStoreId) {
        throw new ForbiddenException('You can only view inventory intelligence for your assigned store');
      }
      effectiveStoreId = user.assignedStoreId;
    }
    const scopedBusinessId =
      user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId
        ? user.assignedBusinessId
        : undefined;

    const productWhere: any = { organizationId: orgId, deletedAt: null };
    if (effectiveStoreId) productWhere.storeId = effectiveStoreId;
    if (scopedBusinessId) productWhere.businessId = scopedBusinessId;

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const next30Days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const [products, recentSales, expiringBatches, movements] = await Promise.all([
      this.prisma.product.findMany({
        where: productWhere,
        include: { supplier: true },
      }),
      this.prisma.saleItem.groupBy({
        by: ['productId'],
        where: {
          organizationId: orgId,
          sale: {
            saleDate: { gte: thirtyDaysAgo },
            ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
            ...(scopedBusinessId ? { businessId: scopedBusinessId } : {}),
          },
        },
        _sum: { qty: true },
      }),
      this.prisma.inventoryBatch.findMany({
        where: {
          organizationId: orgId,
          qtyLeft: { gt: 0 },
          expiryDate: { lte: next30Days },
          ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
          ...(scopedBusinessId ? { product: { businessId: scopedBusinessId } } : {}),
        },
        include: { product: { select: { id: true, name: true, sku: true } }, store: { select: { id: true, name: true } } },
        orderBy: { expiryDate: 'asc' },
      }),
      this.prisma.inventoryMovement.findMany({
        where: {
          organizationId: orgId,
          ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
          ...(scopedBusinessId ? { product: { businessId: scopedBusinessId } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
        include: { product: { select: { id: true, name: true, sku: true } }, store: { select: { id: true, name: true } } },
      }),
    ]);

    const soldMap = new Map<string, number>();
    for (const row of recentSales) {
      soldMap.set(row.productId, row._sum.qty || 0);
    }

    let totalInventoryValuePaise = 0;
    const lowStockAlerts: any[] = [];
    const reorderSuggestions: any[] = [];
    const deadStock: any[] = [];

    for (const p of products) {
      const valPaise = p.availableQty * toPaise(p.avgCost);
      totalInventoryValuePaise += valPaise;

      const qtySold30d = soldMap.get(p.id) || 0;
      const avgDailySales = Number((qtySold30d / 30).toFixed(2));
      const leadDays = p.supplier?.leadDays ?? 3;
      const reorderPoint = Math.ceil(avgDailySales * leadDays + p.safetyStock);

      if (p.availableQty <= p.minStockLevel) {
        lowStockAlerts.push({
          productId: p.id,
          name: p.name,
          sku: p.sku,
          availableQty: p.availableQty,
          minStockLevel: p.minStockLevel,
        });
      }

      if (p.availableQty <= reorderPoint && avgDailySales > 0) {
        const suggestedOrderQty = Math.max(10, Math.ceil(avgDailySales * 14) - p.availableQty);
        reorderSuggestions.push({
          productId: p.id,
          name: p.name,
          sku: p.sku,
          availableQty: p.availableQty,
          avgDailySales,
          supplierLeadDays: leadDays,
          safetyStock: p.safetyStock,
          reorderPoint,
          suggestedOrderQty,
        });
      }

      if (p.availableQty > 0 && qtySold30d === 0) {
        deadStock.push({
          productId: p.id,
          name: p.name,
          sku: p.sku,
          availableQty: p.availableQty,
          tiedUpValue: fromPaise(valPaise),
        });
      }
    }

    return {
      totalInventoryValue: fromPaise(totalInventoryValuePaise),
      lowStockAlerts,
      reorderSuggestions,
      deadStock,
      expiringBatches,
      recentMovements: movements,
    };
  }
}
