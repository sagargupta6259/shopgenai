'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, Store, Trash2 } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch, formatInr } from '@/lib/api';

export default function StoresPage() {
  const { selectedBusinessId, refreshProfile } = useDashboard();
  const [stores, setStores] = useState<any[]>([]);
  const [comparison, setComparison] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    if (!selectedBusinessId) return;
    setErr('');
    const [st, cmp] = await Promise.all([
      apiFetch(`/businesses/${selectedBusinessId}/stores`),
      apiFetch(`/stores/compare?businessId=${selectedBusinessId}`),
    ]);
    setStores(st);
    setComparison(cmp);
  }

  useEffect(() => {
    load().catch((e: any) => setErr(e?.message || 'Could not load stores'));
  }, [selectedBusinessId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBusinessId) return;
    setMsg('');
    setErr('');
    try {
      await apiFetch(`/businesses/${selectedBusinessId}/stores`, {
        method: 'POST',
        body: JSON.stringify({ name, city, code }),
      });
      setName('');
      setCity('');
      setCode('');
      setMsg('Store added.');
      await load();
      await refreshProfile();
    } catch (e: any) {
      setErr(e?.message || 'Could not add store');
    }
  }

  async function handleArchive(id: string) {
    if (!confirm('Archive this store? Historical sales records remain preserved.')) return;
    setErr('');
    try {
      await apiFetch(`/stores/${id}`, { method: 'DELETE' });
      await load();
      await refreshProfile();
    } catch (e: any) {
      setErr(e?.message || 'Could not archive store');
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stores & Branch Comparison"
        subtitle="Add branches, compare store revenue & profit, and archive inactive stores safely"
        actions={
          <Link
            href="/dashboard/businesses"
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50"
          >
            Businesses →
          </Link>
        }
      />

      {msg && <div className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-2 text-xs text-blue-900">{msg}</div>}
      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2 text-xs text-rose-800">{err}</div>}

      <form onSubmit={handleCreate} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-600">Store Name</label>
          <input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="Connaught Place Branch" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">City</label>
          <input required value={city} onChange={(e) => setCity(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="New Delhi" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Store Code</label>
          <input value={code} onChange={(e) => setCode(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="DEL-02" />
        </div>
        <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2.5 text-xs font-semibold text-white">
          <Plus className="h-4 w-4" /> Add Store
        </button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {stores.map((s) => {
          const perf = comparison.find((c) => c.storeId === s.id);
          return (
            <div key={s.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <Store className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="font-bold text-slate-900 text-sm">{s.name}</div>
                    <div className="text-xs text-slate-500">{s.city} {s.code ? `• ${s.code}` : ''}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleArchive(s.id)}
                  aria-label="Archive store"
                  className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                  title="Archive store"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                <div>
                  <span className="text-slate-500">Revenue</span>
                  <div className="font-bold text-slate-900">{formatInr(perf?.revenue || 0)}</div>
                </div>
                <div>
                  <span className="text-slate-500">Net Profit</span>
                  <div className="font-bold text-emerald-700">{formatInr(perf?.netProfit || 0)}</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
