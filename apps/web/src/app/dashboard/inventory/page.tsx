'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRightLeft, PackageCheck } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch, formatInr } from '@/lib/api';

export default function InventoryPage() {
  const { selectedStoreId, businesses } = useDashboard();
  const [intel, setIntel] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [adjForm, setAdjForm] = useState({ productId: '', qtyDelta: '0', notes: '' });
  const [xferForm, setXferForm] = useState({ fromStoreId: '', toStoreId: '', productId: '', qty: '1' });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const allStores = businesses.flatMap((b) => b.stores || []);

  async function load() {
    setErr('');
    const [intelRes, prodRes] = await Promise.all([
      apiFetch(`/inventory/intelligence${selectedStoreId ? `?storeId=${selectedStoreId}` : ''}`),
      apiFetch('/products?limit=100'),
    ]);
    setIntel(intelRes);
    setProducts(prodRes.data || []);
    if (allStores.length > 0 && !xferForm.fromStoreId) {
      setXferForm((prev) => ({ ...prev, fromStoreId: allStores[0].id, toStoreId: allStores[1]?.id || allStores[0].id }));
    }
  }

  useEffect(() => {
    load().catch((e: any) => setErr(e?.message || 'Failed to load inventory intelligence'));
  }, [selectedStoreId]);

  async function handleAdjust(e: React.FormEvent) {
    e.preventDefault();
    const storeId = selectedStoreId || allStores[0]?.id;
    if (!storeId) return;
    setMsg('');
    setErr('');
    try {
      await apiFetch('/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          storeId,
          productId: adjForm.productId,
          qtyDelta: Number(adjForm.qtyDelta),
          notes: adjForm.notes,
        }),
      });
      setMsg('Stock adjusted.');
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Stock adjustment failed');
    }
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      await apiFetch('/inventory/transfer', {
        method: 'POST',
        body: JSON.stringify({
          fromStoreId: xferForm.fromStoreId,
          toStoreId: xferForm.toStoreId,
          productId: xferForm.productId,
          qty: Number(xferForm.qty),
        }),
      });
      setMsg('Inter-store stock transfer completed.');
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Inter-store transfer failed');
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Inventory & Stock Intelligence"
        subtitle="Reorder Point = (Average Daily Sales × Supplier Lead Days) + Safety Stock"
        actions={
          <>
            <Link
              href="/dashboard/purchases"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              Receive Purchase →
            </Link>
            <Link
              href="/dashboard/products"
              className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50"
            >
              All Products →
            </Link>
          </>
        }
      />

      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-xs text-emerald-900">{msg}</div>}
      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2 text-xs text-rose-800">{err}</div>}

      <div className="grid grid-cols-1 min-[376px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Inventory Valuation</div>
          <div className="mt-1 text-xl font-bold text-slate-950">{formatInr(intel?.totalInventoryValue || 0)}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Low Stock Alerts</div>
          <div className="mt-1 text-xl font-bold text-rose-600">{intel?.lowStockAlerts?.length || 0}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Reorder Suggestions</div>
          <div className="mt-1 text-xl font-bold text-blue-600">{intel?.reorderSuggestions?.length || 0}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Dead Stock Items (30d)</div>
          <div className="mt-1 text-xl font-bold text-amber-600">{intel?.deadStock?.length || 0}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleAdjust} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <PackageCheck className="h-4 w-4 text-blue-600" /> Quick Stock Adjustment
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select required value={adjForm.productId} onChange={(e) => setAdjForm({ ...adjForm, productId: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-xs">
              <option value="">Select Product</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.availableQty})</option>
              ))}
            </select>
            <input required type="number" value={adjForm.qtyDelta} onChange={(e) => setAdjForm({ ...adjForm, qtyDelta: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="Delta (+/-)" />
            <input value={adjForm.notes} onChange={(e) => setAdjForm({ ...adjForm, notes: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="Reason" />
          </div>
          <button type="submit" className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white">Apply Adjustment</button>
        </form>

        <form onSubmit={handleTransfer} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <ArrowRightLeft className="h-4 w-4 text-emerald-600" /> Inter-Store Stock Transfer
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
            <select value={xferForm.fromStoreId} onChange={(e) => setXferForm({ ...xferForm, fromStoreId: e.target.value })} className="rounded-xl border border-slate-300 px-2 py-2 text-xs">
              {allStores.map((s) => <option key={s.id} value={s.id}>From: {s.name}</option>)}
            </select>
            <select value={xferForm.toStoreId} onChange={(e) => setXferForm({ ...xferForm, toStoreId: e.target.value })} className="rounded-xl border border-slate-300 px-2 py-2 text-xs">
              {allStores.map((s) => <option key={s.id} value={s.id}>To: {s.name}</option>)}
            </select>
            <select required value={xferForm.productId} onChange={(e) => setXferForm({ ...xferForm, productId: e.target.value })} className="rounded-xl border border-slate-300 px-2 py-2 text-xs">
              <option value="">Product</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input required min={1} type="number" value={xferForm.qty} onChange={(e) => setXferForm({ ...xferForm, qty: e.target.value })} className="rounded-xl border border-slate-300 px-2 py-2 text-xs" />
          </div>
          <button type="submit" className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">Transfer Stock</button>
        </form>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-bold text-slate-900 mb-3">Recent Stock Movements</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Store</th>
                <th className="px-3 py-2">Product</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Qty Delta</th>
                <th className="px-3 py-2">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(intel?.recentMovements || []).map((m: any) => (
                <tr key={m.id}>
                  <td className="px-3 py-2 text-slate-500">{new Date(m.createdAt).toLocaleString('en-IN')}</td>
                  <td className="px-3 py-2">{m.store?.name}</td>
                  <td className="px-3 py-2 font-medium">{m.product?.name}</td>
                  <td className="px-3 py-2">{m.type}</td>
                  <td className={`px-3 py-2 font-bold ${m.qtyDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {m.qtyDelta >= 0 ? `+${m.qtyDelta}` : m.qtyDelta}
                  </td>
                  <td className="px-3 py-2 text-slate-500">{m.notes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
