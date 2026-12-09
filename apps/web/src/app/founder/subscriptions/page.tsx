'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, CreditCard, Download, Search, ShieldCheck } from 'lucide-react';
import { FounderShell } from '@/components/FounderShell';
import { apiFetch, downloadAuthenticatedFile, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

type SubTab = 'ALL' | 'ACTIVE' | 'TRIAL_ACTIVE' | 'EXPIRED' | 'RENEWALS' | 'CANCELLED';

export default function FounderSubscriptionsPage() {
  const { L } = useI18n();
  const [subs, setSubs] = useState<any[]>([]);
  const [tab, setTab] = useState<SubTab>('ALL');
  const [search, setSearch] = useState('');
  const [highlightOrgId, setHighlightOrgId] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    setErr('');
    try {
      const res = await apiFetch('/founder/subscriptions');
      setSubs(Array.isArray(res) ? res : []);
    } catch (e: any) {
      setErr(e?.message || 'Could not load subscriptions');
    }
  }

  useEffect(() => {
    load();
    if (typeof window !== 'undefined') {
      const orgId = new URLSearchParams(window.location.search).get('orgId');
      if (orgId) setHighlightOrgId(orgId);
    }
  }, []);

  async function handleOverride(orgId: string, grant: boolean) {
    const reason = prompt(
      `Enter mandatory audit reason to ${grant ? 'GRANT' : 'REVOKE'} access for this organization:`,
      grant ? 'Pilot access approved' : 'Policy violation',
    );
    if (!reason?.trim()) return;
    let days: number | undefined;
    if (grant) {
      const daysInput = prompt('Enter complimentary validity duration in days (1-3650):', '30');
      if (!daysInput) return;
      days = Math.max(1, Math.min(3650, Number(daysInput) || 30));
    }
    setErr('');
    try {
      await apiFetch(`/founder/subscriptions/${orgId}/${grant ? 'grant' : 'revoke'}`, {
        method: 'POST',
        body: JSON.stringify(grant ? { reason, days } : { reason }),
      });
      setMsg(`Subscription access ${grant ? `granted for ${days} days` : 'revoked'} cleanly with audit log.`);
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Override failed');
    }
  }

  async function exportSubscriptionsCsv() {
    setErr('');
    try {
      await downloadAuthenticatedFile(
        '/founder/reports/export?type=subscriptions',
        `shopgen-founder-subscriptions-${new Date().toISOString().slice(0, 10)}.csv`,
      );
      setMsg('Subscriptions report CSV exported (audit logged).');
    } catch (e: any) {
      setErr(e?.message || 'Export failed');
    }
  }

  const counts = useMemo(() => {
    let active = 0;
    let trial = 0;
    let expired = 0;
    let renewals = 0;
    let cancelled = 0;
    for (const s of subs) {
      if (s.status === 'ACTIVE') active += 1;
      if (s.status === 'TRIAL_ACTIVE') trial += 1;
      if (s.status === 'TRIAL_EXPIRED' || s.status === 'EXPIRED') expired += 1;
      if (s.status === 'CANCELLED' || s.status === 'SUSPENDED') cancelled += 1;
      if ((s.payments || []).some((p: any) => p.status === 'CAPTURED')) renewals += 1;
    }
    return { all: subs.length, active, trial, expired, renewals, cancelled };
  }, [subs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subs.filter((s) => {
      if (tab === 'ACTIVE' && s.status !== 'ACTIVE') return false;
      if (tab === 'TRIAL_ACTIVE' && s.status !== 'TRIAL_ACTIVE') return false;
      if (tab === 'EXPIRED' && s.status !== 'TRIAL_EXPIRED' && s.status !== 'EXPIRED') return false;
      if (tab === 'CANCELLED' && s.status !== 'CANCELLED' && s.status !== 'SUSPENDED') return false;
      if (tab === 'RENEWALS' && !(s.payments || []).some((p: any) => p.status === 'CAPTURED')) return false;
      if (highlightOrgId && s.organizationId !== highlightOrgId && !q) return false;
      if (!q) return true;
      const owner = s.organization?.memberships?.[0]?.user;
      return `${s.organization?.name || ''} ${owner?.email || ''} ${owner?.fullName || ''} ${s.status}`.toLowerCase().includes(q);
    });
  }, [subs, tab, search, highlightOrgId]);

  const firstPlan = subs.find((s) => s.plan)?.plan;

  return (
    <FounderShell>
      <div className="space-y-5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-950">{L('Subscriptions & Plans', 'सब्सक्रिप्शन और प्लान')}</h1>
            <p className="text-xs text-slate-500">
              {L(
                'Track active plans, 10-day free trials, expired trials, renewals, cancellations, and manual founder access overrides',
                'सक्रिय प्लान, 10-दिन के मुफ्त ट्रायल, समाप्त ट्रायल, नवीनीकरण, रद्दीकरण और फ़ाउंडर एक्सेस ओवरराइड ट्रैक करें',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={exportSubscriptionsCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50"
          >
            <Download className="h-3.5 w-3.5 text-emerald-700" />
            {L('Export Report CSV', 'रिपोर्ट CSV निर्यात करें')}
          </button>
        </div>

        {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-900">{msg}</div>}
        {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-800">{err}</div>}

        <div className="rounded-2xl border border-emerald-900/30 bg-gradient-to-r from-[#071412] via-[#0B201C] to-[#0E2923] text-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-md">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
              <CreditCard className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" /> {L('Active Platform Plan', 'सक्रिय प्लेटफॉर्म प्लान')}
              </div>
              <div className="text-sm font-bold mt-0.5">
                {firstPlan?.name || 'ShopGen AI All Access'} — ₹{Number(firstPlan?.priceInr || 299)}/{L('month', 'माह')}
              </div>
              <div className="text-[11px] text-slate-300">
                {firstPlan?.trialDays ?? 10}-{L('day free trial • Single All-Access tier • Server-enforced Razorpay billing', 'दिन मुफ्त ट्रायल • सिंगल ऑल-एक्सेस प्लान • सर्वर-सत्यापित Razorpay बिलिंग')}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <div>
              <div className="text-slate-300">{L('Active', 'सक्रिय')}</div>
              <div className="text-lg font-bold text-emerald-300">{counts.active}</div>
            </div>
            <div>
              <div className="text-slate-300">{L('Free Trials', 'मुफ्त ट्रायल')}</div>
              <div className="text-lg font-bold text-white">{counts.trial}</div>
            </div>
            <div>
              <div className="text-slate-300">{L('Renewals', 'नवीनीकरण')}</div>
              <div className="text-lg font-bold text-teal-300">{counts.renewals}</div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'ALL' as SubTab, label: L('All Subscriptions', 'सभी सब्सक्रिप्शन'), count: counts.all },
            { id: 'ACTIVE' as SubTab, label: L('Active Subscriptions', 'सक्रिय सब्सक्रिप्शन'), count: counts.active },
            { id: 'TRIAL_ACTIVE' as SubTab, label: L('Free Trials', 'मुफ्त ट्रायल'), count: counts.trial },
            { id: 'EXPIRED' as SubTab, label: L('Expired Trials', 'समाप्त ट्रायल'), count: counts.expired },
            { id: 'RENEWALS' as SubTab, label: L('Paid Renewals', 'भुगतान किए गए नवीनीकरण'), count: counts.renewals },
            { id: 'CANCELLED' as SubTab, label: L('Cancellations & Revoked', 'रद्द और निरस्त'), count: counts.cancelled },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setHighlightOrgId('');
                }}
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
          {highlightOrgId && (
            <button
              type="button"
              onClick={() => setHighlightOrgId('')}
              className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800"
            >
              {L('Clear Filter ×', 'फ़िल्टर साफ़ करें ×')}
            </button>
          )}
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setHighlightOrgId('');
            }}
            placeholder={L('Filter by organization name, owner email, or subscription status...', 'संगठन नाम, मालिक ईमेल या सब्सक्रिप्शन स्थिति से फ़िल्टर करें...')}
            className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="md:hidden space-y-3">
          {filtered.map((s) => {
            const owner = s.organization?.memberships?.[0]?.user;
            return (
              <div key={s.id} className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3 text-xs shadow-2xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{s.organization?.name}</div>
                    <div className="text-slate-500 truncate">{owner?.email || '—'}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {s.plan?.name} (₹{s.plan?.priceInr})
                    </div>
                  </div>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-semibold text-emerald-700 shrink-0">
                    {s.status}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleOverride(s.organizationId, true)}
                    className="min-h-[38px] rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                  >
                    {L('Grant Access', 'एक्सेस दें')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOverride(s.organizationId, false)}
                    className="min-h-[38px] rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white"
                  >
                    {L('Revoke', 'निरस्त करें')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="hidden md:block rounded-2xl border border-slate-200/90 bg-white overflow-x-auto shadow-2xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">{L('Organization / Owner', 'संगठन / मालिक')}</th>
                <th className="px-4 py-3">{L('Plan', 'प्लान')}</th>
                <th className="px-4 py-3">{L('Status', 'स्थिति')}</th>
                <th className="px-4 py-3">{L('Trial End / Renewal', 'ट्रायल समाप्ति / नवीनीकरण')}</th>
                <th className="px-4 py-3 text-right">{L('History & Override', 'इतिहास और ओवरराइड')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    {L('No subscription records match this view.', 'इस दृश्य से कोई सब्सक्रिप्शन रिकॉर्ड मेल नहीं खाता।')}
                  </td>
                </tr>
              ) : (
                filtered.map((s) => {
                  const owner = s.organization?.memberships?.[0]?.user;
                  const open = expandedId === s.id;
                  return (
                    <React.Fragment key={s.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{s.organization?.name}</div>
                          <div className="text-slate-500">{owner?.email || '—'}</div>
                        </td>
                        <td className="px-4 py-3">
                          {s.plan?.name} (₹{s.plan?.priceInr})
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-semibold text-emerald-700">
                            {s.status}
                          </span>
                          {s.grantedByFounder && (
                            <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              {L('Override', 'ओवरराइड')}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-500">
                          {s.currentPeriodEnd
                            ? `${L('Renews', 'नवीनीकरण')} ${new Date(s.currentPeriodEnd).toLocaleDateString('en-IN')}`
                            : s.trialEndDate
                              ? `${L('Trial ends', 'ट्रायल समाप्ति')} ${new Date(s.trialEndDate).toLocaleDateString('en-IN')}`
                              : '—'}
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedId(open ? null : s.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2 py-1 font-semibold text-slate-700 hover:bg-stone-50"
                          >
                            {L('History', 'इतिहास')} {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOverride(s.organizationId, true)}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                          >
                            {L('Grant Access', 'एक्सेस दें')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOverride(s.organizationId, false)}
                            className="rounded-lg bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-700"
                          >
                            {L('Revoke', 'निरस्त करें')}
                          </button>
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-slate-50/75">
                          <td colSpan={5} className="px-4 py-3">
                            <div className="text-[11px] space-y-1">
                              <div className="font-bold text-slate-800">{L('Subscription Notes & Payment History', 'सब्सक्रिप्शन नोट्स और भुगतान इतिहास')}</div>
                              {s.notes && <div className="text-slate-600">{L('Notes:', 'नोट्स:')} {s.notes}</div>}
                              {(s.payments || []).length === 0 ? (
                                <div className="text-slate-400">{L('No subscription payments recorded yet.', 'अभी तक कोई सब्सक्रिप्शन भुगतान दर्ज नहीं हुआ है।')}</div>
                              ) : (
                                s.payments.map((p: any) => (
                                  <div key={p.id} className="flex justify-between py-1 border-b border-stone-200/70 last:border-0">
                                    <span>
                                      {formatInr(p.amount)} • {p.method} • <strong>{p.status}</strong> ({p.providerPaymentId || p.internalOrderId || p.id.slice(0, 8)})
                                    </span>
                                    <span className="text-slate-500">
                                      {new Date(p.createdAt).toLocaleString('en-IN')}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </FounderShell>
  );
}
