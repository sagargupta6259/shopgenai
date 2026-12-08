'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { Download } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { AnimatedNumber, StaggerCard, StaggerGrid } from '@/components/MotionPrimitives';
import { apiFetch, downloadAuthenticatedFile, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function ProfitTrackerPage() {
  const { selectedStoreId } = useDashboard();
  const { lang, t } = useI18n();
  const hi = lang === 'hi';
  const [today, setToday] = useState<any>(null);
  const [monthly, setMonthly] = useState<any>(null);
  const [products, setProducts] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    const qs = selectedStoreId ? `?storeId=${selectedStoreId}` : '';
    Promise.all([
      apiFetch(`/reports/profit/daily${qs}`),
      apiFetch(`/reports/profit/monthly${qs}`),
      apiFetch(`/reports/products/top${qs}`),
    ])
      .then(([d, m, p]) => {
        setToday(d);
        setMonthly(m);
        setProducts(p);
      })
      .catch((e) => setError(e.message));
  }, [selectedStoreId]);

  if (error) {
    return <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">{error}</div>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('navProfitTracker')}
        subtitle={
          hi
            ? 'सटीक WAC COGS स्नैपशॉट • राजस्व − COGS = सकल लाभ − खर्च = शुद्ध लाभ'
            : 'Deterministic WAC COGS snapshots • Revenue − COGS = Gross Profit − Expenses = Net Profit'
        }
        actions={
          <>
            <Link
              href="/dashboard/expenses?action=add"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              {hi ? '+ खर्च जोड़ें' : '+ Add Expense'}
            </Link>
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedFile(
                  `/reports/profit/export${selectedStoreId ? `?storeId=${selectedStoreId}` : ''}`,
                  'shopgen-profit-report.csv',
                ).catch((e: any) => setError(e?.message || 'CSV export failed'))
              }
              className="sg-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" /> {hi ? 'प्रॉफिट CSV डाउनलोड' : 'Export Profit CSV'}
            </button>
          </>
        }
      />

      {/* Today's & Yearly Summary */}
      <StaggerGrid className="grid grid-cols-1 min-[376px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">{hi ? 'आज का राजस्व' : "Today's Revenue"}</div>
          <div className="mt-1 text-xl font-bold text-slate-950 tabular-nums">
            <AnimatedNumber value={Number(today?.revenue || 0)} formatter={(v) => formatInr(v)} />
          </div>
        </StaggerCard>
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Today&apos;s Net Profit</div>
          <div className="mt-1 text-xl font-bold text-emerald-600 tabular-nums">
            <AnimatedNumber value={Number(today?.netProfit || 0)} formatter={(v) => formatInr(v)} />
          </div>
        </StaggerCard>
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Today&apos;s Gross Margin</div>
          <div className="mt-1 text-xl font-bold text-blue-600 tabular-nums">
            <AnimatedNumber value={Number(today?.grossMarginPct || 0)} formatter={(v) => `${Math.round(v)}%`} />
          </div>
        </StaggerCard>
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Yearly Revenue</div>
          <div className="mt-1 text-xl font-bold text-slate-950 tabular-nums">
            <AnimatedNumber value={Number(monthly?.yearlyTotals?.revenue || 0)} formatter={(v) => formatInr(v)} />
          </div>
        </StaggerCard>
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Yearly Net Profit</div>
          <div className="mt-1 text-xl font-bold text-emerald-700 tabular-nums">
            <AnimatedNumber value={Number(monthly?.yearlyTotals?.netProfit || 0)} formatter={(v) => formatInr(v)} />
          </div>
        </StaggerCard>
      </StaggerGrid>

      {/* Monthly P&L Chart */}
      <div className="sg-card min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 className="text-sm font-bold text-slate-900 mb-4">Monthly Revenue, COGS & Net Profit ({monthly?.year || new Date().getFullYear()})</h2>
        <div className="h-60 sm:h-72 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthly?.months || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
              <Tooltip contentStyle={{ borderRadius: '12px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
              <Legend />
              <Bar dataKey="revenue" name="Revenue (₹)" fill="#0d9488" radius={[6, 6, 0, 0]} animationDuration={550} />
              <Bar dataKey="cogs" name="COGS (₹)" fill="#f59e0b" radius={[6, 6, 0, 0]} animationDuration={550} />
              <Bar dataKey="netProfit" name="Net Profit (₹)" fill="#059669" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Product-wise Profit & Loss-Making */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Product-Wise Profit</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2">Qty</th>
                  <th className="px-3 py-2">Revenue</th>
                  <th className="px-3 py-2">Gross Profit</th>
                  <th className="px-3 py-2">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(products?.topSelling || []).map((p: any) => (
                  <tr key={p.productId}>
                    <td className="px-3 py-2 font-medium">{p.name}</td>
                    <td className="px-3 py-2">{p.qtySold}</td>
                    <td className="px-3 py-2">{formatInr(p.revenue)}</td>
                    <td className="px-3 py-2 font-bold text-emerald-700">{formatInr(p.grossProfit)}</td>
                    <td className="px-3 py-2">{p.marginPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Low-Margin / Loss-Making Products (&lt;5% margin)</h3>
          {products?.lossMaking?.length ? (
            <div className="space-y-2">
              {products.lossMaking.map((p: any) => (
                <div key={p.productId} className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs">
                  <span className="font-semibold text-rose-900">{p.name}</span>
                  <span className="text-rose-700 font-bold">{formatInr(p.grossProfit)} ({p.marginPct}%)</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-8 text-center">No loss-making products detected.</p>
          )}
        </div>
      </div>
    </div>
  );
}
