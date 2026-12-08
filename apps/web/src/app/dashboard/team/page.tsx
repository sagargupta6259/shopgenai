'use client';

import React, { useEffect, useState } from 'react';
import { Plus, Shield } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch } from '@/lib/api';

const TEAM_ROLES = [
  'BUSINESS_ADMIN',
  'STORE_MANAGER',
  'ACCOUNTANT',
  'MARKETING_MANAGER',
  'STAFF',
  'AGENCY_MANAGER',
  'AGENCY_STAFF',
];

export default function TeamPage() {
  const { businesses } = useDashboard();
  const [members, setMembers] = useState<any[]>([]);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    role: 'STORE_MANAGER',
    businessId: '',
    storeId: '',
  });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const allStores = businesses.flatMap((b) => b.stores || []);

  async function load() {
    setErr('');
    const res = await apiFetch('/team');
    setMembers(res);
  }

  useEffect(() => {
    load().catch((e: any) => setErr(e?.message || 'Could not load team members'));
  }, []);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setMsg('');
    setErr('');
    setSubmitting(true);
    try {
      await apiFetch('/team', {
        method: 'POST',
        body: JSON.stringify({
          fullName: form.fullName,
          email: form.email,
          password: form.password,
          role: form.role,
          businessId: form.businessId || undefined,
          storeId: form.storeId || undefined,
        }),
      });
      setForm({ fullName: '', email: '', password: '', role: 'STORE_MANAGER', businessId: '', storeId: '' });
      setMsg('Team member added with role-based permissions.');
      await load();
    } catch (error: any) {
      setErr(error?.message || 'Failed to add team member');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team & Permissions (RBAC)"
        subtitle="Assign granular roles. Staff cannot view purchase costs or profit reports; Store Managers are scoped to their assigned store."
      />

      {msg && <div className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-2 text-xs text-blue-900">{msg}</div>}
      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2 text-xs text-rose-800">{err}</div>}

      <form onSubmit={handleInvite} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-600">Full Name</label>
          <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="Amit Verma" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Email</label>
          <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="amit@store.in" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Temp Password</label>
          <input required minLength={8} type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Role</label>
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
            {TEAM_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Assigned Store</label>
          <select value={form.storeId} onChange={(e) => setForm({ ...form, storeId: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
            <option value="">All Stores</option>
            {allStores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <button disabled={submitting} type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">
          <Plus className="h-4 w-4" /> {submitting ? 'Adding...' : 'Add Member'}
        </button>
      </form>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">Member</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Assigned Scope</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {members.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">{m.user?.fullName}</div>
                  <div className="text-slate-500">{m.user?.email}</div>
                </td>
                <td className="px-4 py-3">
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 font-semibold text-blue-700">
                    <Shield className="h-3 w-3" /> {m.role}
                  </span>
                </td>
                <td className="px-4 py-3 text-slate-600">
                  {m.store ? `${m.store.name} (${m.store.city})` : m.business ? m.business.name : 'Organization-wide'}
                </td>
                <td className="px-4 py-3">{m.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
