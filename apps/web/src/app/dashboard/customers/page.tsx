'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function CustomersPage() {
  const { selectedBusinessId, selectedStoreId } = useDashboard();
  const { lang } = useI18n();
  const hi = lang === 'hi';
  const [customers, setCustomers] = useState<any[]>([]);
  const [form, setForm] = useState({ name: '', phone: '', email: '', whatsappOptIn: true });
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    setErr('');
    const res = await apiFetch(`/customers${selectedBusinessId ? `?businessId=${selectedBusinessId}` : ''}`);
    setCustomers(res);
  }

  useEffect(() => {
    load().catch((e: any) => setErr(e?.message || 'Could not load customers'));
  }, [selectedBusinessId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setMsg('');
    setErr('');
    setSubmitting(true);
    try {
      await apiFetch('/customers', {
        method: 'POST',
        body: JSON.stringify({
          businessId: selectedBusinessId || undefined,
          storeId: selectedStoreId || undefined,
          ...form,
        }),
      });
      setForm({ name: '', phone: '', email: '', whatsappOptIn: true });
      setMsg('Customer profile saved.');
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Could not add customer');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={hi ? 'AI ग्राहक मैनेजर' : 'AI Customer Manager'}
        subtitle={
          hi
            ? 'ग्राहक प्रोफ़ाइल, VIP और नियमित खरीदार विभाजन और उधार बैलेंस'
            : 'Customer profiles, VIP & Repeat-buyer segmentation, and credit balances'
        }
        actions={
          <Link
            href="/dashboard/advertising"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            {hi ? 'AI विज्ञापन →' : 'AI Advertising →'}
          </Link>
        }
      />

      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-xs text-emerald-900">{msg}</div>}
      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2 text-xs text-rose-800">{err}</div>}

      <form onSubmit={handleCreate} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-600">Customer Name</label>
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="Mehta Traders" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Phone</label>
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="+91 98..." />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Email</label>
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="accounts@mehta.in" />
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-700 py-2">
          <input type="checkbox" checked={form.whatsappOptIn} onChange={(e) => setForm({ ...form, whatsappOptIn: e.target.checked })} />
          WhatsApp Opt-In
        </label>
        <button disabled={submitting} type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">
          <Plus className="h-4 w-4" /> {submitting ? 'Adding...' : 'Add Customer'}
        </button>
      </form>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">Segment</th>
              <th className="px-4 py-3">Orders</th>
              <th className="px-4 py-3">Total Spent</th>
              <th className="px-4 py-3">Outstanding Due</th>
              <th className="px-4 py-3 text-right">Workflow</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {customers.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                  No customers recorded yet.
                </td>
              </tr>
            ) : (
              customers.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-semibold text-slate-900">{c.name}</td>
                  <td className="px-4 py-3 text-slate-600">{c.phone || '—'} {c.email ? `• ${c.email}` : ''}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-emerald-50 text-emerald-700 px-2.5 py-0.5 font-semibold">{c.segment}</span>
                  </td>
                  <td className="px-4 py-3">{c.orderCount}</td>
                  <td className="px-4 py-3 font-semibold">{formatInr(c.totalSpent)}</td>
                  <td className="px-4 py-3 font-bold text-rose-600">{formatInr(c.outstandingBalance)}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Link
                        href={`/dashboard/sales?customerId=${c.id}`}
                        className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        POS Bill
                      </Link>
                      {Number(c.outstandingBalance) > 0 && (
                        <Link
                          href={`/dashboard/payment-recovery?search=${encodeURIComponent(c.name)}`}
                          className="rounded-lg bg-amber-50 border border-amber-200 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                        >
                          Collect
                        </Link>
                      )}
                    </div>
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
