import { ForbiddenException, Injectable } from '@nestjs/common';
import { InvoiceStatus, TenantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RequestUser } from '../auth/auth.types';
import { calcPercentage, fromPaise, toPaise } from '../common/money.util';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private ensureOrg(user: RequestUser): string {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    return user.organizationId;
  }

  private resolveStoreFilter(user: RequestUser, storeId?: string): string | undefined {
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId
    ) {
      if (storeId && storeId !== user.assignedStoreId) {
        throw new ForbiddenException('Reports are restricted to your assigned store');
      }
      return user.assignedStoreId;
    }
    return storeId;
  }

  private resolveBusinessFilter(user: RequestUser, businessId?: string): string | undefined {
    if (user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId) {
      if (businessId && businessId !== user.assignedBusinessId) {
        throw new ForbiddenException('Reports are restricted to your assigned business');
      }
      return user.assignedBusinessId;
    }
    return businessId;
  }

  private aggregateProfitRows(
    sales: Array<{ subtotal: any; taxAmount: any; discountAmount: any; totalCogs: any }>,
    returns: Array<{ refundAmount: any; cogsReversed: any }>,
    expenses: Array<{ category: string; amount: any }>,
  ) {
    let totalSalesPaise = 0;
    let totalDiscountsPaise = 0;
    let totalCogsPaise = 0;

    for (const s of sales) {
      totalSalesPaise += toPaise(s.subtotal) + toPaise(s.taxAmount);
      totalDiscountsPaise += toPaise(s.discountAmount);
      totalCogsPaise += toPaise(s.totalCogs);
    }

    let totalReturnsPaise = 0;
    let reversedCogsPaise = 0;
    for (const r of returns) {
      totalReturnsPaise += toPaise(r.refundAmount);
      reversedCogsPaise += toPaise(r.cogsReversed);
    }

    const expensesByCat = new Map<string, number>();
    let totalExpensesPaise = 0;
    for (const e of expenses) {
      const amt = toPaise(e.amount);
      totalExpensesPaise += amt;
      expensesByCat.set(e.category, (expensesByCat.get(e.category) || 0) + amt);
    }

    const revenuePaise = totalSalesPaise - totalReturnsPaise - totalDiscountsPaise;
    const netCogsPaise = totalCogsPaise - reversedCogsPaise;
    const grossProfitPaise = revenuePaise - netCogsPaise;
    const netProfitPaise = grossProfitPaise - totalExpensesPaise;

    return {
      orderCount: sales.length,
      grossSales: fromPaise(totalSalesPaise),
      returns: fromPaise(totalReturnsPaise),
      discounts: fromPaise(totalDiscountsPaise),
      revenue: fromPaise(revenuePaise),
      cogs: fromPaise(netCogsPaise),
      grossProfit: fromPaise(grossProfitPaise),
      expenses: fromPaise(totalExpensesPaise),
      netProfit: fromPaise(netProfitPaise),
      grossMarginPct: calcPercentage(grossProfitPaise, revenuePaise),
      netMarginPct: calcPercentage(netProfitPaise, revenuePaise),
      expenseBreakdown: Array.from(expensesByCat.entries()).map(([category, paise]) => ({
        category,
        amount: fromPaise(paise),
      })),
    };
  }

  private async computeProfitWindow(
    organizationId: string,
    start: Date,
    end: Date,
    storeId?: string,
    businessId?: string,
  ) {
    const saleWhere: any = {
      organizationId,
      saleDate: { gte: start, lte: end },
    };
    const returnWhere: any = {
      organizationId,
      createdAt: { gte: start, lte: end },
    };
    const expenseWhere: any = {
      organizationId,
      expenseDate: { gte: start, lte: end },
    };

    if (storeId) {
      saleWhere.storeId = storeId;
      returnWhere.storeId = storeId;
      expenseWhere.storeId = storeId;
    } else if (businessId) {
      saleWhere.businessId = businessId;
      returnWhere.businessId = businessId;
      expenseWhere.businessId = businessId;
    }

    const [sales, returns, expenses] = await this.prisma.withTenantContext(
      organizationId,
      false,
      (tx) =>
        Promise.all([
          tx.sale.findMany({
            where: saleWhere,
            select: { storeId: true, subtotal: true, taxAmount: true, discountAmount: true, totalCogs: true },
          }),
          tx.return.findMany({
            where: returnWhere,
            select: { storeId: true, refundAmount: true, cogsReversed: true },
          }),
          tx.expense.findMany({
            where: expenseWhere,
            select: { storeId: true, category: true, amount: true },
          }),
        ]),
    );

    return {
      ...this.aggregateProfitRows(sales, returns, expenses),
      _raw: { sales, returns, expenses },
    };
  }

  async getDashboardOverview(
    user: RequestUser,
    query: { businessId?: string; storeId?: string; from?: string; to?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const storeId = this.resolveStoreFilter(user, query.storeId);
    const businessId = this.resolveBusinessFilter(user, query.businessId);
    const hideProfit = user.tenantRole === TenantRole.STAFF;

    const end = query.to ? new Date(query.to) : new Date();
    const start = query.from
      ? new Date(query.from)
      : new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    const [windowMetrics, todayMetrics, pendingInvoices, products, recentSales, stores] =
      await Promise.all([
        this.computeProfitWindow(orgId, start, end, storeId, businessId),
        this.computeProfitWindow(orgId, todayStart, todayEnd, storeId, businessId),
        this.prisma.invoice.findMany({
          where: {
            organizationId: orgId,
            status: { in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIAL, InvoiceStatus.OVERDUE] },
            ...(storeId ? { storeId } : {}),
            ...(businessId && !storeId ? { businessId } : {}),
          },
          include: { customer: { select: { id: true, name: true, phone: true } } },
          orderBy: { dueDate: 'asc' },
        }),
        this.prisma.product.findMany({
          where: {
            organizationId: orgId,
            deletedAt: null,
            ...(storeId ? { storeId } : {}),
            ...(businessId && !storeId ? { businessId } : {}),
          },
        }),
        this.prisma.sale.findMany({
          where: {
            organizationId: orgId,
            ...(storeId ? { storeId } : {}),
            ...(businessId && !storeId ? { businessId } : {}),
          },
          orderBy: { saleDate: 'desc' },
          take: 8,
          include: {
            store: { select: { name: true } },
            customer: { select: { name: true } },
          },
        }),
        this.prisma.store.findMany({
          where: {
            organizationId: orgId,
            deletedAt: null,
            ...(storeId ? { id: storeId } : {}),
            ...(businessId ? { businessId } : {}),
          },
        }),
      ]);

    const pendingPaymentsPaise = pendingInvoices.reduce(
      (sum, inv) => sum + Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount)),
      0,
    );

    const inventoryValuePaise = products.reduce(
      (sum, p) => sum + p.availableQty * toPaise(p.avgCost),
      0,
    );

    const lowStockProducts = products
      .filter((p) => p.availableQty <= p.minStockLevel)
      .map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        availableQty: p.availableQty,
        minStockLevel: p.minStockLevel,
      }));

    const topProducts = await this.getProductProfitability(user, {
      storeId,
      businessId,
      from: start.toISOString(),
      to: end.toISOString(),
    });

    // Daily chart series for the last 14 days from sales/expenses
    const chartDays = 14;
    const chartStart = new Date();
    chartStart.setHours(0, 0, 0, 0);
    chartStart.setDate(chartStart.getDate() - (chartDays - 1));

    const summaries = await this.prisma.dailySummary.findMany({
      where: {
        organizationId: orgId,
        summaryDate: { gte: chartStart },
        ...(storeId ? { storeId } : {}),
        ...(businessId && !storeId ? { businessId } : {}),
      },
      orderBy: { summaryDate: 'asc' },
    });

    const dailyMap = new Map<string, { revenue: number; cogs: number; grossProfit: number; netProfit: number; expenses: number }>();
    for (let i = 0; i < chartDays; i++) {
      const d = new Date(chartStart);
      d.setDate(d.getDate() + i);
      const key = d.toISOString().slice(0, 10);
      dailyMap.set(key, { revenue: 0, cogs: 0, grossProfit: 0, netProfit: 0, expenses: 0 });
    }
    for (const s of summaries) {
      const key = s.summaryDate.toISOString().slice(0, 10);
      const prev = dailyMap.get(key) || { revenue: 0, cogs: 0, grossProfit: 0, netProfit: 0, expenses: 0 };
      dailyMap.set(key, {
        revenue: fromPaise(toPaise(prev.revenue) + toPaise(s.revenue)),
        cogs: fromPaise(toPaise(prev.cogs) + toPaise(s.cogs)),
        grossProfit: fromPaise(toPaise(prev.grossProfit) + toPaise(s.grossProfit)),
        netProfit: fromPaise(toPaise(prev.netProfit) + toPaise(s.netProfit)),
        expenses: fromPaise(toPaise(prev.expenses) + toPaise(s.expenses)),
      });
    }

    const storePerformance = stores.map((st) => {
      const stMetrics = this.aggregateProfitRows(
        windowMetrics._raw.sales.filter((s) => s.storeId === st.id),
        windowMetrics._raw.returns.filter((r) => r.storeId === st.id),
        windowMetrics._raw.expenses.filter((e) => e.storeId === st.id),
      );
      return {
        storeId: st.id,
        storeName: st.name,
        city: st.city,
        revenue: stMetrics.revenue,
        orders: stMetrics.orderCount,
        ...(hideProfit
          ? {}
          : { grossProfit: stMetrics.grossProfit, netProfit: stMetrics.netProfit }),
      };
    });

    const dailySummaryInsight = hideProfit
      ? `Today: ₹${todayMetrics.revenue.toLocaleString('en-IN')} in sales across ${todayMetrics.orderCount} orders. ${lowStockProducts.length} items need restocking.`
      : `Today's revenue is ₹${todayMetrics.revenue.toLocaleString('en-IN')} with ₹${todayMetrics.netProfit.toLocaleString('en-IN')} net profit (${todayMetrics.grossMarginPct}% gross margin). ${pendingInvoices.length} invoices pending worth ₹${fromPaise(pendingPaymentsPaise).toLocaleString('en-IN')}.`;

    return {
      kpis: {
        totalRevenue: windowMetrics.revenue,
        grossProfit: hideProfit ? null : windowMetrics.grossProfit,
        netProfit: hideProfit ? null : windowMetrics.netProfit,
        totalExpenses: hideProfit ? null : windowMetrics.expenses,
        pendingPayments: fromPaise(pendingPaymentsPaise),
        totalOrders: windowMetrics.orderCount,
        inventoryValue: hideProfit ? null : fromPaise(inventoryValuePaise),
        lowStockCount: lowStockProducts.length,
        todayRevenue: todayMetrics.revenue,
        todayNetProfit: hideProfit ? null : todayMetrics.netProfit,
      },
      charts: {
        revenueVsProfit: Array.from(dailyMap.entries()).map(([date, vals]) => ({
          date,
          revenue: vals.revenue,
          ...(hideProfit
            ? {}
            : {
                cogs: vals.cogs,
                grossProfit: vals.grossProfit,
                netProfit: vals.netProfit,
                expenses: vals.expenses,
              }),
        })),
        storePerformance,
      },
      widgets: {
        topSellingProducts: topProducts.topSelling.slice(0, 5),
        lowStockAlerts: lowStockProducts.slice(0, 8),
        recentTransactions: recentSales.map((s) => ({
          id: s.id,
          invoiceNumber: s.invoiceNumber,
          storeName: s.store.name,
          customerName: s.customer?.name || 'Walk-in',
          amount: Number(s.totalAmount),
          paymentMode: s.paymentMode,
          saleDate: s.saleDate,
        })),
        pendingInvoices: pendingInvoices.slice(0, 6),
        aiDailySummary: dailySummaryInsight,
      },
    };
  }

  async getDailyProfit(
    user: RequestUser,
    query: { storeId?: string; businessId?: string; date?: string; from?: string; to?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const storeId = this.resolveStoreFilter(user, query.storeId);
    const businessId = this.resolveBusinessFilter(user, query.businessId);

    const targetDate = query.date ? new Date(query.date) : new Date();
    const start = query.from ? new Date(query.from) : new Date(targetDate);
    if (!query.from) start.setHours(0, 0, 0, 0);
    const end = query.to ? new Date(query.to) : new Date(targetDate);
    if (!query.to) end.setHours(23, 59, 59, 999);

    const { _raw: _unusedDailyRaw, ...cleanDaily } = await this.computeProfitWindow(
      orgId,
      start,
      end,
      storeId,
      businessId,
    );
    return cleanDaily;
  }

  async getMonthlyProfit(
    user: RequestUser,
    query: { storeId?: string; businessId?: string; year?: number },
  ) {
    const orgId = this.ensureOrg(user);
    const storeId = this.resolveStoreFilter(user, query.storeId);
    const businessId = this.resolveBusinessFilter(user, query.businessId);
    const year = Number(query.year) || new Date().getFullYear();

    const yearStart = new Date(year, 0, 1, 0, 0, 0, 0);
    const yearEnd = new Date(year, 11, 31, 23, 59, 59, 999);
    const scopeFilter = storeId ? { storeId } : businessId ? { businessId } : {};

    const [yearSales, yearReturns, yearExpenses] = await this.prisma.withTenantContext(
      orgId,
      false,
      (tx) =>
        Promise.all([
          tx.sale.findMany({
            where: { organizationId: orgId, saleDate: { gte: yearStart, lte: yearEnd }, ...scopeFilter },
            select: { saleDate: true, subtotal: true, taxAmount: true, discountAmount: true, totalCogs: true },
          }),
          tx.return.findMany({
            where: { organizationId: orgId, createdAt: { gte: yearStart, lte: yearEnd }, ...scopeFilter },
            select: { createdAt: true, refundAmount: true, cogsReversed: true },
          }),
          tx.expense.findMany({
            where: { organizationId: orgId, expenseDate: { gte: yearStart, lte: yearEnd }, ...scopeFilter },
            select: { expenseDate: true, category: true, amount: true },
          }),
        ]),
    );

    const salesByMonth = Array.from({ length: 12 }, () => [] as typeof yearSales);
    const returnsByMonth = Array.from({ length: 12 }, () => [] as typeof yearReturns);
    const expensesByMonth = Array.from({ length: 12 }, () => [] as typeof yearExpenses);

    for (const s of yearSales) {
      const idx = s.saleDate.getMonth();
      if (idx >= 0 && idx < 12) salesByMonth[idx].push(s);
    }
    for (const r of yearReturns) {
      const idx = r.createdAt.getMonth();
      if (idx >= 0 && idx < 12) returnsByMonth[idx].push(r);
    }
    for (const e of yearExpenses) {
      const idx = e.expenseDate.getMonth();
      if (idx >= 0 && idx < 12) expensesByMonth[idx].push(e);
    }

    const months = Array.from({ length: 12 }, (_, m) => {
      const start = new Date(year, m, 1, 0, 0, 0, 0);
      const metrics = this.aggregateProfitRows(
        salesByMonth[m],
        returnsByMonth[m],
        expensesByMonth[m],
      );
      return {
        month: `${year}-${String(m + 1).padStart(2, '0')}`,
        label: start.toLocaleString('en-IN', { month: 'short' }),
        ...metrics,
      };
    });

    const yearlyTotals = months.reduce(
      (acc, m) => ({
        revenue: fromPaise(toPaise(acc.revenue) + toPaise(m.revenue)),
        cogs: fromPaise(toPaise(acc.cogs) + toPaise(m.cogs)),
        grossProfit: fromPaise(toPaise(acc.grossProfit) + toPaise(m.grossProfit)),
        expenses: fromPaise(toPaise(acc.expenses) + toPaise(m.expenses)),
        netProfit: fromPaise(toPaise(acc.netProfit) + toPaise(m.netProfit)),
        orderCount: acc.orderCount + m.orderCount,
      }),
      { revenue: 0, cogs: 0, grossProfit: 0, expenses: 0, netProfit: 0, orderCount: 0 },
    );

    return { year, months, yearlyTotals };
  }

  async getProductProfitability(
    user: RequestUser,
    query: { storeId?: string; businessId?: string; from?: string; to?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const storeId = this.resolveStoreFilter(user, query.storeId);
    const businessId = this.resolveBusinessFilter(user, query.businessId);
    const hideProfit = user.tenantRole === TenantRole.STAFF;

    const saleFilter: any = {};
    if (storeId) saleFilter.storeId = storeId;
    else if (businessId) saleFilter.businessId = businessId;
    if (query.from || query.to) {
      saleFilter.saleDate = {};
      if (query.from) saleFilter.saleDate.gte = new Date(query.from);
      if (query.to) saleFilter.saleDate.lte = new Date(query.to);
    }

    const items = await this.prisma.saleItem.findMany({
      where: {
        organizationId: orgId,
        sale: saleFilter,
      },
      include: {
        product: { select: { id: true, name: true, sku: true } },
        returns: true,
        sale: {
          select: {
            totalAmount: true,
            items: { select: { lineTotal: true } },
          },
        },
      },
    });

    const map = new Map<
      string,
      { productId: string; name: string; sku: string; qtySold: number; revenuePaise: number; cogsPaise: number }
    >();

    for (const item of items) {
      const returnedQty = item.returns.reduce((s, r) => s + r.qty, 0);
      const returnedRevPaise = item.returns.reduce((s, r) => s + toPaise(r.refundAmount), 0);
      const returnedCogsPaise = item.returns.reduce((s, r) => s + toPaise(r.cogsReversed), 0);

      const saleLineSumPaise = item.sale.items.reduce(
        (s, i) => s + toPaise(i.lineTotal),
        0,
      );
      const itemNetPaidPaise =
        saleLineSumPaise > 0
          ? Math.round(toPaise(item.lineTotal) * (toPaise(item.sale.totalAmount) / saleLineSumPaise))
          : 0;

      const entry = map.get(item.productId) || {
        productId: item.productId,
        name: item.product.name,
        sku: item.product.sku,
        qtySold: 0,
        revenuePaise: 0,
        cogsPaise: 0,
      };

      entry.qtySold += Math.max(0, item.qty - returnedQty);
      entry.revenuePaise += Math.max(0, itemNetPaidPaise - returnedRevPaise);
      entry.cogsPaise += Math.max(0, toPaise(item.cogsSnapshot) - returnedCogsPaise);
      map.set(item.productId, entry);
    }

    const list = Array.from(map.values()).map((p) => {
      const grossProfitPaise = p.revenuePaise - p.cogsPaise;
      return {
        productId: p.productId,
        name: p.name,
        sku: p.sku,
        qtySold: p.qtySold,
        revenue: fromPaise(p.revenuePaise),
        ...(hideProfit
          ? {}
          : {
              cogs: fromPaise(p.cogsPaise),
              grossProfit: fromPaise(grossProfitPaise),
              marginPct: calcPercentage(grossProfitPaise, p.revenuePaise),
            }),
      };
    });

    const topSelling = [...list].sort((a, b) => b.revenue - a.revenue);
    const lossMaking = hideProfit
      ? []
      : list.filter((p: any) => p.grossProfit < 0 || p.marginPct < 5);

    return { topSelling, lossMaking };
  }

  async exportProfitCsv(user: RequestUser, query: { storeId?: string; year?: number }) {
    const monthly = await this.getMonthlyProfit(user, query);
    const header = 'month,orders,gross_sales,returns,discounts,revenue,cogs,gross_profit,expenses,net_profit,gross_margin_pct';
    const rows = monthly.months.map((m) =>
      [
        m.month,
        m.orderCount,
        m.grossSales,
        m.returns,
        m.discounts,
        m.revenue,
        m.cogs,
        m.grossProfit,
        m.expenses,
        m.netProfit,
        m.grossMarginPct,
      ].join(','),
    );
    return [header, ...rows].join('\n');
  }
}
