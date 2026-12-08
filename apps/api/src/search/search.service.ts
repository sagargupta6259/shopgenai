import { ForbiddenException, Injectable } from '@nestjs/common';
import { TenantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RequestUser } from '../auth/auth.types';
import { formatInr } from '../common/search-format.util';

export interface SearchHit {
  id: string;
  category:
    | 'products'
    | 'customers'
    | 'suppliers'
    | 'invoices'
    | 'sales'
    | 'purchases'
    | 'expenses';
  title: string;
  subtitle: string;
  moduleId: string;
  moduleLabel: string;
  href: string;
  badge?: string;
}

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async searchAll(
    user: RequestUser,
    query: string,
    opts?: { businessId?: string; storeId?: string },
  ) {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    const orgId = user.organizationId;
    const q = (query || '').trim();
    if (!q) {
      return { query: q, groups: {} };
    }

    const role = user.tenantRole;
    const isOwner = role === TenantRole.BUSINESS_OWNER;
    const isStaff = role === TenantRole.STAFF;
    const canSeeFinance =
      role === TenantRole.BUSINESS_OWNER ||
      role === TenantRole.BUSINESS_ADMIN ||
      role === TenantRole.STORE_MANAGER ||
      role === TenantRole.ACCOUNTANT;

    const scopedBusinessId =
      !isOwner && user.assignedBusinessId ? user.assignedBusinessId : opts?.businessId || undefined;
    const scopedStoreId =
      (role === TenantRole.STORE_MANAGER || role === TenantRole.STAFF) && user.assignedStoreId
        ? user.assignedStoreId
        : opts?.storeId || undefined;

    const bizFilter = scopedBusinessId ? { businessId: scopedBusinessId } : {};
    const storeFilter = scopedStoreId ? { storeId: scopedStoreId } : {};

    const [products, customers, suppliers, invoices, sales, purchases, expenses] =
      await Promise.all([
        this.prisma.product.findMany({
          where: {
            organizationId: orgId,
            deletedAt: null,
            ...bizFilter,
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { sku: { contains: q, mode: 'insensitive' } },
              { barcode: { contains: q, mode: 'insensitive' } },
            ],
          },
          select: {
            id: true,
            name: true,
            sku: true,
            sellingPrice: true,
            availableQty: true,
          },
          take: 5,
          orderBy: { updatedAt: 'desc' },
        }),

        this.prisma.customer.findMany({
          where: {
            organizationId: orgId,
            deletedAt: null,
            ...bizFilter,
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
            ],
          },
          select: {
            id: true,
            name: true,
            phone: true,
            outstandingBalance: true,
          },
          take: 5,
          orderBy: { updatedAt: 'desc' },
        }),

        isStaff
          ? Promise.resolve([] as Array<{ id: string; name: string; phone: string | null; balance: any }>)
          : this.prisma.supplier.findMany({
              where: {
                organizationId: orgId,
                deletedAt: null,
                ...bizFilter,
                OR: [
                  { name: { contains: q, mode: 'insensitive' } },
                  { phone: { contains: q, mode: 'insensitive' } },
                  { email: { contains: q, mode: 'insensitive' } },
                ],
              },
              select: { id: true, name: true, phone: true, balance: true },
              take: 5,
              orderBy: { name: 'asc' },
            }),

        !canSeeFinance
          ? Promise.resolve([] as Array<{ id: string; invoiceNumber: string; amount: any; paidAmount: any; status: string; customer: { name: string } | null }>)
          : this.prisma.invoice.findMany({
              where: {
                organizationId: orgId,
                ...bizFilter,
                ...storeFilter,
                OR: [
                  { invoiceNumber: { contains: q, mode: 'insensitive' } },
                  { customer: { name: { contains: q, mode: 'insensitive' } } },
                ],
              },
              select: {
                id: true,
                invoiceNumber: true,
                amount: true,
                paidAmount: true,
                status: true,
                customer: { select: { name: true } },
              },
              take: 5,
              orderBy: { dueDate: 'asc' },
            }),

        this.prisma.sale.findMany({
          where: {
            organizationId: orgId,
            ...bizFilter,
            ...storeFilter,
            OR: [
              { invoiceNumber: { contains: q, mode: 'insensitive' } },
              { customer: { name: { contains: q, mode: 'insensitive' } } },
            ],
          },
          select: {
            id: true,
            invoiceNumber: true,
            totalAmount: true,
            paymentMode: true,
            customer: { select: { name: true } },
          },
          take: 5,
          orderBy: { saleDate: 'desc' },
        }),

        isStaff
          ? Promise.resolve([] as Array<{ id: string; invoiceNumber: string | null; totalAmount: any; supplier: { name: string } | null }>)
          : this.prisma.purchase.findMany({
              where: {
                organizationId: orgId,
                ...bizFilter,
                ...storeFilter,
                OR: [
                  { invoiceNumber: { contains: q, mode: 'insensitive' } },
                  { supplier: { name: { contains: q, mode: 'insensitive' } } },
                ],
              },
              select: {
                id: true,
                invoiceNumber: true,
                totalAmount: true,
                supplier: { select: { name: true } },
              },
              take: 5,
              orderBy: { purchaseDate: 'desc' },
            }),

        !canSeeFinance
          ? Promise.resolve([] as Array<{ id: string; category: string; description: string | null; amount: any }>)
          : this.prisma.expense.findMany({
              where: {
                organizationId: orgId,
                ...bizFilter,
                ...storeFilter,
                OR: [
                  { category: { contains: q, mode: 'insensitive' } },
                  { description: { contains: q, mode: 'insensitive' } },
                ],
              },
              select: { id: true, category: true, description: true, amount: true },
              take: 5,
              orderBy: { expenseDate: 'desc' },
            }),
      ]);

    return {
      query: q,
      groups: {
        products: products.map<SearchHit>((p) => ({
          id: p.id,
          category: 'products',
          title: p.name,
          subtitle: `SKU ${p.sku} • ${formatInr(p.sellingPrice)} • ${p.availableQty} in stock`,
          moduleId: 'products',
          moduleLabel: 'Products & Stock',
          href: `/dashboard/products?search=${encodeURIComponent(p.sku)}`,
          badge: p.availableQty <= 5 ? 'Low Stock' : 'In Stock',
        })),
        sales: sales.map<SearchHit>((s) => ({
          id: s.id,
          category: 'sales',
          title: s.invoiceNumber,
          subtitle: `${s.customer?.name || 'Walk-in'} • ${formatInr(s.totalAmount)} (${s.paymentMode})`,
          moduleId: 'sales',
          moduleLabel: 'Sales & Orders',
          href: `/dashboard/sales?search=${encodeURIComponent(s.invoiceNumber)}`,
        })),
        invoices: invoices.map<SearchHit>((inv) => ({
          id: inv.id,
          category: 'invoices',
          title: inv.invoiceNumber,
          subtitle: `${inv.customer?.name || 'Customer'} • ${formatInr(inv.amount)} (${inv.status})`,
          moduleId: 'finance',
          moduleLabel: 'Finance & Payments',
          href: `/dashboard/payment-recovery?search=${encodeURIComponent(inv.invoiceNumber)}`,
          badge: inv.status,
        })),
        customers: customers.map<SearchHit>((c) => ({
          id: c.id,
          category: 'customers',
          title: c.name,
          subtitle: `${c.phone || 'No phone'} • Due ${formatInr(c.outstandingBalance)}`,
          moduleId: 'customers',
          moduleLabel: 'Customers & Marketing',
          href: `/dashboard/customers?search=${encodeURIComponent(c.name)}`,
        })),
        suppliers: suppliers.map<SearchHit>((sup) => ({
          id: sup.id,
          category: 'suppliers',
          title: sup.name,
          subtitle: `${sup.phone || 'No phone'} • Payable ${formatInr(sup.balance)}`,
          moduleId: 'purchases',
          moduleLabel: 'Purchases & Suppliers',
          href: `/dashboard/suppliers?search=${encodeURIComponent(sup.name)}`,
        })),
        purchases: purchases.map<SearchHit>((pur) => ({
          id: pur.id,
          category: 'purchases',
          title: pur.invoiceNumber || `Purchase ${pur.id.slice(0, 6)}`,
          subtitle: `${pur.supplier?.name || 'Direct Purchase'} • ${formatInr(pur.totalAmount)}`,
          moduleId: 'purchases',
          moduleLabel: 'Purchases & Suppliers',
          href: `/dashboard/purchases?search=${encodeURIComponent(pur.invoiceNumber || '')}`,
        })),
        expenses: expenses.map<SearchHit>((exp) => ({
          id: exp.id,
          category: 'expenses',
          title: exp.category,
          subtitle: `${exp.description || 'Operating expense'} • ${formatInr(exp.amount)}`,
          moduleId: 'finance',
          moduleLabel: 'Finance & Payments',
          href: `/dashboard/expenses?search=${encodeURIComponent(exp.category)}`,
        })),
      },
    };
  }
}
