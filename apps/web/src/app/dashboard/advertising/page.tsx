'use client';

import React, { useEffect, useState } from 'react';
import { Check, Megaphone, Sparkles, X } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch, formatInr } from '@/lib/api';

export default function AdvertisingPage() {
  const { selectedBusinessId, selectedStoreId } = useDashboard();
  const [products, setProducts] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [variations, setVariations] = useState<any[]>([]);
  const [notice, setNotice] = useState('');
  const [err, setErr] = useState('');
  const [form, setForm] = useState({
    productId: '',
    platform: 'META_ADS',
    objective: 'SALES',
    targetAudience: 'Local shoppers aged 20-45',
    language: 'en',
    offerText: 'Festive 15% Off',
    campaignName: 'Store Promo Campaign',
    dailyBudget: '500',
    totalBudget: '5000',
  });

  async function load() {
    setErr('');
    const [pr, camp] = await Promise.all([
      apiFetch('/products?limit=100'),
      apiFetch('/ads/campaigns'),
    ]);
    setProducts(pr.data || []);
    setCampaigns(camp || []);
  }

  useEffect(() => {
    load().catch((e: any) => setErr(e?.message || 'Could not load advertising data'));
  }, []);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      const res = await apiFetch('/ads/creatives/generate', {
        method: 'POST',
        body: JSON.stringify({
          productId: form.productId || undefined,
          storeId: selectedStoreId || undefined,
          platform: form.platform,
          objective: form.objective,
          targetAudience: form.targetAudience,
          language: form.language,
          offerText: form.offerText,
        }),
      });
      setVariations(res.variations || []);
      setNotice(res.notice || '');
    } catch (e: any) {
      setErr(e?.message || 'Could not generate ad variations');
    }
  }

  async function saveDraftCampaign() {
    setErr('');
    try {
      const res = await apiFetch('/ads/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          businessId: selectedBusinessId || undefined,
          storeId: selectedStoreId || undefined,
          productId: form.productId || undefined,
          name: form.campaignName,
          platform: form.platform,
          objective: form.objective,
          targetAudience: form.targetAudience,
          language: form.language,
          dailyBudget: Number(form.dailyBudget),
          totalBudget: Number(form.totalBudget),
          creatives: variations,
        }),
      });
      setNotice(`Saved draft campaign "${res.name}". Owner approval required before external publishing.`);
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Could not save draft campaign');
    }
  }

  async function approveCampaign(id: string, approve: boolean) {
    setErr('');
    try {
      const res = await apiFetch(`/ads/campaigns/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ approve }),
      });
      setNotice(res.notice);
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Could not update campaign approval');
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Advertising Manager"
        subtitle="Generate Hindi & English ad variations for Meta, Instagram, Facebook & Google. Publishing stays disabled until authorized ad accounts & owner approval are connected."
      />

      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-800">{err}</div>}
      {notice && <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs text-amber-900">{notice}</div>}

      <form onSubmit={handleGenerate} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-600">Product</label>
          <select value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
            <option value="">General Store Promotion</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({formatInr(p.sellingPrice)})</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Platform</label>
          <select value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
            <option value="META_ADS">Meta Ads</option>
            <option value="INSTAGRAM_ADS">Instagram Ads</option>
            <option value="FACEBOOK_ADS">Facebook Ads</option>
            <option value="GOOGLE_ADS">Google Ads</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Language</label>
          <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
            <option value="en">English</option>
            <option value="hi">Hindi (हिंदी)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Offer / Hook</label>
          <input value={form.offerText} onChange={(e) => setForm({ ...form, offerText: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-600">Target Audience</label>
          <input value={form.targetAudience} onChange={(e) => setForm({ ...form, targetAudience: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">Daily Budget (₹)</label>
          <input type="number" value={form.dailyBudget} onChange={(e) => setForm({ ...form, dailyBudget: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2.5 text-xs font-semibold text-white">
          <Sparkles className="h-4 w-4" /> Generate Ad Creatives
        </button>
      </form>

      {variations.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Generated Creative Previews</h2>
            <button type="button" onClick={saveDraftCampaign} className="sg-btn rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white">
              Save as Draft Campaign
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {variations.map((v) => (
              <div key={v.variationIndex} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2 shadow-xs">
                <div className="text-[11px] font-bold text-emerald-600 uppercase">Variation #{v.variationIndex}</div>
                <h3 className="text-sm font-bold text-slate-900">{v.headline}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{v.caption}</p>
                <div className="pt-2 flex items-center justify-between">
                  <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">{v.cta}</span>
                  <span className="text-[10px] text-slate-400">Draft Preview</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-blue-600" /> Saved Campaigns (Owner Approval Workflow)
        </h3>
        {campaigns.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">No draft campaigns saved yet.</p>
        ) : (
          <div className="space-y-3">
            {campaigns.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-slate-900">{c.name} • {c.platform}</div>
                  <div className="text-slate-500 mt-0.5">
                    Daily Budget: {formatInr(c.dailyBudget)} • Status: <strong>{c.status}</strong> • Creatives: {c.creatives?.length || 0}
                  </div>
                </div>
                {c.status === 'DRAFT' && (
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => approveCampaign(c.id, true)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white">
                      <Check className="h-3.5 w-3.5" /> Approve
                    </button>
                    <button type="button" onClick={() => approveCampaign(c.id, false)} className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white">
                      <X className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
