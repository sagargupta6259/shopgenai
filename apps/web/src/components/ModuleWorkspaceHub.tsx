'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FolderKanban,
  Layers,
  PlusCircle,
} from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import {
  canRoleAccess,
  getModuleBySlug,
  ModuleSlug,
  QUICK_ACTIONS,
} from '@/lib/navigation';

export function ModuleWorkspaceHub({ slug }: { slug: ModuleSlug }) {
  const { user, businesses, selectedBusinessId, selectedStoreId } = useDashboard();
  const { lang } = useI18n();
  const hi = lang === 'hi';
  const role = user?.memberships?.[0]?.role;

  const mod = getModuleBySlug(slug);
  const [loading, setLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<Record<string, any>>({});

  useEffect(() => {
    let active = true;
    async function loadModuleData() {
      setLoading(true);
      const bizQs = selectedBusinessId ? `?businessId=${selectedBusinessId}` : '';
      const storeQs = selectedStoreId ? `?storeId=${selectedStoreId}` : '';
      try {
        if (slug === 'products') {
          const [prodRes, invRes] = await Promise.all([
            apiFetch(`/products${bizQs}`),
            apiFetch(`/inventory/intelligence${storeQs}`),
          ]);
          if (active) setSnapshot({ products: prodRes?.data || [], inventory: invRes || {} });
        } else if (slug === 'sales') {
          const canFinance = canRoleAccess(role, [
            'BUSINESS_OWNER',
            'BUSINESS_ADMIN',
            'STORE_MANAGER',
            'ACCOUNTANT',
          ]);
          const [salesRes, invRes] = await Promise.all([
            apiFetch(`/sales${storeQs}`),
            canFinance ? apiFetch(`/invoices${storeQs}`) : Promise.resolve({ invoices: [], summary: {} }),
          ]);
          if (active) setSnapshot({ sales: Array.isArray(salesRes) ? salesRes : [], invoices: invRes });
        } else if (slug === 'purchases') {
          const [purRes, supRes] = await Promise.all([
            apiFetch(`/purchases${storeQs}`),
            apiFetch(`/suppliers${bizQs}`),
          ]);
          if (active) {
            setSnapshot({
              purchases: Array.isArray(purRes) ? purRes : [],
              suppliers: Array.isArray(supRes) ? supRes : [],
            });
          }
        } else if (slug === 'finance') {
          const [profitRes, expRes, invRes] = await Promise.all([
            apiFetch(`/reports/profit/daily${storeQs}`),
            apiFetch(`/expenses${storeQs}`),
            apiFetch(`/invoices${storeQs}`),
          ]);
          if (active) {
            setSnapshot({
              profit: profitRes || {},
              expenses: Array.isArray(expRes) ? expRes : [],
              invoices: invRes || {},
            });
          }
        } else if (slug === 'customers') {
          const canAds = canRoleAccess(role, [
            'BUSINESS_OWNER',
            'BUSINESS_ADMIN',
            'MARKETING_MANAGER',
            'AGENCY_MANAGER',
            'AGENCY_STAFF',
          ]);
          const [custRes, adsRes] = await Promise.all([
            apiFetch(`/customers${bizQs}`),
            canAds ? apiFetch('/ads/campaigns') : Promise.resolve([]),
          ]);
          if (active) {
            setSnapshot({
              customers: Array.isArray(custRes) ? custRes : [],
              campaigns: Array.isArray(adsRes) ? adsRes : [],
            });
          }
        } else if (slug === 'reports') {
          const canFinance = canRoleAccess(role, [
            'BUSINESS_OWNER',
            'BUSINESS_ADMIN',
            'STORE_MANAGER',
            'ACCOUNTANT',
          ]);
          const [dashRes, convRes] = await Promise.all([
            canFinance ? apiFetch(`/reports/dashboard${bizQs}`) : Promise.resolve({}),
            apiFetch('/ai/conversations').catch(() => []),
          ]);
          if (active) {
            setSnapshot({
              dash: dashRes || {},
              conversations: Array.isArray(convRes) ? convRes : [],
            });
          }
        } else if (slug === 'settings') {
          const canTeam = canRoleAccess(role, ['BUSINESS_OWNER', 'BUSINESS_ADMIN']);
          const [subRes, teamRes] = await Promise.all([
            canRoleAccess(role, ['BUSINESS_OWNER'])
              ? apiFetch('/billing/subscription').catch(() => null)
              : Promise.resolve(null),
            canTeam ? apiFetch('/team').catch(() => []) : Promise.resolve([]),
          ]);
          if (active) {
            setSnapshot({
              subscription: subRes,
              team: Array.isArray(teamRes) ? teamRes : [],
            });
          }
        }
      } catch {
        // Keep workspace accessible even if one summary call fails
      } finally {
        if (active) setLoading(false);
      }
    }
    loadModuleData();
    return () => {
      active = false;
    };
  }, [slug, selectedBusinessId, selectedStoreId, role]);

  if (!mod) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-white p-8 text-center text-sm text-rose-700">
        Workspace module not found.
      </div>
    );
  }

  if (!canRoleAccess(role, mod.roles)) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-white p-8 text-center">
        <AlertTriangle className="h-7 w-7 text-amber-600 mx-auto" />
        <h2 className="mt-3 text-base font-bold text-slate-900">
          {hi ? 'अनुमति सीमित है' : 'Access Restricted'}
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          {hi
            ? 'आपके वर्तमान रोल को इस वर्कस्पेस की अनुमति नहीं है।'
            : 'Your current role does not have permission to open this module.'}
        </p>
        <Link
          href="/dashboard"
          className="mt-4 inline-flex items-center rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white"
        >
          {hi ? 'डैशबोर्ड पर जाएं' : 'Back to Dashboard'}
        </Link>
      </div>
    );
  }

  const moduleTools = mod.tools.filter((tool) => canRoleAccess(role, tool.roles));
  const modulePages = mod.items.filter((sub) => canRoleAccess(role, sub.roles));
  const moduleActions = QUICK_ACTIONS.filter(
    (qa) => qa.moduleId === slug && canRoleAccess(role, qa.roles),
  );

  // Compute live summary metrics cleanly per module
  const kpiCards: Array<{ label: string; value: string; hint?: string }> = (() => {
    if (slug === 'products') {
      const prods = snapshot.products || [];
      const inv = snapshot.inventory || {};
      const lowStock = inv.lowStockAlerts?.length ?? inv.lowStockProducts?.length ?? 0;
      return [
        { label: hi ? 'कुल प्रोडक्ट्स' : 'Total SKUs', value: String(prods.length) },
        { label: hi ? 'कम स्टॉक अलर्ट' : 'Low Stock Alerts', value: String(lowStock) },
        {
          label: hi ? 'स्टॉक मूल्य (WAC)' : 'Inventory Value',
          value: role === 'STAFF' ? 'Restricted' : formatInr(inv.totalInventoryValue || 0),
        },
      ];
    }
    if (slug === 'sales') {
      const sales = snapshot.sales || [];
      const rev = sales.reduce((s: number, x: any) => s + Number(x.totalAmount || 0), 0);
      const pending = snapshot.invoices?.summary?.totalOutstanding || 0;
      return [
        { label: hi ? 'रिकॉर्डेड सेल्स' : 'Completed Sales', value: String(sales.length) },
        { label: hi ? 'कुल बिक्री राशि' : 'Sales Total', value: formatInr(rev) },
        { label: hi ? 'बकाया क्रेडिट बिल' : 'Pending Invoices', value: formatInr(pending) },
      ];
    }
    if (slug === 'purchases') {
      const pur = snapshot.purchases || [];
      const sup = snapshot.suppliers || [];
      const totalSpend = pur.reduce((s: number, x: any) => s + Number(x.totalAmount || 0), 0);
      const payable = sup.reduce((s: number, x: any) => s + Number(x.balance || 0), 0);
      return [
        { label: hi ? 'खरीद ऑर्डर्स' : 'Purchase Bills', value: String(pur.length) },
        { label: hi ? 'कुल खरीद' : 'Total Purchases', value: formatInr(totalSpend) },
        { label: hi ? 'सप्लायर्स' : 'Active Suppliers', value: String(sup.length) },
        { label: hi ? 'सप्लायर बकाया' : 'Supplier Payables', value: formatInr(payable) },
      ];
    }
    if (slug === 'finance') {
      const p = snapshot.profit || {};
      const invSum = snapshot.invoices?.summary || {};
      return [
        { label: hi ? 'आज की बिक्री' : 'Today Revenue', value: formatInr(p.revenue || 0) },
        { label: hi ? 'शुद्ध मुनाफ़ा' : 'Today Net Profit', value: formatInr(p.netProfit || 0) },
        { label: hi ? 'खर्चे' : 'Recorded Expenses', value: String((snapshot.expenses || []).length) },
        { label: hi ? 'बकाया वसूली' : 'Outstanding Invoices', value: formatInr(invSum.totalOutstanding || 0) },
      ];
    }
    if (slug === 'customers') {
      const custs = snapshot.customers || [];
      const vips = custs.filter((c: any) => c.segment === 'VIP').length;
      const dues = custs.reduce((s: number, c: any) => s + Number(c.outstandingBalance || 0), 0);
      return [
        { label: hi ? 'कुल ग्राहक' : 'Total Customers', value: String(custs.length) },
        { label: hi ? 'VIP ग्राहक' : 'VIP Customers', value: String(vips) },
        { label: hi ? 'कुल बकाया' : 'Customer Dues', value: formatInr(dues) },
        { label: hi ? 'कैंपेन ड्राफ्ट' : 'Ad Campaigns', value: String((snapshot.campaigns || []).length) },
      ];
    }
    if (slug === 'reports') {
      const k = snapshot.dash?.kpis || {};
      return [
        { label: hi ? '30-दिन बिक्री' : '30d Revenue', value: formatInr(k.totalRevenue || 0) },
        { label: hi ? '30-दिन मुनाफ़ा' : '30d Net Profit', value: formatInr(k.netProfit || 0) },
        { label: hi ? 'AI बातचीत' : 'Saved AI Insights', value: String((snapshot.conversations || []).length) },
      ];
    }
    // settings
    const totalStores = businesses.reduce((s, b) => s + (b.stores?.length || 0), 0);
    return [
      { label: hi ? 'बिज़नेस' : 'Businesses', value: String(businesses.length) },
      { label: hi ? 'कुल स्टोर्स' : 'Total Stores', value: String(totalStores) },
      { label: hi ? 'टीम सदस्य' : 'Team Members', value: String((snapshot.team || []).length || 1) },
      {
        label: hi ? 'प्लान स्टेटस' : 'Plan Status',
        value: user?.activeOrganization?.subscriptionStatus || 'TRIAL_ACTIVE',
      },
    ];
  })();

  return (
    <div className="space-y-6">
      <PageHeader
        title={hi ? mod.titleHi : mod.titleEn}
        subtitle={hi ? mod.summaryHi : mod.summaryEn}
        actions={
          <>
            {moduleActions.map((qa) => {
              const Icon = qa.icon;
              return (
                <Link
                  key={qa.id}
                  href={qa.href}
                  className="sg-btn inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white shadow-xs hover:opacity-95"
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{hi ? qa.titleHi : qa.titleEn}</span>
                </Link>
              );
            })}
            {modulePages[0] && (
              <Link
                href={modulePages[0].href}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 min-h-[38px] text-xs font-semibold text-slate-800 hover:bg-emerald-50"
              >
                <span>{hi ? modulePages[0].titleHi : modulePages[0].titleEn}</span>
                <ArrowRight className="h-3.5 w-3.5 text-emerald-700" />
              </Link>
            )}
          </>
        }
      />

      {/* Live Module Snapshot KPIs */}
      <div className="grid grid-cols-1 min-[376px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {kpiCards.map((k) => (
          <div
            key={k.label}
            className="sg-card rounded-2xl border border-emerald-950/10 bg-white p-4 shadow-xs"
          >
            <div className="text-xs font-medium text-slate-500">{k.label}</div>
            <div className="mt-1.5 text-xl font-bold text-slate-950 tabular-nums">
              {loading ? '…' : k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Primary Workspace Pages */}
      {modulePages.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-emerald-700" />
            {hi ? 'मुख्य पेजेस' : 'Core Module Views'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            {modulePages.map((page) => {
              const Icon = page.icon;
              return (
                <Link
                  key={page.href}
                  href={page.href}
                  className="group rounded-2xl border border-emerald-950/10 bg-white p-4 shadow-xs hover:border-emerald-400/70 hover:shadow-md transition flex items-start gap-3.5"
                >
                  <div className="h-10 w-10 rounded-xl bg-emerald-50 border border-emerald-200/70 text-emerald-700 flex items-center justify-center shrink-0 group-hover:bg-emerald-700 group-hover:text-white transition">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-slate-900 flex items-center justify-between gap-2">
                      <span className="truncate">{hi ? page.titleHi : page.titleEn}</span>
                      <ArrowRight className="h-4 w-4 text-slate-300 group-hover:text-emerald-700 shrink-0" />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {hi ? page.descriptionHi : page.descriptionEn}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Complete Feature & Workflow Directory for this Module */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <FolderKanban className="h-3.5 w-3.5 text-emerald-700" />
          {hi ? 'इस मॉड्यूल के सभी टूल्स व वर्कफ़्लो' : 'All Tools & Workflows in This Workspace'}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {moduleTools.map((tool) => (
            <Link
              key={tool.id}
              href={tool.href}
              className="group rounded-xl border border-stone-200 bg-white px-4 py-3.5 hover:border-emerald-400 hover:bg-emerald-50/30 transition flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-900 group-hover:text-emerald-800">
                    {hi ? tool.titleHi : tool.titleEn}
                  </span>
                  {tool.badge && (
                    <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                      {tool.badge}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 line-clamp-2">
                  {hi ? tool.descriptionHi : tool.descriptionEn}
                </p>
              </div>
              <ArrowRight className="h-3.5 w-3.5 text-slate-300 group-hover:text-emerald-700 shrink-0" />
            </Link>
          ))}
        </div>
      </section>

      {/* Connected Live Contextual Shortcuts (Real Records) */}
      {!loading && slug === 'products' && (snapshot.products || []).length > 0 && (
        <section className="rounded-2xl border border-emerald-950/10 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {hi ? 'स्टॉक स्थिति और तेज़ एक्शन' : 'Product Stock & Connected Workflows'}
            </h3>
            <Link href="/dashboard/products" className="text-xs font-semibold text-emerald-700 hover:underline">
              {hi ? 'सभी देखें →' : 'Open Full Catalog →'}
            </Link>
          </div>
          <div className="divide-y divide-stone-100 text-xs">
            {(snapshot.products || []).slice(0, 5).map((p: any) => (
              <div key={p.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-900">{p.name}</span>
                  <span className="ml-2 text-slate-400">SKU: {p.sku}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-700">{p.availableQty} left</span>
                  <Link
                    href={`/dashboard/sales?productId=${p.id}`}
                    className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    {hi ? 'POS में बेचें →' : 'Sell in POS →'}
                  </Link>
                  {canRoleAccess(role, ['BUSINESS_OWNER', 'BUSINESS_ADMIN', 'STORE_MANAGER', 'ACCOUNTANT']) && (
                    <Link
                      href={`/dashboard/purchases?productId=${p.id}`}
                      className="rounded-lg bg-stone-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-stone-200"
                    >
                      {hi ? 'स्टॉक मंगवाएं →' : 'Restock →'}
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {!loading && slug === 'purchases' && (snapshot.suppliers || []).length > 0 && (
        <section className="rounded-2xl border border-emerald-950/10 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {hi ? 'सप्लायर्स से सीधे खरीद बनाएं' : 'Quick Supplier Purchase Orders'}
            </h3>
            <Link href="/dashboard/suppliers" className="text-xs font-semibold text-emerald-700 hover:underline">
              {hi ? 'सभी सप्लायर्स →' : 'All Suppliers →'}
            </Link>
          </div>
          <div className="divide-y divide-stone-100 text-xs">
            {(snapshot.suppliers || []).slice(0, 5).map((s: any) => (
              <div key={s.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-900">{s.name}</span>
                  <span className="ml-2 text-slate-400">
                    {hi ? 'बकाया:' : 'Payable:'} {formatInr(s.balance || 0)}
                  </span>
                </div>
                <Link
                  href={`/dashboard/purchases?supplierId=${s.id}`}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <PlusCircle className="h-3 w-3" />
                  {hi ? 'खरीद दर्ज करें' : 'Create Purchase'}
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {!loading && slug === 'finance' && (snapshot.invoices?.invoices || []).length > 0 && (
        <section className="rounded-2xl border border-emerald-950/10 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {hi ? 'बकाया इनवॉइस और वसूली' : 'Pending Invoices & Collections'}
            </h3>
            <Link href="/dashboard/payment-recovery" className="text-xs font-semibold text-emerald-700 hover:underline">
              {hi ? 'रिकवरी खोलें →' : 'Open Recovery →'}
            </Link>
          </div>
          <div className="divide-y divide-stone-100 text-xs">
            {(snapshot.invoices.invoices || []).slice(0, 5).map((inv: any) => (
              <div key={inv.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-900">{inv.invoiceNumber}</span>
                  <span className="ml-2 text-slate-500">{inv.customer?.name || 'Customer'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-800">{formatInr(inv.amount)}</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      inv.status === 'PAID'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {inv.status === 'PAID' && <CheckCircle2 className="h-3 w-3" />}
                    {inv.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
