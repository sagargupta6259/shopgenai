'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Briefcase, Plus } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import {
  MilestoneCelebration,
  StaggerCard,
  StaggerGrid,
  SuccessToastBanner,
} from '@/components/MotionPrimitives';
import { apiFetch } from '@/lib/api';

export default function BusinessesPage() {
  const { businesses, refreshProfile } = useDashboard();
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [gstin, setGstin] = useState('');
  const [loading, setLoading] = useState(false);
  const [milestoneKey, setMilestoneKey] = useState(0);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMsg('');
    setErrMsg('');
    try {
      await apiFetch('/businesses', {
        method: 'POST',
        body: JSON.stringify({ name, category, gstin }),
      });
      setName('');
      setCategory('');
      setGstin('');
      setMilestoneKey((k) => k + 1);
      setMsg('Business created successfully with a default Main Store.');
      await refreshProfile();
    } catch (err: any) {
      setErrMsg(err.message || 'Could not create business');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <MilestoneCelebration triggerKey={milestoneKey} />
      <PageHeader
        title="Businesses"
        subtitle="Manage multiple isolated businesses under your organization"
        actions={
          <Link
            href="/dashboard/stores"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            Manage Stores →
          </Link>
        }
      />

      <SuccessToastBanner message={msg} onDismiss={() => setMsg('')} />
      {errMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
          {errMsg}
        </div>
      )}

      <form onSubmit={handleCreate} className="sg-card rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-600">Business Name</label>
          <input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="Apex Retail Pvt Ltd" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Category</label>
          <input value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="Electronics / Apparel" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">GSTIN (Optional)</label>
          <input value={gstin} onChange={(e) => setGstin(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="27AABCU9603R1ZM" />
        </div>
        <button disabled={loading} type="submit" className="sg-btn inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2.5 text-xs font-semibold text-white">
          <Plus className="h-4 w-4" /> Add Business
        </button>
      </form>

      <StaggerGrid className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {businesses.map((b) => (
          <StaggerCard key={b.id} className="sg-card rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <Briefcase className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">{b.name}</h3>
                <p className="text-xs text-slate-500">
                  {b.category || 'General Trade'} • {b.stores?.length || 0} store(s)
                </p>
              </div>
            </div>
            {b.gstin && <div className="mt-3 text-xs text-slate-600">GSTIN: {b.gstin}</div>}
          </StaggerCard>
        ))}
      </StaggerGrid>
    </div>
  );
}
