'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function ExpensesPage() {
  const { selectedStoreId, businesses } = useDashboard();
  const { lang } = useI18n();
  const hi = lang === 'hi';
  const [expenses, setExpenses] = useState<any[]>([]);
  const [category, setCategory] = useState('Rent');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const allStores = businesses.flatMap((b) => b.stores || []);
  const activeStoreId = selectedStoreId || allStores[0]?.id || '';

  async function load() {
    setErr('');
    const res = await apiFetch(`/expenses${activeStoreId ? `?storeId=${activeStoreId}` : ''}`);
    setExpenses(res);
  }

  useEffect(() => {
    load().catch((e: any) => setErr(e?.message || 'Could not load expenses'));
  }, [activeStoreId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStoreId || submitting) return;
    setMsg('');
    setErr('');
    setSubmitting(true);
    try {
      await apiFetch('/expenses', {
        method: 'POST',
        body: JSON.stringify({ storeId: activeStoreId, category, description, amount: Number(amount) }),
      });
      setAmount('');
      setDescription('');
      setMsg('Operating expense recorded and net profit updated.');
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Failed to record expense');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={hi ? 'परिचालन खर्च' : 'Operating Expenses'}
        subtitle={
          hi
            ? 'किराया, वेतन, बिजली, लॉजिस्टिक्स ट्रैक करें और सकल लाभ से घटाएं'
            : 'Track rent, salaries, electricity, logistics, and deduct from Gross Profit'
        }
        actions={
          <Link
            href="/dashboard/profit"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            {hi ? 'P&L और प्रॉफिट देखें →' : 'View Profit & P&L →'}
          </Link>
        }
      />

      {msg && <div className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-2 text-xs text-blue-900">{msg}</div>}
      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2 text-xs text-rose-800">{err}</div>}

      <form onSubmit={handleCreate} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-600">Category</label>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
            <option>Rent</option>
            <option>Staff Salary</option>
            <option>Electricity & Internet</option>
            <option>Logistics & Packaging</option>
            <option>Marketing</option>
            <option>Other</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Description</label>
          <input value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="Monthly shop rent" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Amount (₹)</label>
          <input required type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="15000" />
        </div>
        <button disabled={submitting} type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">
          <Plus className="h-4 w-4" /> {submitting ? 'Saving...' : 'Record Expense'}
        </button>
      </form>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Store</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Description</th>
              <th className="px-4 py-3">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {expenses.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                  No operating expenses recorded yet.
                </td>
              </tr>
            ) : (
              expenses.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 text-slate-500">{new Date(e.expenseDate).toLocaleDateString('en-IN')}</td>
                  <td className="px-4 py-3">{e.store?.name}</td>
                  <td className="px-4 py-3 font-medium">{e.category}</td>
                  <td className="px-4 py-3 text-slate-600">{e.description || '—'}</td>
                  <td className="px-4 py-3 font-bold text-rose-600">{formatInr(e.amount)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
