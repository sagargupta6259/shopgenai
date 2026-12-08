'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch, formatInr } from '@/lib/api';

export default function PurchasesPage() {
  const { selectedStoreId, businesses } = useDashboard();
  const [purchases, setPurchases] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState('10');
  const [unitCost, setUnitCost] = useState('400');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const allStores = businesses.flatMap((b) => b.stores || []);
  const activeStoreId = selectedStoreId || allStores[0]?.id || '';

  async function load() {
    setErr('');
    const [p, pr, sup] = await Promise.all([
      apiFetch(`/purchases${activeStoreId ? `?storeId=${activeStoreId}` : ''}`),
      apiFetch('/products?limit=100'),
      apiFetch('/suppliers'),
    ]);
    setPurchases(p);
    setProducts(pr.data || []);
    setSuppliers(sup);
  }

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const sid = sp.get('supplierId');
      const pid = sp.get('productId');
      if (sid) setSupplierId(sid);
      if (pid) setProductId(pid);
    }
  }, []);

  useEffect(() => {
    load().catch((e: any) => setErr(e?.message || 'Failed to load purchases data'));
  }, [activeStoreId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStoreId || submitting) return;
    setMsg('');
    setErr('');
    setSubmitting(true);
    try {
      await apiFetch('/purchases', {
        method: 'POST',
        body: JSON.stringify({
          storeId: activeStoreId,
          supplierId: supplierId || undefined,
          invoiceNumber: invoiceNumber || undefined,
          items: [{ productId, qty: Number(qty), unitCost: Number(unitCost) }],
        }),
      });
      setMsg('Purchase saved. Inventory & Weighted Average Cost updated.');
      setInvoiceNumber('');
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Failed to save purchase');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchases & Stock Entry"
        subtitle="Recording a purchase automatically updates inventory batches and Weighted Average Cost (WAC)"
        actions={
          <>
            <Link
              href="/dashboard/suppliers"
              className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50"
            >
              Manage Suppliers →
            </Link>
            <Link
              href="/dashboard/inventory"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              View Stock →
            </Link>
          </>
        }
      />

      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-xs text-emerald-900">{msg}</div>}
      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2 text-xs text-rose-800">{err}</div>}

      <form onSubmit={handleCreate} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-600">Supplier</label>
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
            <option value="">Direct / Walk-in</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Product</label>
          <select required value={productId} onChange={(e) => setProductId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
            <option value="">Select Product</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Qty</label>
          <input required min={1} type="number" value={qty} onChange={(e) => setQty(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Unit Cost (₹)</label>
          <input required min={0} step="0.01" type="number" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Bill #</label>
          <input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="SUP-991" />
        </div>
        <button disabled={submitting} type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">
          <Plus className="h-4 w-4" /> {submitting ? 'Saving...' : 'Save Purchase'}
        </button>
      </form>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Bill #</th>
              <th className="px-4 py-3">Store</th>
              <th className="px-4 py-3">Supplier</th>
              <th className="px-4 py-3">Items</th>
              <th className="px-4 py-3">Total Amount</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {purchases.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                  No purchases recorded yet.
                </td>
              </tr>
            ) : (
              purchases.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 text-slate-500">{new Date(p.purchaseDate).toLocaleDateString('en-IN')}</td>
                  <td className="px-4 py-3 font-medium">{p.invoiceNumber || p.id.slice(0, 8)}</td>
                  <td className="px-4 py-3">{p.store?.name}</td>
                  <td className="px-4 py-3">{p.supplier?.name || 'Direct'}</td>
                  <td className="px-4 py-3">{p.items?.map((i: any) => `${i.product?.name} x${i.qty}`).join(', ')}</td>
                  <td className="px-4 py-3 font-bold">{formatInr(p.totalAmount)}</td>
                  <td className="px-4 py-3"><span className="rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 font-semibold">{p.paymentStatus}</span></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
