'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import {
  Activity,
  Bell,
  Bot,
  CheckCheck,
  Cpu,
  LayoutDashboard,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { FounderShell } from '@/components/FounderShell';
import { DynamicOrdersFeed } from '@/components/DynamicOrdersFeed';
import {
  FounderAiSuperManagerPanel,
  FounderApprovalsPanel,
  FounderHealthSecurityPanel,
  FounderAutomationsPanel,
} from '@/components/FounderCommandPanels';
import { AnimatedNumber, StaggerCard, StaggerGrid } from '@/components/MotionPrimitives';
import { apiFetch, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

type CommandTab =
  | 'overview'
  | 'ai-manager'
  | 'customers'
  | 'automations'
  | 'approvals'
  | 'health'
  | 'notifications';

export default function FounderDashboardPage() {
  const { lang, L } = useI18n();
  const hi = lang === 'hi';
  const [tab, setTab] = useState<CommandTab>('overview');
  const [data, setData] = useState<any>(null);
  const [aiConversations, setAiConversations] = useState<any[]>([]);
  const [automations, setAutomations] = useState<any>(null);
  const [approvals, setApprovals] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [aiUsageOverview, setAiUsageOverview] = useState<any>(null);
  const [notifications, setNotifications] = useState<{ unreadCount: number; items: any[] }>({
    unreadCount: 0,
    items: [],
  });

  const [customerSearch, setCustomerSearch] = useState('');
  const [customerStatus, setCustomerStatus] = useState('');
  const [customers, setCustomers] = useState<any[]>([]);
  const [selectedProfile, setSelectedProfile] = useState<any>(null);
  const [actionMsg, setActionMsg] = useState('');

  const loadOverview = useCallback(async () => {
    const [an, convs, auto, appr, hlth, notifs, aiOv] = await Promise.all([
      apiFetch('/founder/analytics'),
      apiFetch('/founder/ai-manager/conversations').catch(() => []),
      apiFetch('/founder/automations').catch(() => null),
      apiFetch('/founder/approvals').catch(() => null),
      apiFetch('/founder/health').catch(() => null),
      apiFetch<{ unreadCount: number; items: any[] }>('/founder/notifications').catch(() => ({
        unreadCount: 0,
        items: [],
      })),
      apiFetch('/founder/ai-usage').catch(() => null),
    ]);
    setData(an);
    setAiConversations(Array.isArray(convs) ? convs : []);
    setAutomations(auto);
    setApprovals(appr);
    setHealth(hlth);
    setNotifications(notifs);
    setAiUsageOverview(aiOv);
  }, []);

  async function updateOrgAiLimit(orgId: string, currentLimit: number) {
    const valStr = prompt('Enter new monthly AI token limit for this organization:', String(currentLimit));
    if (!valStr) return;
    const limit = Number(valStr);
    if (!Number.isFinite(limit) || limit < 1000) return;
    await apiFetch(`/founder/ai-usage/${orgId}/limit`, {
      method: 'PATCH',
      body: JSON.stringify({ monthlyTokenLimit: limit }),
    });
    setActionMsg(`Updated monthly AI token limit to ${limit.toLocaleString('en-IN')}.`);
    await loadOverview();
  }

  const loadCustomers = useCallback(async () => {
    const qs = new URLSearchParams();
    if (customerSearch.trim()) qs.set('search', customerSearch.trim());
    if (customerStatus) qs.set('status', customerStatus);
    const res = await apiFetch(`/founder/users?${qs.toString()}`).catch(() => ({ data: [] }));
    setCustomers(res.data || []);
  }, [customerSearch, customerStatus]);

  useEffect(() => {
    loadOverview().catch(() => {});
  }, [loadOverview]);

  useEffect(() => {
    loadCustomers().catch(() => {});
  }, [loadCustomers]);

  async function inspectCustomer(userId: string) {
    const detail = await apiFetch(`/founder/users/${userId}`);
    setSelectedProfile(detail);
  }

  async function queueApprovalForCustomer(
    actionType: 'SUSPEND_USER' | 'DELETE_USER_DATA' | 'SUBSCRIPTION_OVERRIDE',
    user: any,
  ) {
    const orgId = user?.memberships?.[0]?.organizationId;
    const reason = prompt(`Enter mandatory audit reason to queue ${actionType} for ${user.email}:`);
    if (!reason?.trim()) return;
    await apiFetch('/founder/approvals', {
      method: 'POST',
      body: JSON.stringify({
        actionType,
        title: `${actionType}: ${user.fullName} (${user.email})`,
        reason,
        targetType: actionType === 'SUBSCRIPTION_OVERRIDE' ? 'Organization' : 'User',
        targetId: user.id,
        targetOrganizationId: orgId,
        payloadJson: actionType === 'SUBSCRIPTION_OVERRIDE' ? { grant: true } : {},
      }),
    });
    setActionMsg('Action queued inside Founder Approval Center for explicit sign-off.');
    await loadOverview();
  }

  const cards = data?.cards || {};
  const metricCards = [
    { key: 'totalCustomers', label: L('Total Customers', 'कुल ग्राहक'), numeric: cards.totalRegisteredUsers ?? 0, currency: false },
    { key: 'activeShops', label: L('Active Shops (Stores)', 'सक्रिय दुकानें (स्टोर)'), numeric: cards.totalStores ?? 0, currency: false },
    { key: 'activeSubs', label: L('Active Subscriptions', 'सक्रिय सब्सक्रिप्शन'), numeric: cards.activePayingCustomers ?? 0, currency: false },
    { key: 'trialCustomers', label: L('Trial Customers', 'ट्रायल ग्राहक'), numeric: cards.freeTrialUsers ?? 0, currency: false },
    { key: 'expiredTrials', label: L('Expired Trials', 'समाप्त ट्रायल'), numeric: cards.expiredTrialUsers ?? 0, currency: false },
    { key: 'verifiedPayments', label: L('Verified Payments', 'सत्यापित भुगतान'), numeric: cards.subscriptionRenewals ?? 0, currency: false },
    { key: 'todayRev', label: L("Today's Revenue", 'आज का राजस्व'), numeric: cards.todayRevenueInr ?? 0, currency: true },
    { key: 'mrr', label: L('Monthly Recurring Rev', 'मासिक आवर्ती राजस्व'), numeric: cards.monthlyRecurringRevenue ?? 0, currency: true },
    { key: 'totalCollected', label: L('Total Collected', 'कुल वसूली'), numeric: cards.totalCollectedPayments ?? 0, currency: true },
    { key: 'failedPayments', label: L('Failed Payments', 'असफल भुगतान'), numeric: cards.failedPayments ?? 0, currency: false },
    { key: 'cancelledSubs', label: L('Cancelled Subs', 'रद्द सब्सक्रिप्शन'), numeric: cards.cancelledSubscriptions ?? 0, currency: false },
    { key: 'refundsCount', label: L('Refunds Processed', 'रिफंड संख्या'), numeric: cards.refundsCount ?? 0, currency: false },
    { key: 'waMsgs', label: L('WhatsApp Sent / In', 'WhatsApp संदेश'), numeric: (cards.whatsappMessagesSent ?? 0) + (cards.whatsappMessagesInbound ?? 0), currency: false },
    { key: 'pendingUpi', label: L('Pending UPI Orders', 'लंबित UPI ऑर्डर'), numeric: cards.pendingUpiVerifications ?? 0, currency: false },
    { key: 'pendingApprovals', label: L('Pending Approvals', 'लंबित अनुमोदन'), numeric: cards.pendingApprovalsCount ?? 0, currency: false },
  ];

  const tabs: Array<{ id: CommandTab; label: string; icon: any; badge?: number }> = [
    { id: 'overview', label: hi ? 'कमांड अवलोकन' : 'Command Overview', icon: LayoutDashboard },
    { id: 'ai-manager', label: hi ? 'AI सुपर मैनेजर' : 'AI Super Manager', icon: Bot },
    { id: 'customers', label: hi ? 'ग्राहक और ट्रायल' : 'Customers & Trials', icon: Users },
    { id: 'automations', label: hi ? 'AI ऑटोमेशन' : 'AI Automations', icon: Cpu },
    { id: 'approvals', label: hi ? 'अनुमोदन' : 'Approvals', icon: ShieldCheck, badge: cards.pendingApprovalsCount || 0 },
    { id: 'health', label: hi ? 'हेल्थ और सुरक्षा' : 'Health & Security', icon: Activity },
    { id: 'notifications', label: hi ? 'सूचनाएं' : 'Notifications', icon: Bell, badge: notifications.unreadCount || 0 },
  ];

  return (
    <FounderShell>
      <div className="space-y-5 min-w-0">
        {/* Top Command Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-950">
              {hi ? 'फ़ाउंडर कमांड सेंटर' : 'Founder Command Center'}
            </h1>
            <p className="text-xs text-slate-500">
              {hi
                ? `एकीकृत कंट्रोल रूम • ₹299/माह All Access • 10-दिन मुफ्त ट्रायल • ट्रायल रूपांतरण ${data?.trialConversionRate ?? 0}%`
                : `Unified control room • ₹299/month All Access • 10-day free trial • Trial conversion ${data?.trialConversionRate ?? 0}%`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-slate-700 shadow-2xs">
              {L('DB:', 'डेटाबेस:')} <strong className="text-emerald-600">{data?.platformHealth?.database || L('CHECKING', 'जांच जारी')}</strong> • AI:{' '}
              <strong className="text-emerald-700">
                {cards.automationKillSwitch ? L('PAUSED', 'रोका गया') : `${cards.activeAutomationCount ?? 0} ${L('Active', 'सक्रिय')}`}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => loadOverview()}
              className="sg-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs"
            >
              <RefreshCw className="h-3.5 w-3.5" /> {L('Refresh', 'रीफ़्रेश')}
            </button>
          </div>
        </div>

        {actionMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
            {actionMsg}
          </div>
        )}

        {/* Unified Section Navigation Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`sg-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px] ${
                  active
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm shadow-emerald-600/20'
                    : 'border border-emerald-950/10 bg-white text-slate-700 hover:bg-emerald-50/70'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-white' : 'text-slate-500'}`} />
                <span>{t.label}</span>
                {Boolean(t.badge) && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* TAB 1: OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-6 min-w-0">
            <StaggerGrid className="grid grid-cols-1 min-[376px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-3.5">
              {metricCards.map((c) => (
                <StaggerCard key={c.key} className="sg-card rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
                  <div className="text-[11px] font-medium text-slate-500">{c.label}</div>
                  <div className="mt-1.5 text-xl font-bold text-slate-950 tabular-nums">
                    <AnimatedNumber
                      value={Number(c.numeric)}
                      formatter={c.currency ? (v) => formatInr(v) : undefined}
                    />
                  </div>
                </StaggerCard>
              ))}
            </StaggerGrid>

            <DynamicOrdersFeed />

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="min-w-0 lg:col-span-2 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-2xs">
                <h2 className="text-sm font-bold text-slate-900 mb-4">{L('Monthly Revenue (INR)', 'मासिक राजस्व (₹)')}</h2>
                <div className="h-60 sm:h-64 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data?.monthlyRevenueSeries || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #cbd5e1',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="revenue" name={L('Revenue (₹)', 'राजस्व (₹)')} fill="#0d9488" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="min-w-0 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900">{L('AI Usage & Cost Monitor', 'AI उपयोग और लागत मॉनिटर')}</h2>
                  {aiUsageOverview && (
                    <span className="text-[11px] font-semibold text-emerald-700">
                      {formatInr(aiUsageOverview.totalEstimatedCostInr || 0)}
                    </span>
                  )}
                </div>
                {(data?.aiUsage || []).length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">{L('No AI requests recorded yet.', 'अभी तक कोई AI अनुरोध दर्ज नहीं हुआ है।')}</p>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    {data.aiUsage.map((a: any) => (
                      <div key={a.feature} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-slate-900 truncate">{a.feature}</div>
                          <div className="text-slate-500 truncate">{a.requests} {L('calls', 'कॉल')} • {a.tokensUsed} {L('tokens', 'टोकन')}</div>
                        </div>
                        <span className="font-bold text-emerald-700 shrink-0">{formatInr(a.estimatedCostInr)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {Array.isArray(aiUsageOverview?.organizations) && aiUsageOverview.organizations.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-1.5 text-[11px]">
                    <div className="font-bold text-slate-700 uppercase text-[10px]">
                      {L('Per-Business Token Budgets (₹299 Tier)', 'प्रति-व्यवसाय टोकन सीमा')}
                    </div>
                    {aiUsageOverview.organizations.slice(0, 4).map((o: any) => (
                      <div key={o.organizationId} className="flex items-center justify-between gap-2">
                        <span className="truncate text-slate-700">{o.organizationName}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono text-slate-600">
                            {o.tokensUsed}/{o.monthlyTokenLimit}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateOrgAiLimit(o.organizationId, o.monthlyTokenLimit)}
                            className="rounded border border-stone-200 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-50"
                          >
                            Limit
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {aiUsageOverview?.advertisingMonitoring && (
                  <div className="pt-2 border-t border-slate-100 space-y-1.5 text-[11px]">
                    <div className="font-bold text-slate-700 uppercase text-[10px]">
                      {L('AI Advertising & API Monitor', 'AI विज्ञापन और API मॉनिटर')}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="rounded-lg bg-slate-50 p-2">
                        <div className="text-slate-500">Ad Accounts / Campaigns</div>
                        <div className="font-bold text-slate-900">
                          {aiUsageOverview.advertisingMonitoring.connectedAdAccountsCount} / {aiUsageOverview.advertisingMonitoring.totalCampaignsCount}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-2">
                        <div className="text-slate-500">Copy / Poster Calls</div>
                        <div className="font-bold text-slate-900">
                          {aiUsageOverview.advertisingMonitoring.adCopyGenerations} / {aiUsageOverview.advertisingMonitoring.adImageGenerations}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-2">
                        <div className="text-slate-500">Sync Errors / Failed Jobs</div>
                        <div className="font-bold text-rose-700">
                          {aiUsageOverview.advertisingMonitoring.integrationErrorsCount} / {aiUsageOverview.advertisingMonitoring.failedAdJobsCount}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-2">
                        <div className="text-slate-500">Ad AI Spend (Month)</div>
                        <div className="font-bold text-emerald-700">
                          {formatInr(aiUsageOverview.advertisingMonitoring.adAiCostInr || 0)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="min-w-0 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                <h3 className="text-sm font-bold text-slate-900 mb-3">{L('Recent User Registrations', 'हाल के यूज़र रजिस्ट्रेशन')}</h3>
                <div className="space-y-2 text-xs">
                  {(data?.recentUsers || []).map((u: any) => (
                    <div key={u.id} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-900 truncate">{u.fullName}</div>
                        <div className="text-slate-500 truncate">{u.email}</div>
                      </div>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700 shrink-0">
                        {u.memberships?.[0]?.organization?.subscriptionStatus || u.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="min-w-0 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                <h3 className="text-sm font-bold text-slate-900 mb-3">{L('Recent Platform Activity', 'हाल की प्लेटफॉर्म गतिविधि')}</h3>
                <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
                  {(data?.recentAuditLogs || []).map((log: any) => (
                    <div key={log.id} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-900 truncate">{log.action}</div>
                        <div className="text-slate-500 truncate">
                          {log.actor?.email || log.actorRole} • {log.entityType}
                        </div>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {new Date(log.createdAt).toLocaleString('en-IN')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: AI SUPER MANAGER */}
        {tab === 'ai-manager' && (
          <FounderAiSuperManagerPanel
            conversations={aiConversations}
            onRefresh={loadOverview}
            onJumpTab={(nextTab) => setTab(nextTab as CommandTab)}
          />
        )}

        {/* TAB 3: CUSTOMERS & TRIALS */}
        {tab === 'customers' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder={L('Search customers by name or email...', 'नाम या ईमेल से ग्राहक खोजें...')}
                  className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-900"
                />
              </div>
              <select
                value={customerStatus}
                onChange={(e) => setCustomerStatus(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
              >
                <option value="">{L('All Statuses', 'सभी स्थितियां')}</option>
                <option value="TRIAL_ACTIVE">TRIAL_ACTIVE</option>
                <option value="TRIAL_EXPIRED">TRIAL_EXPIRED</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="PAYMENT_FAILED">PAYMENT_FAILED</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </select>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 space-y-2.5">
                {customers.map((u) => {
                  const org = u.memberships?.[0]?.organization;
                  return (
                    <div key={u.id} className="sg-card rounded-2xl border border-slate-200/90 bg-white p-4 text-xs space-y-2 shadow-2xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-950 text-sm">{u.fullName}</div>
                          <div className="text-slate-500">{u.email} {u.phone ? `• ${u.phone}` : ''}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {L('Org:', 'संगठन:')} <strong>{org?.name || L('None', 'कोई नहीं')}</strong> • {L('Trial ends:', 'ट्रायल समाप्ति:')}{' '}
                            {org?.trialEndsAt ? new Date(org.trialEndsAt).toLocaleDateString('en-IN') : '—'}
                          </div>
                        </div>
                        <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-semibold text-emerald-700">
                          {org?.subscriptionStatus || u.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => inspectCustomer(u.id)}
                          className="sg-btn rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {L('Inspect Profile', 'प्रोफ़ाइल देखें')}
                        </button>
                        <button
                          type="button"
                          onClick={() => queueApprovalForCustomer('SUBSCRIPTION_OVERRIDE', u)}
                          className="sg-btn rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          {L('Queue Access Override', 'एक्सेस ओवरराइड कतार में जोड़ें')}
                        </button>
                        <button
                          type="button"
                          onClick={() => queueApprovalForCustomer('SUSPEND_USER', u)}
                          className="sg-btn rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          {L('Queue Suspend', 'निलंबन कतार में जोड़ें')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="lg:col-span-5 rounded-2xl border border-slate-200/90 bg-white p-5 space-y-3 text-xs h-fit shadow-2xs">
                {!selectedProfile ? (
                  <p className="text-slate-500 py-8 text-center">
                    {L('Select a customer on the left to inspect stores, trial dates, payments, and activity.', 'स्टोर, ट्रायल तिथियां, भुगतान और गतिविधि देखने के लिए बाईं ओर से एक ग्राहक चुनें।')}
                  </p>
                ) : (
                  <>
                    <div className="font-bold text-sm text-slate-950">{selectedProfile.user.fullName}</div>
                    <div className="text-slate-600">{selectedProfile.user.email} • {L('Status:', 'स्थिति:')} {selectedProfile.user.status}</div>
                    <div className="border-t border-slate-100 pt-2">
                      <div className="font-bold text-slate-800 mb-1">{L('Businesses & Stores', 'बिज़नेस और दुकानें')}</div>
                      {(selectedProfile.user.memberships?.[0]?.organization?.businesses || []).map((b: any) => (
                        <div key={b.id} className="mb-1">
                          <span className="font-semibold">{b.name}</span> —{' '}
                          {(b.stores || []).map((s: any) => `${s.name} (${s.city})`).join(', ')}
                        </div>
                      ))}
                    </div>
                    <div className="border-t border-slate-100 pt-2">
                      <div className="font-bold text-slate-800 mb-1">{L('Payment History', 'भुगतान इतिहास')}</div>
                      {(selectedProfile.user.memberships?.[0]?.organization?.payments || []).slice(0, 5).map((p: any) => (
                        <div key={p.id} className="flex justify-between py-1 border-b border-slate-50">
                          <span>{formatInr(p.amount)} • {p.status}</span>
                          <span className="text-slate-400">{new Date(p.createdAt).toLocaleDateString('en-IN')}</span>
                        </div>
                      ))}
                    </div>
                    <div className="border-t border-slate-100 pt-2">
                      <div className="font-bold text-slate-800 mb-1">{L('Recent Account Activity', 'हाल की खाता गतिविधि')}</div>
                      {(selectedProfile.recentActivity || []).slice(0, 6).map((a: any) => (
                        <div key={a.id} className="flex justify-between py-1 border-b border-slate-50">
                          <span className="font-medium">{a.action}</span>
                          <span className="text-slate-400">{new Date(a.createdAt).toLocaleDateString('en-IN')}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: AI AUTOMATIONS */}
        {tab === 'automations' && <FounderAutomationsPanel data={automations} onRefresh={loadOverview} />}

        {/* TAB 5: FOUNDER APPROVAL CENTER */}
        {tab === 'approvals' && <FounderApprovalsPanel data={approvals} onRefresh={loadOverview} />}

        {/* TAB 6: PLATFORM HEALTH & SECURITY */}
        {tab === 'health' && <FounderHealthSecurityPanel health={health} onRefresh={loadOverview} />}

        {/* TAB 7: FOUNDER NOTIFICATION CENTER */}
        {tab === 'notifications' && (
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 space-y-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-950">
                {L(`Founder Notification Center (${notifications.unreadCount} unread)`, `फ़ाउंडर सूचना केंद्र (${notifications.unreadCount} अपठित)`)}
              </h2>
              {notifications.unreadCount > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch('/founder/notifications/read-all', { method: 'PATCH' });
                    await loadOverview();
                  }}
                  className="sg-btn inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800"
                >
                  <CheckCheck className="h-3.5 w-3.5" /> {L('Mark All Read', 'सभी पढ़ा हुआ चिह्नित करें')}
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {notifications.items.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">{L('No founder alerts yet.', 'अभी कोई फ़ाउंडर अलर्ट नहीं है।')}</p>
              ) : (
                notifications.items.map((n) => (
                  <div key={n.id} className={`py-3 flex items-start justify-between gap-3 text-xs ${n.isRead ? 'opacity-65' : ''}`}>
                    <div>
                      <div className="font-bold text-slate-900">
                        {n.title}{' '}
                        <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          {n.type}
                        </span>
                      </div>
                      <div className="text-slate-600 mt-0.5">{n.message}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{new Date(n.createdAt).toLocaleString('en-IN')}</div>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/founder/notifications/${n.id}/read`, { method: 'PATCH' });
                          await loadOverview();
                        }}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                      >
                        {L('Mark Read', 'पढ़ा हुआ चिह्नित करें')}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </FounderShell>
  );
}
