'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch, formatInr } from '@/lib/api';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';

export default function ReportsPage() {
  const { selectedBusinessId, selectedStoreId } = useDashboard();
  const [stores, setStores] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    setErr('');
    const topParams = new URLSearchParams();
    if (selectedBusinessId) topParams.set('businessId', selectedBusinessId);
    if (selectedStoreId) topParams.set('storeId', selectedStoreId);
    Promise.all([
      apiFetch(`/stores/compare${selectedBusinessId ? `?businessId=${selectedBusinessId}` : ''}`),
      apiFetch(`/reports/products/top${topParams.toString() ? `?${topParams.toString()}` : ''}`),
    ])
      .then(([s, p]) => {
        setStores(s);
        setProducts(p.topSelling || []);
      })
      .catch((e: any) => setErr(e?.message || 'Failed to load reports'));
  }, [selectedBusinessId, selectedStoreId]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Analytics"
        subtitle="Store-wise comparison and product profitability breakdown"
        actions={
          <>
            <Link
              href="/dashboard/profit"
              className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50"
            >
              Profit &amp; Loss →
            </Link>
            <Link
              href="/dashboard/advisor"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              Ask AI Advisor →
            </Link>
          </>
        }
      />

      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2 text-xs text-rose-800">{err}</div>}

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-bold text-slate-900 mb-3">Store Performance Comparison</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-2.5">Store</th>
                <th className="px-4 py-2.5">City</th>
                <th className="px-4 py-2.5">Orders</th>
                <th className="px-4 py-2.5">Revenue</th>
                <th className="px-4 py-2.5">Gross Profit</th>
                <th className="px-4 py-2.5">Expenses</th>
                <th className="px-4 py-2.5">Net Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stores.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    No store comparison data yet.
                  </td>
                </tr>
              ) : (
                stores.map((s) => (
                  <tr key={s.storeId}>
                    <td className="px-4 py-2.5 font-semibold">{s.storeName}</td>
                    <td className="px-4 py-2.5">{s.city}</td>
                    <td className="px-4 py-2.5">{s.orders}</td>
                    <td className="px-4 py-2.5">{formatInr(s.revenue)}</td>
                    <td className="px-4 py-2.5">{s.grossProfit !== undefined ? formatInr(s.grossProfit) : '—'}</td>
                    <td className="px-4 py-2.5">{s.expenses !== undefined ? formatInr(s.expenses) : '—'}</td>
                    <td className="px-4 py-2.5 font-bold text-emerald-700">{s.netProfit !== undefined ? formatInr(s.netProfit) : '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-bold text-slate-900 mb-3">Top Products Report</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-2.5">Product</th>
                <th className="px-4 py-2.5">SKU</th>
                <th className="px-4 py-2.5">Units Sold</th>
                <th className="px-4 py-2.5">Revenue</th>
                <th className="px-4 py-2.5">Gross Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    No product sales recorded yet.
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr key={p.productId}>
                    <td className="px-4 py-2.5 font-semibold">{p.name}</td>
                    <td className="px-4 py-2.5">{p.sku}</td>
                    <td className="px-4 py-2.5">{p.qtySold}</td>
                    <td className="px-4 py-2.5">{formatInr(p.revenue)}</td>
                    <td className="px-4 py-2.5 font-bold text-emerald-700">{p.grossProfit !== undefined ? formatInr(p.grossProfit) : '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
