'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Building2, Eye, Search, Store, User, X } from 'lucide-react';
import { FounderShell } from '@/components/FounderShell';
import { apiFetch, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

type BizTab = 'ALL' | 'ACTIVE' | 'SUSPENDED' | 'SHOPS';

export default function FounderBusinessesPage() {
  const { L } = useI18n();
  const [businesses, setBusinesses] = useState<any[]>([]);
  const [tab, setTab] = useState<BizTab>('ALL');
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<any | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [err, setErr] = useState('');

  async function inspectBusiness(id: string) {
    setDetailLoading(true);
    setErr('');
    try {
      const res = await apiFetch(`/founder/businesses/${id}`);
      setDetail(res);
    } catch (e: any) {
      setErr(e?.message || 'Could not load business details');
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    apiFetch('/founder/businesses')
      .then((res) => setBusinesses(res.businesses || []))
      .catch((e: any) => setErr(e?.message || 'Failed to load businesses'));

    if (typeof window !== 'undefined') {
      const bizId = new URLSearchParams(window.location.search).get('businessId');
      if (bizId) inspectBusiness(bizId);
    }
  }, []);

  const counts = useMemo(() => {
    let active = 0;
    let suspended = 0;
    let shops = 0;
    for (const b of businesses) {
      shops += b.stores?.length || 0;
      const st = b.organization?.subscriptionStatus;
      if (st === 'ACTIVE' || st === 'TRIAL_ACTIVE') active += 1;
      else suspended += 1;
    }
    return { all: businesses.length, active, suspended, shops };
  }, [businesses]);

  const filteredBusinesses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businesses.filter((b) => {
      const st = b.organization?.subscriptionStatus;
      const isAct = st === 'ACTIVE' || st === 'TRIAL_ACTIVE';
      if (tab === 'ACTIVE' && !isAct) return false;
      if (tab === 'SUSPENDED' && isAct) return false;
      if (!q) return true;
      const owner = b.organization?.memberships?.[0]?.user;
      const hay = `${b.name} ${b.gstin || ''} ${b.organization?.name || ''} ${owner?.fullName || ''} ${owner?.email || ''} ${(b.stores || []).map((s: any) => `${s.name} ${s.city}`).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [businesses, tab, search]);

  const allShops = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list: any[] = [];
    for (const b of businesses) {
      const owner = b.organization?.memberships?.[0]?.user;
      for (const s of b.stores || []) {
        const hay = `${s.name} ${s.city} ${s.code || ''} ${b.name} ${owner?.email || ''}`.toLowerCase();
        if (q && !hay.includes(q)) continue;
        list.push({ ...s, business: b, owner });
      }
    }
    return list;
  }, [businesses, search]);

  return (
    <FounderShell>
      <div className="space-y-5 min-w-0">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">{L('Businesses & Shops', 'बिज़नेस और दुकानें')}</h1>
          <p className="text-xs text-slate-500">
            {L(
              'Inspect every business entity, shop branch, shop owner, live activity counts, and organization subscription state',
              'हर बिज़नेस इकाई, दुकान शाखा, दुकान मालिक, लाइव गतिविधि संख्या और संगठन सब्सक्रिप्शन स्थिति की जांच करें',
            )}
          </p>
        </div>

        {err && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
            {err}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'ALL' as BizTab, label: L('All Businesses', 'सभी बिज़नेस'), count: counts.all },
            { id: 'ACTIVE' as BizTab, label: L('Active Businesses', 'सक्रिय बिज़नेस'), count: counts.active },
            { id: 'SUSPENDED' as BizTab, label: L('Suspended / Expired', 'निलंबित / समाप्त'), count: counts.suspended },
            { id: 'SHOPS' as BizTab, label: L('All Shops Directory', 'सभी दुकानों की निर्देशिका'), count: counts.shops },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 min-h-[38px] text-xs font-semibold transition ${
                  active
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs'
                    : 'border border-stone-200 bg-white text-slate-700 hover:bg-emerald-50'
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active ? 'bg-white/20 text-white' : 'bg-stone-100 text-slate-600'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={L('Search businesses, shop owners, cities, store codes, or GSTIN...', 'बिज़नेस, दुकान मालिक, शहर, स्टोर कोड या GSTIN से खोजें...')}
            className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        {tab === 'SHOPS' ? (
          <div className="rounded-2xl border border-emerald-950/10 bg-white overflow-x-auto shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">{L('Shop / Store', 'दुकान / स्टोर')}</th>
                  <th className="px-4 py-3">{L('City / Code', 'शहर / कोड')}</th>
                  <th className="px-4 py-3">{L('Parent Business', 'मुख्य बिज़नेस')}</th>
                  <th className="px-4 py-3">{L('Shop Owner', 'दुकान मालिक')}</th>
                  <th className="px-4 py-3">{L('Plan Status', 'प्लान स्थिति')}</th>
                  <th className="px-4 py-3 text-right">{L('Action', 'कार्रवाई')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allShops.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      {L('No shops matched.', 'कोई दुकान मेल नहीं खाई।')}
                    </td>
                  </tr>
                ) : (
                  allShops.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-semibold text-slate-900">{s.name}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {s.city} {s.code ? `(${s.code})` : ''}
                      </td>
                      <td className="px-4 py-3">{s.business?.name}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {s.owner ? `${s.owner.fullName} (${s.owner.email})` : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">
                          {s.business?.organization?.subscriptionStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => inspectBusiness(s.business.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          <Eye className="h-3 w-3" /> {L('Inspect Business', 'बिज़नेस देखें')}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : filteredBusinesses.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            {L('No matching businesses found.', 'कोई मेल खाने वाला बिज़नेस नहीं मिला।')}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredBusinesses.map((b) => {
              const owner = b.organization?.memberships?.[0]?.user;
              return (
                <div
                  key={b.id}
                  className="rounded-2xl border border-emerald-950/10 bg-white p-5 space-y-3 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                        <Building2 className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-950 text-sm truncate">{b.name}</div>
                        <div className="text-xs text-slate-500 truncate">
                          Org: {b.organization?.name} {b.gstin ? `• GSTIN: ${b.gstin}` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 shrink-0">
                      {b.organization?.subscriptionStatus}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F7FAF8] px-3 py-2 text-[11px] text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 text-emerald-700" />
                      <strong>{L('Owner:', 'मालिक:')}</strong> {owner ? `${owner.fullName} (${owner.email})` : '—'}
                    </span>
                    <span className="font-semibold text-slate-800">
                      {b._count?.products ?? 0} {L('SKUs', 'उत्पाद')} • {b._count?.sales ?? 0} {L('Sales', 'बिक्री')} • {b._count?.customers ?? 0} {L('Buyers', 'ग्राहक')}
                    </span>
                  </div>

                  <div className="border-t border-slate-100 pt-2.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        {L('Shops / Branches', 'दुकानें / शाखाएं')} ({b.stores?.length || 0})
                      </span>
                      <button
                        type="button"
                        onClick={() => inspectBusiness(b.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        <Eye className="h-3 w-3" /> {L('Open Details', 'विवरण खोलें')}
                      </button>
                    </div>
                    {(b.stores || []).map((s: any) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between text-xs rounded-lg bg-[#F5F8F6] px-3 py-1.5 border border-emerald-950/5"
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                          <Store className="h-3.5 w-3.5 text-emerald-600" />
                          {s.name}
                        </span>
                        <span className="text-slate-500">
                          {s.city} {s.code ? `(${s.code})` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {(detail || detailLoading) && (
          <div
            className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs"
            onClick={() => !detailLoading && setDetail(null)}
          >
            <div
              className="w-full max-w-xl bg-white h-full overflow-y-auto shadow-2xl p-5 sm:p-6 space-y-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-stone-200 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-950">
                    {detail?.business?.name || L('Business Inspector', 'बिज़नेस इंस्पेक्टर')}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {L('Organization:', 'संगठन:')} {detail?.business?.organization?.name}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetail(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-stone-100 hover:text-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {detailLoading ? (
                <div className="py-12 text-center text-xs text-slate-500">{L('Loading business details...', 'बिज़नेस विवरण लोड हो रहा है...')}</div>
              ) : (
                detail?.business && (
                  <div className="space-y-5 text-xs">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="rounded-xl border border-stone-200 p-3">
                        <div className="text-slate-500">{L('Sales Volume', 'कुल बिक्री')}</div>
                        <div className="mt-1 font-bold text-emerald-700 text-sm">
                          {formatInr(detail.salesTotalInr || 0)}
                        </div>
                      </div>
                      <div className="rounded-xl border border-stone-200 p-3">
                        <div className="text-slate-500">{L('Orders', 'ऑर्डर')}</div>
                        <div className="mt-1 font-bold text-slate-900 text-sm">{detail.salesCount || 0}</div>
                      </div>
                      <div className="rounded-xl border border-stone-200 p-3">
                        <div className="text-slate-500">{L('Products', 'उत्पाद')}</div>
                        <div className="mt-1 font-bold text-slate-900 text-sm">
                          {detail.business._count?.products ?? 0}
                        </div>
                      </div>
                      <div className="rounded-xl border border-stone-200 p-3">
                        <div className="text-slate-500">{L('Customers', 'ग्राहक')}</div>
                        <div className="mt-1 font-bold text-slate-900 text-sm">
                          {detail.business._count?.customers ?? 0}
                        </div>
                      </div>
                    </div>

                    <div>
                      <h3 className="font-bold text-slate-900 mb-2">{L('Shop Owners & Members', 'दुकान मालिक और सदस्य')}</h3>
                      <div className="rounded-xl border border-stone-200 divide-y divide-stone-100">
                        {(detail.business.organization?.memberships || []).map((m: any) => (
                          <div key={m.id} className="p-2.5 flex items-center justify-between gap-2">
                            <div>
                              <div className="font-semibold text-slate-900">{m.user?.fullName}</div>
                              <div className="text-slate-500">{m.user?.email}</div>
                            </div>
                            <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              {m.role}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <h3 className="font-bold text-slate-900 mb-2">{L('Branches', 'शाखाएं')} ({detail.business.stores?.length || 0})</h3>
                      <div className="space-y-1.5">
                        {(detail.business.stores || []).map((s: any) => (
                          <div key={s.id} className="rounded-xl border border-stone-200 p-2.5 flex items-center justify-between">
                            <span className="font-semibold text-slate-900">{s.name}</span>
                            <span className="text-slate-500">
                              {s.city} • {s.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <h3 className="font-bold text-slate-900 mb-2 flex items-center gap-1.5">
                        <Activity className="h-3.5 w-3.5 text-emerald-700" /> {L('Recent Business Activity', 'हाल की बिज़नेस गतिविधि')}
                      </h3>
                      <div className="rounded-xl border border-stone-200 divide-y divide-stone-100 max-h-60 overflow-y-auto">
                        {(detail.recentActivity || []).length === 0 ? (
                          <p className="p-4 text-center text-slate-400">{L('No activity recorded yet.', 'अभी तक कोई गतिविधि दर्ज नहीं हुई।')}</p>
                        ) : (
                          detail.recentActivity.map((log: any) => (
                            <div key={log.id} className="p-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-bold text-slate-800 truncate">{log.action}</div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {log.actor?.email || log.actorRole} • {log.entityType}
                                </div>
                              </div>
                              <span className="text-[11px] text-slate-400 shrink-0">
                                {new Date(log.createdAt).toLocaleDateString('en-IN')}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
        )}
      </div>
    </FounderShell>
  );
}
