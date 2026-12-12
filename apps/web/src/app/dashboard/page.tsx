'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
  Legend,
} from 'recharts';
import {
  AlertTriangle,
  Bot,
  CreditCard,
  IndianRupee,
  Package,
  RefreshCw,
  ShoppingCart,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import {
  AnimatedNumber,
  DashboardOverviewSkeleton,
  EmptyStatePanel,
  PREMIUM_EASE,
  StaggerCard,
  StaggerGrid,
} from '@/components/MotionPrimitives';
import { apiFetch, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { canRoleAccess, MODULES, QUICK_ACTIONS } from '@/lib/navigation';

export default function DashboardOverviewPage() {
  const { user, selectedBusinessId, selectedStoreId, dateRange } = useDashboard();
  const { lang, t } = useI18n();
  const hi = lang === 'hi';
  const role = user?.memberships?.[0]?.role;
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const fetchOverview = useCallback(async () => {
    setError('');
    if (!data) setLoading(true);
    else setRefreshing(true);

    const now = new Date();
    const days = dateRange === 'today' ? 0 : dateRange === '7d' ? 7 : dateRange === '90d' ? 90 : 30;
    const from = new Date(now);
    if (days === 0) from.setHours(0, 0, 0, 0);
    else from.setDate(from.getDate() - days);

    const qs = new URLSearchParams();
    if (selectedBusinessId) qs.set('businessId', selectedBusinessId);
    if (selectedStoreId) qs.set('storeId', selectedStoreId);
    qs.set('from', from.toISOString());
    qs.set('to', now.toISOString());

    try {
      const res = await apiFetch(`/reports/dashboard?${qs.toString()}`);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load dashboard');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedBusinessId, selectedStoreId, dateRange]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  if (loading && !data) {
    return <DashboardOverviewSkeleton />;
  }

  if (error && !data) {
    return (
      <EmptyStatePanel
        icon={<AlertTriangle className="h-5 w-5 text-rose-600" />}
        title="Could not load dashboard metrics"
        description={error}
        onRetry={fetchOverview}
      />
    );
  }

  const kpis = data?.kpis || {};
  const cards: Array<{
    label: string;
    numeric: number | null;
    currency: boolean;
    restrictedText?: string;
    icon: any;
    color: string;
  }> = [
    { label: t('kpiTotalRevenue'), numeric: Number(kpis.totalRevenue || 0), currency: true, icon: IndianRupee, color: 'text-teal-700 bg-teal-50' },
    {
      label: t('kpiGrossProfit'),
      numeric: kpis.grossProfit === null ? null : Number(kpis.grossProfit || 0),
      currency: true,
      restrictedText: t('restrictedLabel'),
      icon: TrendingUp,
      color: 'text-emerald-600 bg-emerald-50',
    },
    {
      label: t('kpiNetProfit'),
      numeric: kpis.netProfit === null ? null : Number(kpis.netProfit || 0),
      currency: true,
      restrictedText: t('restrictedLabel'),
      icon: TrendingUp,
      color: 'text-emerald-600 bg-emerald-50',
    },
    {
      label: t('kpiTotalExpenses'),
      numeric: kpis.totalExpenses === null ? null : Number(kpis.totalExpenses || 0),
      currency: true,
      restrictedText: t('restrictedLabel'),
      icon: Wallet,
      color: 'text-amber-600 bg-amber-50',
    },
    { label: t('kpiPendingPayments'), numeric: Number(kpis.pendingPayments || 0), currency: true, icon: CreditCard, color: 'text-rose-600 bg-rose-50' },
    { label: t('kpiTotalOrders'), numeric: Number(kpis.totalOrders || 0), currency: false, icon: ShoppingCart, color: 'text-teal-600 bg-teal-50' },
    {
      label: t('kpiInventoryValue'),
      numeric: kpis.inventoryValue === null ? null : Number(kpis.inventoryValue || 0),
      currency: true,
      restrictedText: t('restrictedLabel'),
      icon: Package,
      color: 'text-cyan-600 bg-cyan-50',
    },
    { label: t('kpiLowStock'), numeric: Number(kpis.lowStockCount || 0), currency: false, icon: AlertTriangle, color: 'text-orange-600 bg-orange-50' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-950">{t('businessOverview')}</h1>
            {refreshing && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                <RefreshCw className="h-3 w-3 animate-spin" /> {t('updatingLabel')}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {t('overviewSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard/sales"
            className="sg-btn inline-flex items-center justify-center min-h-[42px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-600/20 hover:opacity-95"
          >
            {t('newPosSale')}
          </Link>
          <Link
            href="/dashboard/purchases"
            className="sg-btn inline-flex items-center justify-center min-h-[42px] rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-emerald-50/60"
          >
            {t('recordPurchase')}
          </Link>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          <span>{error}</span>
          <button type="button" onClick={fetchOverview} className="font-semibold underline">
            {hi ? 'पुनः प्रयास करें' : 'Retry'}
          </button>
        </div>
      )}

      {/* AI Daily Business Summary */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: PREMIUM_EASE }}
        className="sg-card rounded-2xl border border-emerald-900/50 bg-gradient-to-r from-[#071412] via-[#0B201C] to-[#0E2923] text-white p-4 sm:p-5 flex items-start gap-3.5 shadow-md"
      >
        <div className="h-10 w-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
          <Bot className="h-5 w-5" />
        </div>
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
            {t('aiDailySummary')}
            <Sparkles className="h-3 w-3 text-amber-300" />
          </div>
          <p className="mt-1 text-sm text-slate-100">{data?.widgets?.aiDailySummary}</p>
        </div>
      </motion.div>

      {/* Smart Quick Actions */}
      <section className="space-y-2.5" aria-label="Smart Quick Actions">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            {t('quickActionsTitle')}
          </h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {QUICK_ACTIONS.filter((qa) => canRoleAccess(role, qa.roles)).map((qa) => {
            const Icon = qa.icon;
            return (
              <Link
                key={qa.id}
                href={qa.href}
                className={`sg-btn rounded-xl px-3 py-2.5 min-h-[44px] flex items-center gap-2.5 text-left transition shadow-xs ${
                  qa.accent.includes('from-') ? `bg-gradient-to-r ${qa.accent}` : qa.accent
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">{hi ? qa.titleHi : qa.titleEn}</div>
                  <div
                    className={`text-[10px] truncate ${
                      qa.accent.includes('text-white') ? 'text-[#101B2B]/85 font-medium' : 'text-slate-500'
                    }`}
                  >
                    {hi ? qa.subtitleHi : qa.subtitleEn}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 8 KPI Cards with Staggered Entrance & Counting Numbers */}
      <StaggerGrid className="grid grid-cols-1 min-[376px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <StaggerCard
              key={c.label}
              className="sg-card rounded-2xl border border-emerald-950/10 bg-white p-4 shadow-xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{c.label}</span>
                <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${c.color}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-2 text-xl font-bold text-slate-950 tabular-nums">
                {c.numeric === null ? (
                  c.restrictedText
                ) : (
                  <AnimatedNumber
                    value={c.numeric}
                    formatter={c.currency ? (v) => formatInr(v) : undefined}
                  />
                )}
              </div>
            </StaggerCard>
          );
        })}
      </StaggerGrid>

      {/* Charts with smooth reveal */}
      <div className={`grid grid-cols-1 lg:grid-cols-3 gap-6 transition-opacity duration-200 ${refreshing ? 'opacity-75' : 'opacity-100'}`}>
        <div className="sg-card min-w-0 lg:col-span-2 rounded-2xl border border-emerald-950/10 bg-white p-4 sm:p-5 shadow-xs">
          <h2 className="text-sm font-bold text-slate-900 mb-4">
            {t('revenueVsProfit')}
          </h2>
          <div className="h-60 sm:h-72 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.charts?.revenueVsProfit || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #cbd5e1',
                    boxShadow: '0 8px 24px -6px rgba(7,20,18,0.12)',
                    fontSize: '12px',
                  }}
                />
                <Legend />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  name={hi ? 'राजस्व (₹)' : 'Revenue (₹)'}
                  stroke="#0d9488"
                  strokeWidth={2.2}
                  fill="#ccfbf1"
                  animationDuration={550}
                  animationEasing="ease-out"
                />
                <Area
                  type="monotone"
                  dataKey="netProfit"
                  name={hi ? 'शुद्ध लाभ (₹)' : 'Net Profit (₹)'}
                  stroke="#059669"
                  strokeWidth={2.2}
                  fill="#d1fae5"
                  animationDuration={550}
                  animationEasing="ease-out"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="sg-card min-w-0 rounded-2xl border border-emerald-950/10 bg-white p-4 sm:p-5 shadow-xs">
          <h2 className="text-sm font-bold text-slate-900 mb-4">
            {t('storePerformance')}
          </h2>
          <div className="h-60 sm:h-72 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.charts?.storePerformance || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="storeName" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #cbd5e1',
                    boxShadow: '0 8px 24px -6px rgba(7,20,18,0.12)',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="revenue" name={hi ? 'राजस्व (₹)' : 'Revenue (₹)'} fill="#0d9488" radius={[8, 8, 0, 0]} animationDuration={550} />
                <Bar dataKey="netProfit" name={hi ? 'शुद्ध लाभ (₹)' : 'Net Profit (₹)'} fill="#059669" radius={[8, 8, 0, 0]} animationDuration={550} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Widgets Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="sg-card rounded-2xl border border-stone-200/80 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">{t('topSellingProducts')}</h3>
          {data?.widgets?.topSellingProducts?.length ? (
            <div className="space-y-2.5">
              {data.widgets.topSellingProducts.map((p: any) => (
                <div key={p.productId} className="flex items-center justify-between text-xs border-b border-slate-100 pb-2">
                  <div>
                    <div className="font-semibold text-slate-900">{p.name}</div>
                    <div className="text-slate-500">{p.qtySold} {t('soldLabel')}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-slate-900">{formatInr(p.revenue)}</div>
                    {p.grossProfit !== undefined && (
                      <div className="text-emerald-600">+{formatInr(p.grossProfit)}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyStatePanel
              icon={<ShoppingCart className="h-4 w-4" />}
              title={t('noSalesYet')}
              description={t('noSalesDesc')}
            />
          )}
        </div>

        <div className="sg-card rounded-2xl border border-stone-200/80 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">{t('lowStockAlerts')}</h3>
          {data?.widgets?.lowStockAlerts?.length ? (
            <div className="space-y-2.5">
              {data.widgets.lowStockAlerts.map((p: any) => (
                <div key={p.id} className="flex items-center justify-between text-xs border-b border-slate-100 pb-2">
                  <div>
                    <div className="font-semibold text-slate-900">{p.name}</div>
                    <div className="text-slate-500">SKU: {p.sku}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-rose-700 font-semibold">
                      {p.availableQty} {t('leftLabel')}
                    </span>
                    <Link
                      href={`/dashboard/purchases?productId=${p.id}`}
                      className="text-[11px] font-semibold text-emerald-700 hover:underline"
                    >
                      {hi ? 'मंगवाएं →' : 'Restock →'}
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-8 text-center">{t('allStockHealthy')}</p>
          )}
        </div>

        <div className="sg-card rounded-2xl border border-stone-200/80 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">{t('recentTransactions')}</h3>
          {data?.widgets?.recentTransactions?.length ? (
            <div className="space-y-2.5">
              {data.widgets.recentTransactions.map((tx: any) => (
                <div key={tx.id} className="flex items-center justify-between text-xs border-b border-slate-100 pb-2">
                  <div>
                    <div className="font-semibold text-slate-900">{tx.invoiceNumber}</div>
                    <div className="text-slate-500">{tx.customerName} • {tx.paymentMode}</div>
                  </div>
                  <div className="font-bold text-slate-900">{formatInr(tx.amount)}</div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyStatePanel
              icon={<CreditCard className="h-4 w-4" />}
              title={t('noTxYet')}
              description={t('noTxDesc')}
            />
          )}
        </div>
      </div>

      {/* Connected Business Workspaces */}
      <section className="space-y-2.5" aria-label="Business Workspaces">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          {t('exploreModulesTitle')}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {MODULES.filter((m) => m.id !== 'dashboard' && canRoleAccess(role, m.roles)).map((m) => {
            const Icon = m.icon;
            return (
              <Link
                key={m.id}
                href={m.hubHref}
                className="group rounded-2xl border border-emerald-950/10 bg-white p-4 shadow-xs hover:border-emerald-400 transition flex items-start gap-3"
              >
                <div className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 group-hover:bg-emerald-700 group-hover:text-white transition">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 group-hover:text-emerald-800 truncate">
                    {hi ? m.titleHi : m.titleEn}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 line-clamp-2">
                    {hi ? m.summaryHi : m.summaryEn}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
