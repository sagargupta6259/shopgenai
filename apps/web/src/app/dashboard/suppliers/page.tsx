'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch, formatInr } from '@/lib/api';

export default function SuppliersPage() {
  const { selectedBusinessId } = useDashboard();
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [form, setForm] = useState({ name: '', phone: '', email: '', leadDays: '3' });
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    setErr('');
    const res = await apiFetch(`/suppliers${selectedBusinessId ? `?businessId=${selectedBusinessId}` : ''}`);
    setSuppliers(res);
  }

  useEffect(() => {
    load().catch((e: any) => setErr(e?.message || 'Could not load suppliers'));
  }, [selectedBusinessId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setMsg('');
    setErr('');
    setSubmitting(true);
    try {
      await apiFetch('/suppliers', {
        method: 'POST',
        body: JSON.stringify({
          businessId: selectedBusinessId || undefined,
          name: form.name,
          phone: form.phone,
          email: form.email,
          leadDays: Number(form.leadDays),
        }),
      });
      setForm({ name: '', phone: '', email: '', leadDays: '3' });
      setMsg('Supplier added successfully.');
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Could not add supplier');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Suppliers & Distributors"
        subtitle="Track supplier lead times for reorder points and payable balances"
        actions={
          <Link
            href="/dashboard/purchases"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            Record Purchase →
          </Link>
        }
      />

      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-xs text-emerald-900">{msg}</div>}
      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2 text-xs text-rose-800">{err}</div>}

      <form onSubmit={handleCreate} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-600">Supplier Name</label>
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="Bharat Textiles" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Phone</label>
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="+91 98..." />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Email</label>
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="sales@supplier.in" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Lead Days</label>
          <input type="number" min={1} value={form.leadDays} onChange={(e) => setForm({ ...form, leadDays: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <button disabled={submitting} type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">
          <Plus className="h-4 w-4" /> {submitting ? 'Adding...' : 'Add Supplier'}
        </button>
      </form>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">Lead Time</th>
              <th className="px-4 py-3">Payable Balance</th>
              <th className="px-4 py-3 text-right">Workflow</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {suppliers.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                  No suppliers added yet.
                </td>
              </tr>
            ) : (
              suppliers.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-semibold text-slate-900">{s.name}</td>
                  <td className="px-4 py-3 text-slate-600">{s.phone || '—'} {s.email ? `• ${s.email}` : ''}</td>
                  <td className="px-4 py-3">{s.leadDays} days</td>
                  <td className="px-4 py-3 font-bold">{formatInr(s.balance)}</td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/dashboard/purchases?supplierId=${s.id}`}
                      className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      New Purchase →
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
