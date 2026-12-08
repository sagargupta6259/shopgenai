'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  ChevronDown,
  ChevronUp,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { FounderShell } from '@/components/FounderShell';
import { apiFetch, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

type UserFilterTab = 'ALL' | 'ACTIVE_USERS' | 'TRIAL_ACTIVE' | 'TRIAL_EXPIRED' | 'SUSPENDED_USERS';

export default function FounderUsersPage() {
  const { L } = useI18n();
  const [users, setUsers] = useState<any[]>([]);
  const [summary, setSummary] = useState({
    activeUsers: 0,
    suspendedUsers: 0,
    trialUsers: 0,
    expiredTrials: 0,
  });
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<UserFilterTab>('ALL');
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [detailModal, setDetailModal] = useState<any | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('search');
      if (q) setSearch(q);
    }
  }, []);

  const load = useCallback(async () => {
    setErr('');
    const qs = new URLSearchParams();
    if (search.trim()) qs.set('search', search.trim());
    if (activeTab === 'TRIAL_ACTIVE') qs.set('status', 'TRIAL_ACTIVE');
    if (activeTab === 'TRIAL_EXPIRED') qs.set('status', 'TRIAL_EXPIRED');
    if (activeTab === 'ACTIVE_USERS') qs.set('accountStatus', 'ACTIVE');
    if (activeTab === 'SUSPENDED_USERS') qs.set('accountStatus', 'SUSPENDED');

    try {
      const res = await apiFetch(`/founder/users?${qs.toString()}`);
      setUsers(res.data || []);
      if (res.summary) setSummary(res.summary);
    } catch (e: any) {
      setErr(e?.message || 'Failed to load platform users');
    }
  }, [search, activeTab]);

  useEffect(() => {
    load();
  }, [load]);

  async function inspectUserDetail(userId: string) {
    setDetailLoading(true);
    setErr('');
    try {
      const detail = await apiFetch(`/founder/users/${userId}`);
      setDetailModal(detail);
    } catch (e: any) {
      setErr(e?.message || 'Could not load user activity details');
    } finally {
      setDetailLoading(false);
    }
  }

  async function toggleStatus(user: any) {
    const next = user.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    if (!confirm(`${next === 'SUSPENDED' ? 'Suspend' : 'Activate'} account for ${user.email}?`)) return;
    setErr('');
    try {
      await apiFetch(`/founder/users/${user.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next, reason: `Founder ${next} action` }),
      });
      setMsg(`Updated ${user.email} status to ${next}.`);
      await load();
      if (detailModal?.user?.id === user.id) await inspectUserDetail(user.id);
    } catch (e: any) {
      setErr(e?.message || 'Could not update account status');
    }
  }

  async function extendTrial(user: any) {
    const daysStr = prompt(`Extend free trial for ${user.email} by how many days?`, '7');
    if (!daysStr) return;
    const days = Number(daysStr);
    if (!days || days < 1) return;
    setErr('');
    try {
      await apiFetch(`/founder/users/${user.id}/extend-trial`, {
        method: 'POST',
        body: JSON.stringify({ days, reason: 'Founder trial extension' }),
      });
      setMsg(`Extended trial for ${user.email} by ${days} days.`);
      await load();
      if (detailModal?.user?.id === user.id) await inspectUserDetail(user.id);
    } catch (e: any) {
      setErr(e?.message || 'Failed to extend trial');
    }
  }

  const tabs: Array<{ id: UserFilterTab; label: string; count?: number }> = [
    { id: 'ALL', label: L('All Users', 'सभी यूज़र') },
    { id: 'ACTIVE_USERS', label: L('Active Users', 'सक्रिय यूज़र'), count: summary.activeUsers },
    { id: 'TRIAL_ACTIVE', label: L('Trial Users', 'ट्रायल यूज़र'), count: summary.trialUsers },
    { id: 'TRIAL_EXPIRED', label: L('Expired Trials', 'समाप्त ट्रायल'), count: summary.expiredTrials },
    { id: 'SUSPENDED_USERS', label: L('Suspended Users', 'निलंबित यूज़र'), count: summary.suspendedUsers },
  ];

  return (
    <FounderShell>
      <div className="space-y-5 min-w-0">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">{L('Users & Trials', 'यूज़र और ट्रायल')}</h1>
          <p className="text-xs text-slate-500">
            {L(
              'Manage platform accounts, active/trial/expired cohorts, inspect shop & activity logs, and control account access',
              'प्लेटफॉर्म खाते, सक्रिय/ट्रायल/समाप्त यूज़र समूह प्रबंधित करें, दुकान और गतिविधि लॉग देखें, और खाता एक्सेस नियंत्रित करें',
            )}
          </p>
        </div>

        {msg && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-900">
            {msg}
          </div>
        )}
        {err && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-800">
            {err}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 min-h-[38px] text-xs font-semibold transition ${
                  active
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs'
                    : 'border border-stone-200 bg-white text-slate-700 hover:bg-emerald-50'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-white/20 text-white' : 'bg-stone-100 text-slate-600'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={L('Search users by full name, email address, or phone...', 'पूरे नाम, ईमेल या फ़ोन नंबर से यूज़र खोजें...')}
            className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="md:hidden space-y-3">
          {users.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              {L('No users match the selected filter.', 'चयनित फ़िल्टर से कोई यूज़र मेल नहीं खाता।')}
            </div>
          ) : (
            users.map((u) => {
              const org = u.memberships?.[0]?.organization;
              const businesses = org?.businesses || [];
              const isExpanded = expandedUserId === u.id;
              return (
                <div
                  key={u.id}
                  className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3 text-xs shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{u.fullName}</div>
                      <div className="text-slate-500 truncate">{u.email}</div>
                      <div className="text-[11px] text-slate-400">
                        {L('Account:', 'खाता:')} {u.status} • {L('AI Calls:', 'AI कॉल:')} {org?._count?.usageRecords ?? 0}
                      </div>
                    </div>
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 shrink-0">
                      {org?.subscriptionStatus || L('NONE', 'कोई नहीं')}
                    </span>
                  </div>
                  {businesses.length > 0 && (
                    <div className="rounded-xl bg-slate-50 p-2.5 space-y-1 text-[11px]">
                      {businesses.map((b: any) => (
                        <div key={b.id}>
                          <span className="font-semibold text-slate-900">{b.name}</span>
                          <span className="text-slate-500">
                            {' '}— {(b.stores || []).map((s: any) => s.name).join(', ') || L('No stores', 'कोई दुकान नहीं')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => inspectUserDetail(u.id)}
                      className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-800"
                    >
                      <Activity className="h-3.5 w-3.5" /> {L('Inspect', 'जांचें')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedUserId(isExpanded ? null : u.id)}
                      className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700"
                    >
                      {L('History', 'इतिहास')} {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => extendTrial(u)}
                      className="min-h-[38px] rounded-lg border border-stone-200 bg-white px-3 py-1.5 font-semibold text-slate-700"
                    >
                      {L('Extend Trial', 'ट्रायल बढ़ाएं')}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleStatus(u)}
                      className={`min-h-[38px] rounded-lg px-3 py-1.5 font-semibold ${
                        u.status === 'SUSPENDED' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                      }`}
                    >
                      {u.status === 'SUSPENDED' ? L('Activate', 'सक्रिय करें') : L('Suspend', 'निलंबित करें')}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="hidden md:block rounded-2xl border border-slate-200/90 bg-white overflow-x-auto shadow-2xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">{L('User / Account Status', 'यूज़र / खाता स्थिति')}</th>
                <th className="px-4 py-3">{L('Businesses & Shops', 'बिज़नेस और दुकानें')}</th>
                <th className="px-4 py-3">{L('Subscription', 'सब्सक्रिप्शन')}</th>
                <th className="px-4 py-3">{L('AI Usage', 'AI उपयोग')}</th>
                <th className="px-4 py-3">{L('Joined / Last Login', 'शामिल / अंतिम लॉगिन')}</th>
                <th className="px-4 py-3 text-right">{L('Actions', 'कार्रवाई')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    {L('No users matched the selected filter.', 'चयनित फ़िल्टर से कोई यूज़र मेल नहीं खाता।')}
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const org = u.memberships?.[0]?.organization;
                  const businesses = org?.businesses || [];
                  const isExpanded = expandedUserId === u.id;
                  return (
                    <React.Fragment key={u.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{u.fullName}</div>
                          <div className="text-slate-500">{u.email}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                            <span
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold ${
                                u.status === 'ACTIVE'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : u.status === 'SUSPENDED'
                                    ? 'bg-rose-50 text-rose-700'
                                    : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {u.status === 'ACTIVE' ? (
                                <UserCheck className="h-3 w-3" />
                              ) : (
                                <UserX className="h-3 w-3" />
                              )}
                              {u.status}
                            </span>
                            {u.emailVerified && <span className="text-emerald-700">• {L('Verified', 'सत्यापित')}</span>}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {businesses.length === 0 ? (
                            <span className="text-slate-400">{L('No businesses yet', 'अभी कोई बिज़नेस नहीं')}</span>
                          ) : (
                            <div className="space-y-1">
                              {businesses.map((b: any) => (
                                <div key={b.id}>
                                  <div className="font-semibold text-slate-900">{b.name}</div>
                                  <div className="text-[11px] text-slate-500">
                                    {(b.stores || []).map((s: any) => `${s.name} (${s.city})`).join(', ') || L('No stores', 'कोई दुकान नहीं')}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-semibold text-emerald-700">
                            {org?.subscriptionStatus || L('NONE', 'कोई नहीं')}
                          </span>
                        </td>
                        <td className="px-4 py-3">{org?._count?.usageRecords ?? 0}</td>
                        <td className="px-4 py-3 text-slate-500">
                          <div>{new Date(u.createdAt).toLocaleDateString('en-IN')}</div>
                          <div className="text-[11px]">
                            {L('Last:', 'अंतिम:')} {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString('en-IN') : L('Never', 'कभी नहीं')}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => inspectUserDetail(u.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Activity className="h-3 w-3" /> {L('Inspect', 'जांचें')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedUserId(isExpanded ? null : u.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {L('History', 'इतिहास')} {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => extendTrial(u)}
                            className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-stone-50"
                          >
                            {L('Extend Trial', 'ट्रायल बढ़ाएं')}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleStatus(u)}
                            className={`rounded-lg px-2.5 py-1 font-semibold ${
                              u.status === 'SUSPENDED' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                            }`}
                          >
                            {u.status === 'SUSPENDED' ? L('Reactivate', 'पुनः सक्रिय करें') : L('Suspend', 'निलंबित करें')}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={6} className="px-4 py-4">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                              <div className="rounded-xl border border-slate-200 bg-white p-3">
                                <div className="font-bold text-slate-900 mb-2">{L('Subscription History', 'सब्सक्रिप्शन इतिहास')}</div>
                                {(org?.subscriptions || []).length === 0 ? (
                                  <div className="text-slate-400">{L('No subscription records', 'कोई सब्सक्रिप्शन रिकॉर्ड नहीं')}</div>
                                ) : (
                                  org.subscriptions.map((sub: any) => (
                                    <div key={sub.id} className="py-1 border-b border-slate-100 last:border-0 flex justify-between">
                                      <span>
                                        {L('Status:', 'स्थिति:')} <strong>{sub.status}</strong>
                                      </span>
                                      <span className="text-slate-500">
                                        {sub.trialEndDate
                                          ? `${L('Trial ends:', 'ट्रायल समाप्ति:')} ${new Date(sub.trialEndDate).toLocaleDateString('en-IN')}`
                                          : ''}
                                      </span>
                                    </div>
                                  ))
                                )}
                              </div>
                              <div className="rounded-xl border border-slate-200 bg-white p-3">
                                <div className="font-bold text-slate-900 mb-2">{L('Payment History', 'भुगतान इतिहास')}</div>
                                {(org?.payments || []).length === 0 ? (
                                  <div className="text-slate-400">{L('No payments recorded', 'कोई भुगतान दर्ज नहीं')}</div>
                                ) : (
                                  org.payments.map((p: any) => (
                                    <div key={p.id} className="py-1 border-b border-slate-100 last:border-0 flex justify-between">
                                      <span>
                                        {formatInr(p.amount)} ({p.status})
                                      </span>
                                      <span className="text-slate-500">
                                        {new Date(p.createdAt).toLocaleDateString('en-IN')}
                                      </span>
                                    </div>
                                  ))
                                )}
                              </div>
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

        {(detailModal || detailLoading) && (
          <div
            className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs"
            onClick={() => !detailLoading && setDetailModal(null)}
          >
            <div
              className="w-full max-w-xl bg-white h-full overflow-y-auto shadow-2xl p-5 sm:p-6 space-y-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-stone-200 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-950">{L('User Profile & Activity', 'यूज़र प्रोफ़ाइल और गतिविधि')}</h2>
                  <p className="text-xs text-slate-500">{detailModal?.user?.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailModal(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-stone-100 hover:text-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {detailLoading ? (
                <div className="py-12 text-center text-xs text-slate-500">{L('Loading user record...', 'यूज़र रिकॉर्ड लोड हो रहा है...')}</div>
              ) : (
                detailModal?.user && (
                  <div className="space-y-5 text-xs">
                    <div className="rounded-xl border border-stone-200 bg-[#F7FAF8] p-4 grid grid-cols-2 gap-3">
                      <div>
                        <div className="text-slate-500">{L('Full Name', 'पूरा नाम')}</div>
                        <div className="font-bold text-slate-900">{detailModal.user.fullName}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{L('Account Status', 'खाता स्थिति')}</div>
                        <div className="font-bold text-emerald-700">{detailModal.user.status}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{L('2FA Enabled', '2FA स्थिति')}</div>
                        <div className="font-semibold">
                          {detailModal.user.twoFactorEnabled ? L('Enabled', 'सक्षम') : L('Disabled', 'निष्क्रिय')}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">{L('Language', 'भाषा')}</div>
                        <div className="font-semibold">{detailModal.user.preferredLang?.toUpperCase()}</div>
                      </div>
                    </div>

                    <div>
                      <h3 className="font-bold text-slate-900 mb-2 flex items-center gap-1.5">
                        <Building2 className="h-3.5 w-3.5 text-emerald-700" /> {L('Businesses & Stores', 'बिज़नेस और दुकानें')}
                      </h3>
                      <div className="space-y-2">
                        {(detailModal.user.memberships?.[0]?.organization?.businesses || []).map(
                          (b: any) => (
                            <div key={b.id} className="rounded-xl border border-stone-200 p-3">
                              <div className="font-bold text-slate-900">{b.name}</div>
                              <div className="text-slate-500 mt-0.5">
                                {L('Stores:', 'दुकानें:')} {(b.stores || []).map((s: any) => `${s.name} (${s.city})`).join(', ') || L('None', 'कोई नहीं')}
                              </div>
                            </div>
                          ),
                        )}
                      </div>
                    </div>

                    <div>
                      <h3 className="font-bold text-slate-900 mb-2 flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" /> {L('Recent User Activity Logs', 'हाल के यूज़र गतिविधि लॉग')}
                      </h3>
                      <div className="rounded-xl border border-stone-200 divide-y divide-stone-100 max-h-64 overflow-y-auto">
                        {(detailModal.recentActivity || []).length === 0 ? (
                          <p className="p-4 text-center text-slate-400">{L('No activity recorded yet.', 'अभी तक कोई गतिविधि दर्ज नहीं हुई।')}</p>
                        ) : (
                          detailModal.recentActivity.map((log: any) => (
                            <div key={log.id} className="p-2.5 flex items-center justify-between gap-2">
                              <div>
                                <span className="font-bold text-slate-800">{log.action}</span>
                                <span className="ml-1.5 text-slate-500">{log.entityType}</span>
                              </div>
                              <span className="text-[11px] text-slate-400 shrink-0">
                                {new Date(log.createdAt).toLocaleString('en-IN')}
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
