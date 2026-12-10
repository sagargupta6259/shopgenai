'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Megaphone,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Store as StoreIcon,
  Trash2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch, formatInr } from '@/lib/api';

type ActiveTab = 'studio' | 'campaigns' | 'accounts' | 'analytics';

export default function AdvertisingPage() {
  const { selectedBusinessId, selectedStoreId } = useDashboard();
  const [stores, setStores] = useState<any[]>([]);
  const [tab, setTab] = useState<ActiveTab>('studio');
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [notice, setNotice] = useState('');
  const [err, setErr] = useState('');

  const [products, setProducts] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [readiness, setReadiness] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [recommendations, setRecommendations] = useState<any>(null);

  const [variations, setVariations] = useState<any[]>([]);
  const [googleSearchAd, setGoogleSearchAd] = useState<any>(null);
  const [selectedVariationIdx, setSelectedVariationIdx] = useState(0);
  const [posterResult, setPosterResult] = useState<any>(null);

  const [previewModal, setPreviewModal] = useState<any>(null);
  const [exportModal, setExportModal] = useState<any>(null);

  const [analyticsFilter, setAnalyticsFilter] = useState({
    storeId: '',
    platform: '',
    from: '',
    to: '',
  });

  const [form, setForm] = useState({
    useManualProduct: false,
    productId: '',
    manualProductName: '',
    manualSellingPrice: '999',
    productDescription: '',
    platform: 'META_ADS',
    objective: 'SALES',
    formatType: 'INSTAGRAM_POST',
    dimensions: '1080x1080',
    targetAudience: 'Local shoppers aged 20-45',
    targetLocation: '',
    language: 'en',
    offerText: '',
    festivalTheme: '',
    brandColor: '#4F46E5',
    productImageUrl: '',
    logoUrl: '',
    campaignName: 'Store Promo Campaign',
    adAccountId: '',
    dailyBudget: '500',
    totalBudget: '3500',
    spendingLimitCap: '5000',
    startDate: '',
    endDate: '',
    landingUrl: '',
  });

  const [manualAccountForm, setManualAccountForm] = useState({
    platform: 'META_ADS',
    accountName: '',
    externalAccountId: '',
  });

  async function loadAll() {
    setErr('');
    try {
      const [pr, camp, acc, rdy, usg, ana, rec, stRes] = await Promise.all([
        apiFetch('/products?limit=100').catch(() => ({ data: [] })),
        apiFetch('/ads/campaigns').catch(() => []),
        apiFetch('/ads/accounts').catch(() => []),
        apiFetch('/ads/readiness').catch(() => null),
        apiFetch('/ads/usage').catch(() => null),
        apiFetch('/ads/analytics').catch(() => null),
        apiFetch('/ads/recommendations').catch(() => null),
        apiFetch('/stores').catch(() => []),
      ]);
      setProducts(pr?.data || []);
      setCampaigns(Array.isArray(camp) ? camp : []);
      setAccounts(Array.isArray(acc) ? acc : []);
      setReadiness(rdy);
      setUsage(usg);
      setAnalytics(ana);
      setRecommendations(rec);
      setStores(Array.isArray(stRes) ? stRes : stRes?.data || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll().catch((e: any) => setErr(e?.message || 'Could not load advertising data'));
  }, []);

  async function refreshAnalytics() {
    const qs = new URLSearchParams();
    if (analyticsFilter.storeId) qs.set('storeId', analyticsFilter.storeId);
    if (analyticsFilter.platform) qs.set('platform', analyticsFilter.platform);
    if (analyticsFilter.from) qs.set('from', analyticsFilter.from);
    if (analyticsFilter.to) qs.set('to', analyticsFilter.to);
    const data = await apiFetch(`/ads/analytics?${qs.toString()}`);
    setAnalytics(data);
  }

  function handleFileToDataUrl(
    file: File | undefined,
    field: 'productImageUrl' | 'logoUrl',
  ) {
    if (!file) return;
    if (file.size > 1500000) {
      setErr('Image file must be under 1.5 MB for poster preview.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const val = typeof reader.result === 'string' ? reader.result : '';
      setForm((prev) => ({ ...prev, [field]: val }));
    };
    reader.readAsDataURL(file);
  }

  async function handleGenerateCopy(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setNotice('');
    setBusyAction('generate-copy');
    try {
      const selectedProd = products.find((p) => p.id === form.productId);
      const res = await apiFetch('/ads/creatives/generate', {
        method: 'POST',
        body: JSON.stringify({
          businessId: selectedBusinessId || undefined,
          storeId: selectedStoreId || undefined,
          productId: !form.useManualProduct && form.productId ? form.productId : undefined,
          productName: form.useManualProduct
            ? form.manualProductName
            : selectedProd?.name || 'Featured Product',
          sellingPrice: form.useManualProduct
            ? Number(form.manualSellingPrice || 0)
            : Number(selectedProd?.sellingPrice || 999),
          productDescription: form.productDescription || undefined,
          discountText: form.offerText || undefined,
          storeCity: form.targetLocation || undefined,
          platform: form.platform,
          objective: form.objective,
          targetAudience: form.targetAudience,
          language: form.language,
          offerText: form.offerText || undefined,
          brandColor: form.brandColor,
          festivalTheme: form.festivalTheme || undefined,
          formatType: form.formatType,
          dimensions: form.dimensions,
        }),
      });
      setVariations(res.variations || []);
      setGoogleSearchAd(res.googleSearchAd || null);
      setSelectedVariationIdx(0);
      setNotice(res.notice || 'Ad copy variations generated.');
      await loadAll();
    } catch (e: any) {
      setErr(e?.message || 'Failed to generate ad copy');
    } finally {
      setBusyAction('');
    }
  }

  async function handleRenderPoster(preferAiImage = false) {
    setErr('');
    setNotice('');
    setBusyAction('render-poster');
    try {
      const activeVar = variations[selectedVariationIdx];
      const selectedProd = products.find((p) => p.id === form.productId);
      const productName = form.useManualProduct
        ? form.manualProductName || 'Featured Product'
        : selectedProd?.name || 'Featured Product';
      const sellingPrice = form.useManualProduct
        ? Number(form.manualSellingPrice || 0)
        : Number(selectedProd?.sellingPrice || 999);

      const res = await apiFetch('/ads/creatives/poster', {
        method: 'POST',
        body: JSON.stringify({
          businessId: selectedBusinessId || undefined,
          productName,
          headline: activeVar?.headline || `${productName} Special Offer`,
          subheadline: activeVar?.description || form.productDescription || '',
          sellingPrice,
          offerText: form.offerText || undefined,
          cta: activeVar?.cta || 'Shop Now',
          storeCity: form.targetLocation || undefined,
          brandColor: form.brandColor,
          dimensions: form.dimensions,
          formatType: form.formatType,
          festivalTheme: form.festivalTheme || undefined,
          productImageUrl: form.productImageUrl || undefined,
          logoUrl: form.logoUrl || undefined,
          preferAiImage,
          imagePrompt: activeVar?.imagePrompt || undefined,
        }),
      });
      setPosterResult(res);
      setNotice(res.notice || 'Poster rendered.');
      await loadAll();
    } catch (e: any) {
      setErr(e?.message || 'Poster rendering failed');
    } finally {
      setBusyAction('');
    }
  }

  function downloadPosterSvg() {
    if (!posterResult?.svgMarkup) return;
    const blob = new Blob([posterResult.svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shopgen-ad-${posterResult.dimensions || '1080x1080'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function downloadPosterPng() {
    if (!posterResult?.svgDataUri) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = posterResult.width || 1080;
      canvas.height = posterResult.height || 1080;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `shopgen-ad-${posterResult.dimensions || '1080x1080'}.png`;
      a.click();
    };
    img.src = posterResult.svgDataUri;
  }

  async function handleSaveCampaign(submitForApproval: boolean) {
    setErr('');
    setNotice('');
    setBusyAction('save-campaign');
    try {
      const res = await apiFetch('/ads/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          businessId: selectedBusinessId || undefined,
          storeId: selectedStoreId || undefined,
          adAccountId: form.adAccountId || undefined,
          productId: !form.useManualProduct && form.productId ? form.productId : undefined,
          name: form.campaignName,
          platform: form.platform,
          objective: form.objective,
          targetAudience: form.targetAudience,
          targetLocation: form.targetLocation || undefined,
          language: form.language,
          dailyBudget: Number(form.dailyBudget || 500),
          totalBudget: Number(form.totalBudget || 3500),
          spendingLimitCap: form.spendingLimitCap
            ? Number(form.spendingLimitCap)
            : undefined,
          startDate: form.startDate || undefined,
          endDate: form.endDate || undefined,
          landingUrl: form.landingUrl || undefined,
          keywords: googleSearchAd?.keywords || undefined,
          submitForApproval,
          creatives: variations.map((v, idx) => ({
            ...v,
            uploadedPhotoUrl: form.productImageUrl || undefined,
            logoUrl: form.logoUrl || undefined,
            brandColor: form.brandColor,
            dimensions: form.dimensions,
            formatType: form.formatType,
            imageSource: posterResult?.imageSource || 'TEMPLATE_RENDERER',
            imageUrl:
              idx === selectedVariationIdx
                ? posterResult?.aiImageUrl || posterResult?.svgDataUri
                : undefined,
          })),
        }),
      });
      setNotice(
        `Campaign "${res.name}" saved (${res.status}). Business Owner approval is required before publishing or spend.`,
      );
      setTab('campaigns');
      await loadAll();
    } catch (e: any) {
      setErr(e?.message || 'Could not save campaign');
    } finally {
      setBusyAction('');
    }
  }

  async function openOwnerPreview(campaignId: string) {
    setErr('');
    try {
      const data = await apiFetch(`/ads/campaigns/${campaignId}/preview`);
      setPreviewModal(data);
    } catch (e: any) {
      setErr(e?.message || 'Failed to load campaign preview');
    }
  }

  async function handleApproveCampaign(id: string, approve: boolean) {
    setErr('');
    setBusyAction(`approve-${id}`);
    try {
      const res = await apiFetch(`/ads/campaigns/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ approve }),
      });
      setPreviewModal(null);
      setNotice(res.notice);
      await loadAll();
    } catch (e: any) {
      setErr(e?.message || 'Approval failed');
    } finally {
      setBusyAction('');
    }
  }

  async function handlePublishCampaign(id: string) {
    setErr('');
    setBusyAction(`publish-${id}`);
    try {
      const res = await apiFetch(`/ads/campaigns/${id}/publish`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setNotice(res.notice || 'Publish status updated.');
      await loadAll();
    } catch (e: any) {
      setErr(e?.message || 'Publish attempt failed');
    } finally {
      setBusyAction('');
    }
  }

  async function handleTogglePause(id: string, isPaused: boolean) {
    setErr('');
    try {
      await apiFetch(`/ads/campaigns/${id}/${isPaused ? 'resume' : 'pause'}`, {
        method: 'POST',
      });
      setNotice(isPaused ? 'Campaign resumed.' : 'Campaign paused.');
      await loadAll();
    } catch (e: any) {
      setErr(e?.message || 'Status update failed');
    }
  }

  async function openManualExport(id: string) {
    setErr('');
    try {
      const pack = await apiFetch(`/ads/campaigns/${id}/export`);
      setExportModal(pack);
    } catch (e: any) {
      setErr(e?.message || 'Failed to generate export pack');
    }
  }

  async function handleInitiateOAuth(platform: string) {
    setErr('');
    setNotice('');
    try {
      const res = await apiFetch('/ads/oauth/initiate', {
        method: 'POST',
        body: JSON.stringify({
          platform,
          businessId: selectedBusinessId || undefined,
        }),
      });
      if (res.configured && res.authorizationUrl) {
        window.open(res.authorizationUrl, '_blank', 'noopener,noreferrer');
        setNotice('OAuth window opened. Complete authorization in Meta/Google.');
      } else {
        setNotice(res.message || 'OAuth credentials not yet configured on server.');
      }
    } catch (e: any) {
      setErr(e?.message || 'OAuth initiation failed');
    }
  }

  async function handleConnectManualAccount(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      await apiFetch('/ads/accounts/connect', {
        method: 'POST',
        body: JSON.stringify({
          businessId: selectedBusinessId || undefined,
          ...manualAccountForm,
        }),
      });
      setManualAccountForm({ platform: 'META_ADS', accountName: '', externalAccountId: '' });
      setNotice('Ad account reference saved locally with PENDING_API_APPROVAL status.');
      await loadAll();
    } catch (e: any) {
      setErr(e?.message || 'Could not save account');
    }
  }

  async function handleSyncAccount(id: string) {
    setErr('');
    try {
      const res = await apiFetch(`/ads/accounts/${id}/sync`, { method: 'POST' });
      setNotice(
        res.synced
          ? `Synced ${res.pagesCount ?? res.customersCount ?? 0} assets.`
          : res.reason || 'Sync skipped (OAuth token not configured).',
      );
      await loadAll();
    } catch (e: any) {
      setErr(e?.message || 'Account sync failed');
    }
  }

  async function handleDisconnectAccount(id: string) {
    setErr('');
    try {
      await apiFetch(`/ads/accounts/${id}`, { method: 'DELETE' });
      setNotice('Ad account disconnected and stored tokens cleared.');
      await loadAll();
    } catch (e: any) {
      setErr(e?.message || 'Disconnect failed');
    }
  }

  async function handleRunAutomationScan() {
    setErr('');
    try {
      const res = await apiFetch('/ads/automation/scan', { method: 'POST' });
      setNotice(
        `Scanned ${res.scannedCampaigns} campaigns and ${res.scannedAccounts} accounts. Created ${res.alertsCreated} alert(s).`,
      );
      await loadAll();
    } catch (e: any) {
      setErr(e?.message || 'Automation scan failed');
    }
  }

  function applyRecommendationToStudio(rec: any) {
    const d = rec.supportingData || {};
    if (d.productId) {
      setForm((prev) => ({
        ...prev,
        useManualProduct: false,
        productId: d.productId,
        campaignName: `Promo: ${d.productName || 'Catalog Pick'}`,
      }));
    } else if (rec.type === 'SEASONAL_CAMPAIGN') {
      setForm((prev) => ({
        ...prev,
        festivalTheme: 'Festive Special',
        campaignName: d.season || 'Seasonal Campaign',
      }));
    }
    setTab('studio');
    setNotice('Loaded recommendation context into AI Ad Studio. Review before creating draft.');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Advertising & Marketing Studio"
        subtitle="Generate EN/Hindi/Hinglish ad copy, custom posters (1080×1080, 1080×1920, 1200×628), manage Meta & Google Ads safely with Owner Approval, and export Ads Manager packs."
      />

      {/* Permanent Business Billing Separation Banner + Quota Meter */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl border border-[#DCBE7A]/40 bg-[var(--bg-surface)] p-4 flex items-start gap-3 shadow-xs">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DCBE7A]/35 bg-[#DCBE7A]/15">
            <ShieldCheck className="w-5 h-5 text-[var(--accent-primary)]" />
          </div>
          <div className="text-xs space-y-1">
            <div className="text-sm font-bold text-[var(--text-primary)]">
              Owner Budget Protection &amp; Separate Ad Spend
            </div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              ShopGen AI never auto-spends money or publishes live ads without explicit Business Owner authorization. External ad spend is billed strictly to your own connected Meta / Google ad account — separate from your ₹299/month ShopGen AI subscription.
            </p>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs text-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-800">₹299 Plan AI Ad Quotas</span>
            <span className="text-[11px] text-slate-500">Monthly</span>
          </div>
          {usage ? (
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="text-slate-500">Copy Calls</div>
                <div className="font-bold text-slate-900">
                  {usage.used.adCopyGenerations} / {usage.limits.adCopyLimit}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="text-slate-500">Posters</div>
                <div className="font-bold text-slate-900">
                  {usage.used.adImageGenerations} / {usage.limits.adImageLimit}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-slate-400">Loading usage meter…</div>
          )}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { key: 'studio', label: '1. AI Copy & Poster Studio', icon: Sparkles },
          { key: 'campaigns', label: `2. Campaigns & Approvals (${campaigns.length})`, icon: Megaphone },
          { key: 'accounts', label: `3. Meta & Google Accounts (${accounts.length})`, icon: Link2 },
          { key: 'analytics', label: '4. Analytics & AI Advisor', icon: BarChart3 },
        ].map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key as ActiveTab)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              tab === key
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {err && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 flex items-center justify-between">
          <span>{err}</span>
          <button type="button" onClick={() => setErr('')} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="text-xs underline shrink-0">
            Close
          </button>
        </div>
      )}

      {loading && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading AI Advertising Studio…
        </div>
      )}

      {/* TAB 1: STUDIO */}
      {!loading && tab === 'studio' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleGenerateCopy}
            className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600" /> Product & Creative Setup
              </h2>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.useManualProduct}
                  onChange={(e) => setForm({ ...form, useManualProduct: e.target.checked })}
                />
                Manual entry
              </label>
            </div>

            {!form.useManualProduct ? (
              <select
                value={form.productId}
                onChange={(e) => setForm({ ...form, productId: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Select Catalog Product (optional)</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {formatInr(p.sellingPrice)}
                  </option>
                ))}
              </select>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={form.manualProductName}
                  onChange={(e) => setForm({ ...form, manualProductName: e.target.value })}
                  placeholder="Product name*"
                  required
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  value={form.manualSellingPrice}
                  onChange={(e) => setForm({ ...form, manualSellingPrice: e.target.value })}
                  placeholder="Selling price ₹*"
                  required
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            )}

            <textarea
              rows={2}
              value={form.productDescription}
              onChange={(e) => setForm({ ...form, productDescription: e.target.value })}
              placeholder="Verified product details (materials, sizes, real benefits — AI never invents claims)"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />

            <div className="grid grid-cols-2 gap-2">
              <select
                value={form.platform}
                onChange={(e) => setForm({ ...form, platform: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              >
                <option value="META_ADS">Meta Ads (FB + IG)</option>
                <option value="FACEBOOK_ADS">Facebook Ads</option>
                <option value="INSTAGRAM_ADS">Instagram Ads</option>
                <option value="GOOGLE_ADS">Google Search Ads</option>
              </select>
              <select
                value={form.language}
                onChange={(e) => setForm({ ...form, language: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              >
                <option value="en">English</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="hinglish">Hinglish (Roman Hindi)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={form.formatType}
                onChange={(e) => setForm({ ...form, formatType: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              >
                <option value="INSTAGRAM_POST">Instagram Post</option>
                <option value="INSTAGRAM_STORY">Instagram Story</option>
                <option value="FACEBOOK_AD">Facebook Ad</option>
                <option value="PROMOTIONAL_BANNER">Promotional Banner</option>
                <option value="FESTIVAL_POSTER">Festival Poster</option>
                <option value="DISCOUNT_POSTER">Discount Poster</option>
                <option value="GOOGLE_SEARCH_AD">Google Search Ad</option>
              </select>
              <select
                value={form.dimensions}
                onChange={(e) => setForm({ ...form, dimensions: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              >
                <option value="1080x1080">1080 × 1080 (Square)</option>
                <option value="1080x1920">1080 × 1920 (Story 9:16)</option>
                <option value="1200x628">1200 × 628 (Banner)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                value={form.offerText}
                onChange={(e) => setForm({ ...form, offerText: e.target.value })}
                placeholder="Offer / discount (only if real)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                value={form.festivalTheme}
                onChange={(e) => setForm({ ...form, festivalTheme: e.target.value })}
                placeholder="Festival theme (e.g. Diwali)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                value={form.targetAudience}
                onChange={(e) => setForm({ ...form, targetAudience: e.target.value })}
                placeholder="Target audience"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                value={form.targetLocation}
                onChange={(e) => setForm({ ...form, targetLocation: e.target.value })}
                placeholder="City / Store location"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2 text-xs">
              <div className="font-semibold text-slate-700 flex items-center justify-between">
                <span>Brand Color & Uploaded Media</span>
                <input
                  type="color"
                  value={form.brandColor}
                  onChange={(e) => setForm({ ...form, brandColor: e.target.value })}
                  className="h-6 w-10 rounded cursor-pointer border-0"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[11px] text-slate-600">
                  Product Photo (preserved cleanly)
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleFileToDataUrl(e.target.files?.[0], 'productImageUrl')}
                    className="mt-1 block w-full text-[10px]"
                  />
                </label>
                <label className="block text-[11px] text-slate-600">
                  Business Logo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleFileToDataUrl(e.target.files?.[0], 'logoUrl')}
                    className="mt-1 block w-full text-[10px]"
                  />
                </label>
              </div>
            </div>

            <button
              type="submit"
              disabled={busyAction === 'generate-copy'}
              className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {busyAction === 'generate-copy' ? 'Generating AI Copy…' : 'Generate AI Copy & Hashtags'}
            </button>
          </form>

          {/* Right Column: Copy Variations + Poster Preview + Draft Builder */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  Generated Copy Variations ({variations.length})
                </h2>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleRenderPoster(false)}
                    disabled={busyAction === 'render-poster'}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    {busyAction === 'render-poster'
                      ? 'Rendering…'
                      : `Render ${form.dimensions} Poster`}
                  </button>
                  {readiness?.aiImage?.configured && (
                    <button
                      type="button"
                      onClick={() => handleRenderPoster(true)}
                      disabled={busyAction === 'render-poster'}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Try AI Image Provider
                    </button>
                  )}
                </div>
              </div>

              {variations.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Generate variations on the left to inspect editable EN / Hindi / Hinglish headlines, captions, CTAs, and poster previews.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {variations.map((v, idx) => (
                    <div
                      key={idx}
                      onClick={() => setSelectedVariationIdx(idx)}
                      className={`rounded-xl border p-3 cursor-pointer transition ${
                        selectedVariationIdx === idx
                          ? 'border-indigo-500 bg-indigo-50/40'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-[11px] font-bold text-indigo-700">
                          Variation #{v.variationIndex}
                        </span>
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            navigator.clipboard?.writeText(
                              `${v.headline}\n\n${v.caption}\n\nCTA: ${v.cta}\n${(v.hashtags || []).join(' ')}`,
                            );
                            setNotice('Variation copied to clipboard.');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-indigo-700"
                        >
                          <Copy className="w-3 h-3" /> Copy
                        </button>
                      </div>
                      <input
                        value={v.headline}
                        onChange={(e) => {
                          const next = [...variations];
                          next[idx] = { ...v, headline: e.target.value };
                          setVariations(next);
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900 mb-1.5"
                      />
                      <textarea
                        rows={2}
                        value={v.caption}
                        onChange={(e) => {
                          const next = [...variations];
                          next[idx] = { ...v, caption: e.target.value };
                          setVariations(next);
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                      />
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span className="rounded bg-white border border-slate-200 px-2 py-0.5 font-semibold text-slate-700">
                          CTA: {v.cta}
                        </span>
                        {(v.hashtags || []).map((tag: string) => (
                          <span key={tag} className="text-indigo-600">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {googleSearchAd && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-xs space-y-1">
                  <div className="font-bold text-amber-900">Google Search Ad Headlines & Keywords</div>
                  <div className="text-slate-700">
                    <span className="font-semibold">Headlines:</span>{' '}
                    {(googleSearchAd.headlines || []).join(' | ')}
                  </div>
                  <div className="text-slate-700">
                    <span className="font-semibold">Keywords:</span>{' '}
                    {(googleSearchAd.keywords || []).join(', ')}
                  </div>
                </div>
              )}
            </div>

            {posterResult && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Poster Preview ({posterResult.dimensions})
                    </h3>
                    <span className="inline-block mt-0.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                      Source: {posterResult.imageSource}
                      {posterResult.productPhotoPreserved ? ' • Uploaded Photo Preserved' : ''}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={downloadPosterSvg}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="w-3.5 h-3.5" /> SVG
                    </button>
                    <button
                      type="button"
                      onClick={downloadPosterPng}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <Download className="w-3.5 h-3.5" /> PNG
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">{posterResult.notice}</p>
                <div className="flex justify-center bg-slate-100 rounded-xl p-4 overflow-hidden">
                  <img
                    src={posterResult.aiImageUrl || posterResult.svgDataUri}
                    alt="Ad Poster Preview"
                    className="max-h-80 rounded-lg shadow-md object-contain"
                  />
                </div>
              </div>
            )}

            {/* Campaign Budget & Save Draft Form */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                Save Campaign Draft (Budget Cap & Approval Flow)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <input
                  value={form.campaignName}
                  onChange={(e) => setForm({ ...form, campaignName: e.target.value })}
                  placeholder="Campaign name"
                  className="rounded-xl border border-slate-200 px-3 py-2"
                />
                <select
                  value={form.adAccountId}
                  onChange={(e) => setForm({ ...form, adAccountId: e.target.value })}
                  className="rounded-xl border border-slate-200 px-3 py-2"
                >
                  <option value="">Select Connected Ad Account (optional)</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.accountName} ({a.platform})
                    </option>
                  ))}
                </select>
                <div>
                  <label className="text-[11px] text-slate-500">Daily Budget (₹)</label>
                  <input
                    type="number"
                    value={form.dailyBudget}
                    onChange={(e) => setForm({ ...form, dailyBudget: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500">Total Budget (₹)</label>
                  <input
                    type="number"
                    value={form.totalBudget}
                    onChange={(e) => setForm({ ...form, totalBudget: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500">Spending Limit Cap (₹)</label>
                  <input
                    type="number"
                    value={form.spendingLimitCap}
                    onChange={(e) => setForm({ ...form, spendingLimitCap: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500">Landing / WhatsApp Link</label>
                  <input
                    value={form.landingUrl}
                    onChange={(e) => setForm({ ...form, landingUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500">Start Date</label>
                  <input
                    type="date"
                    value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500">End Date</label>
                  <input
                    type="date"
                    value={form.endDate}
                    onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyAction === 'save-campaign'}
                  onClick={() => handleSaveCampaign(false)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Save as Draft
                </button>
                <button
                  type="button"
                  disabled={busyAction === 'save-campaign'}
                  onClick={() => handleSaveCampaign(true)}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Submit for Owner Approval
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CAMPAIGNS & APPROVALS */}
      {!loading && tab === 'campaigns' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Campaigns & Owner Budget Authorization
            </h2>
            <button
              type="button"
              onClick={() => loadAll()}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
          {campaigns.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No campaigns yet. Use the AI Copy & Poster Studio tab to draft your first campaign.
            </p>
          ) : (
            <div className="space-y-3">
              {campaigns.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">{c.name}</span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        {c.platform}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          c.status === 'APPROVED' || c.status === 'ACTIVE'
                            ? 'bg-emerald-100 text-emerald-800'
                            : c.status === 'REJECTED' || c.status === 'FAILED'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600">
                      Daily {formatInr(c.dailyBudget)} • Total {formatInr(c.totalBudget)}
                      {c.spendingLimitCap ? ` • Cap ${formatInr(c.spendingLimitCap)}` : ''}
                      {c.store?.name ? ` • Store: ${c.store.name}` : ''}
                    </div>
                    {c.lastSyncError && (
                      <div className="text-[11px] text-amber-700">
                        External Status: {c.externalStatus} — {c.lastSyncError}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openOwnerPreview(c.id)}
                      className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      Owner Preview & Approve
                    </button>
                    {(c.status === 'APPROVED' || c.status === 'SCHEDULED') && (
                      <button
                        type="button"
                        onClick={() => handlePublishCampaign(c.id)}
                        disabled={busyAction === `publish-${c.id}`}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        Publish / Sync
                      </button>
                    )}
                    {(c.status === 'ACTIVE' || c.status === 'PAUSED') && (
                      <button
                        type="button"
                        onClick={() => handleTogglePause(c.id, c.status === 'PAUSED')}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        {c.status === 'PAUSED' ? (
                          <>
                            <Play className="w-3 h-3" /> Resume
                          </>
                        ) : (
                          <>
                            <Pause className="w-3 h-3" /> Pause
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openManualExport(c.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <ExternalLink className="w-3 h-3" /> Export Pack
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ACCOUNTS */}
      {!loading && tab === 'accounts' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <h2 className="text-sm font-bold text-slate-900">
              Official Ad Platform Connections
            </h2>
            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">Meta (Facebook & Instagram Ads)</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      readiness?.meta?.configured
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {readiness?.meta?.configured ? 'OAuth Configured' : 'Needs Env Setup'}
                  </span>
                </div>
                <p className="text-slate-500">
                  Graph API {readiness?.meta?.graphVersion || 'v21.0'} • Redirect URI:{' '}
                  <code className="text-[10px] bg-slate-100 px-1 rounded">
                    {readiness?.meta?.redirectUri}
                  </code>
                </p>
                <button
                  type="button"
                  onClick={() => handleInitiateOAuth('META_ADS')}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Connect Meta Business OAuth
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">Google Ads API</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      readiness?.googleAds?.livePublishingReady
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {readiness?.googleAds?.livePublishingReady
                      ? 'Developer Token Ready'
                      : 'Needs OAuth / Dev Token'}
                  </span>
                </div>
                <p className="text-slate-500">
                  API {readiness?.googleAds?.apiVersion || 'v18'} • Redirect URI:{' '}
                  <code className="text-[10px] bg-slate-100 px-1 rounded">
                    {readiness?.googleAds?.redirectUri}
                  </code>
                </p>
                <button
                  type="button"
                  onClick={() => handleInitiateOAuth('GOOGLE_ADS')}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Connect Google Ads OAuth
                </button>
              </div>
            </div>

            <form
              onSubmit={handleConnectManualAccount}
              className="border-t border-slate-100 pt-4 space-y-2.5 text-xs"
            >
              <div className="font-bold text-slate-800">
                Or Record Local Ad Account Reference (Manual Fallback)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={manualAccountForm.platform}
                  onChange={(e) =>
                    setManualAccountForm({ ...manualAccountForm, platform: e.target.value })
                  }
                  className="rounded-lg border border-slate-200 px-2.5 py-2"
                >
                  <option value="META_ADS">META_ADS</option>
                  <option value="FACEBOOK_ADS">FACEBOOK_ADS</option>
                  <option value="INSTAGRAM_ADS">INSTAGRAM_ADS</option>
                  <option value="GOOGLE_ADS">GOOGLE_ADS</option>
                </select>
                <input
                  required
                  value={manualAccountForm.accountName}
                  onChange={(e) =>
                    setManualAccountForm({ ...manualAccountForm, accountName: e.target.value })
                  }
                  placeholder="Account Name"
                  className="rounded-lg border border-slate-200 px-2.5 py-2"
                />
                <input
                  value={manualAccountForm.externalAccountId}
                  onChange={(e) =>
                    setManualAccountForm({
                      ...manualAccountForm,
                      externalAccountId: e.target.value,
                    })
                  }
                  placeholder="act_... / Customer ID"
                  className="rounded-lg border border-slate-200 px-2.5 py-2"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-50"
              >
                Save Account Reference
              </button>
            </form>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
            <h2 className="text-sm font-bold text-slate-900">
              Connected Accounts ({accounts.length})
            </h2>
            {accounts.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No ad accounts linked for this business yet.
              </p>
            ) : (
              <div className="space-y-3 text-xs">
                {accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="rounded-xl border border-slate-200 p-3 flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="font-bold text-slate-900">
                        {acc.accountName}{' '}
                        <span className="font-normal text-slate-500">({acc.platform})</span>
                      </div>
                      <div className="text-slate-500">
                        Mode: {acc.providerOAuthMode} • Status: {acc.status} • Permissions:{' '}
                        {acc.permissionStatus}
                      </div>
                      {acc.lastError && (
                        <div className="text-amber-700">{acc.lastError}</div>
                      )}
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSyncAccount(acc.id)}
                        className="rounded border border-slate-200 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Sync
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDisconnectAccount(acc.id)}
                        className="rounded border border-rose-200 px-2 py-1 font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ANALYTICS & RECOMMENDATIONS */}
      {!loading && tab === 'analytics' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={analyticsFilter.storeId}
                onChange={(e) => setAnalyticsFilter({ ...analyticsFilter, storeId: e.target.value })}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5"
              >
                <option value="">All Stores</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.city})
                  </option>
                ))}
              </select>
              <select
                value={analyticsFilter.platform}
                onChange={(e) =>
                  setAnalyticsFilter({ ...analyticsFilter, platform: e.target.value })
                }
                className="rounded-lg border border-slate-200 px-2.5 py-1.5"
              >
                <option value="">All Platforms</option>
                <option value="META_ADS">Meta Ads</option>
                <option value="FACEBOOK_ADS">Facebook Ads</option>
                <option value="INSTAGRAM_ADS">Instagram Ads</option>
                <option value="GOOGLE_ADS">Google Ads</option>
              </select>
              <button
                type="button"
                onClick={refreshAnalytics}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white"
              >
                Apply Filters
              </button>
            </div>
            <button
              type="button"
              onClick={handleRunAutomationScan}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Run Budget & Expiry Alert Scan
            </button>
          </div>

          {analytics?.summary && (
            <>
              {!analytics.summary.conversionTrackingAvailable && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{analytics.summary.trackingLimitationNote}</span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="text-slate-500">Total Ad Spend</div>
                  <div className="text-lg font-bold text-slate-900 mt-1">
                    {formatInr(analytics.summary.totalSpendInr)}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="text-slate-500">Impressions / Clicks</div>
                  <div className="text-lg font-bold text-slate-900 mt-1">
                    {analytics.summary.impressions.toLocaleString('en-IN')} /{' '}
                    {analytics.summary.clicks.toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="text-slate-500">CTR / Avg CPC</div>
                  <div className="text-lg font-bold text-indigo-700 mt-1">
                    {analytics.summary.ctrPct}% /{' '}
                    {analytics.summary.cpcInr !== null ? formatInr(analytics.summary.cpcInr) : '—'}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="text-slate-500">Attributed Revenue / ROAS</div>
                  <div className="text-lg font-bold text-emerald-700 mt-1">
                    {formatInr(analytics.summary.attributedRevenueInr)} /{' '}
                    {analytics.summary.roas !== null ? `${analytics.summary.roas}x` : 'N/A'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-slate-200 bg-white p-5">
                  <h3 className="text-sm font-bold text-slate-900 mb-3">
                    Platform Spend vs Attributed Revenue
                  </h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.platformBreakdown || []}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="platform" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="spendInr" name="Spend ₹" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="attributedRevenueInr" name="Revenue ₹" fill="#10b981" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <StoreIcon className="w-4 h-4 text-indigo-600" /> Store-wise Ad Comparison
                  </h3>
                  {(analytics.storeBreakdown || []).length === 0 ? (
                    <p className="text-xs text-slate-500 py-8 text-center">
                      No store campaigns created yet.
                    </p>
                  ) : (
                    <div className="space-y-2 text-xs">
                      {analytics.storeBreakdown.map((st: any) => (
                        <div
                          key={st.storeId}
                          className="flex items-center justify-between border-b border-slate-100 pb-2"
                        >
                          <div>
                            <div className="font-semibold text-slate-900">
                              {st.storeName} ({st.city})
                            </div>
                            <div className="text-slate-500">
                              {st.campaigns} campaigns • {st.clicks} clicks ({st.ctrPct}% CTR)
                            </div>
                          </div>
                          <div className="text-right font-bold text-slate-800">
                            {formatInr(st.spendInr)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* AI Marketing Advisor */}
          {recommendations && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-indigo-600" /> AI Marketing Advisor
                </h3>
                <span className="text-[11px] text-slate-500">
                  Data-grounded • Explicit owner approval required
                </span>
              </div>
              <p className="text-[11px] text-slate-500">{recommendations.disclaimer}</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {(recommendations.recommendations || []).map((rec: any) => (
                  <div
                    key={rec.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="font-bold text-slate-900">{rec.title}</div>
                      <p className="text-slate-600">{rec.rationale}</p>
                      <p className="text-indigo-700 font-medium">{rec.suggestedAction}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => applyRecommendationToStudio(rec)}
                      className="self-start rounded-lg bg-white border border-indigo-200 px-3 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-50"
                    >
                      Load Into Studio Draft
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Owner Approval Preview Modal */}
      {previewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="max-w-xl w-full rounded-2xl bg-white p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Owner Spend Authorization Preview
              </h3>
              <button
                type="button"
                onClick={() => setPreviewModal(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="rounded-xl bg-slate-50 p-4 text-xs space-y-1.5">
              <div>
                <span className="font-semibold">Campaign:</span> {previewModal.campaign.name} (
                {previewModal.campaign.platform})
              </div>
              <div>
                <span className="font-semibold">Ad Account:</span>{' '}
                {previewModal.campaign.adAccount?.accountName || 'Local / Manual Export'}
              </div>
              <div>
                <span className="font-semibold">Daily Budget:</span>{' '}
                {formatInr(previewModal.approvalSummary.dailyBudgetInr)} •{' '}
                <span className="font-semibold">Total Budget:</span>{' '}
                {formatInr(previewModal.approvalSummary.totalBudgetInr)}
              </div>
              {previewModal.approvalSummary.spendingLimitCapInr && (
                <div>
                  <span className="font-semibold">Spending Cap:</span>{' '}
                  {formatInr(previewModal.approvalSummary.spendingLimitCapInr)}
                </div>
              )}
              <p className="text-indigo-800 pt-1">
                {previewModal.approvalSummary.billingAccountNotice}
              </p>
            </div>
            {previewModal.campaign.creatives?.[0] && (
              <div className="rounded-xl border border-slate-200 p-3 text-xs space-y-1">
                <div className="font-bold text-slate-800">Primary Creative</div>
                <div className="font-semibold">{previewModal.campaign.creatives[0].headline}</div>
                <div className="text-slate-600">{previewModal.campaign.creatives[0].caption}</div>
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => handleApproveCampaign(previewModal.campaign.id, false)}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              >
                <X className="w-4 h-4" /> Reject
              </button>
              <button
                type="button"
                onClick={() => handleApproveCampaign(previewModal.campaign.id, true)}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Check className="w-4 h-4" /> Authorize Budget & Approve
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Export Pack Modal */}
      {exportModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="max-w-xl w-full rounded-2xl bg-white p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Ads Manager Manual Export Pack
              </h3>
              <button type="button" onClick={() => setExportModal(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-900">
              Status: <strong>{exportModal.publishingStatus}</strong> — {exportModal.disclaimer}
            </div>
            <pre className="rounded-xl bg-slate-900 text-slate-100 p-3 overflow-x-auto text-[11px] max-h-64">
              {JSON.stringify(exportModal, null, 2)}
            </pre>
            <div className="flex flex-wrap justify-between gap-2">
              <a
                href={exportModal.officialAdsManagerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open Official Ads Manager
              </a>
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([JSON.stringify(exportModal, null, 2)], {
                    type: 'application/json',
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `shopgen-campaign-export.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2 font-semibold text-slate-800"
              >
                <Download className="w-3.5 h-3.5" /> Download JSON Pack
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
