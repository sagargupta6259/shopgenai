'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Play,
  Plus,
  Power,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { apiFetch, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { EmptyStatePanel, SuccessToastBanner } from './MotionPrimitives';

const FOUNDER_PROMPTS: Array<{ en: string; hi: string }> = [
  { en: "Show today's registrations.", hi: 'आज के रजिस्ट्रेशन दिखाएं।' },
  { en: "Show today's verified payments.", hi: 'आज के सत्यापित भुगतान दिखाएं।' },
  { en: 'Generate monthly revenue report.', hi: 'मासिक राजस्व रिपोर्ट बनाएं।' },
  { en: 'Find customers whose trials expire today.', hi: 'आज समाप्त होने वाले ट्रायल ग्राहक खोजें।' },
  { en: 'Show failed payments.', hi: 'असफल भुगतान दिखाएं।' },
  { en: 'Check platform health.', hi: 'प्लेटफॉर्म हेल्थ जांचें।' },
  { en: 'Find unusual account activity.', hi: 'असामान्य खाता गतिविधि खोजें।' },
  { en: 'Show all active subscriptions.', hi: 'सभी सक्रिय सब्सक्रिप्शन दिखाएं।' },
  { en: 'Show recent system errors.', hi: 'हाल की सिस्टम त्रुटियां दिखाएं।' },
];

export function FounderAiSuperManagerPanel({
  conversations,
  onRefresh,
  onJumpTab,
}: {
  conversations: any[];
  onRefresh: () => Promise<void>;
  onJumpTab: (tab: string) => void;
}) {
  const { lang, L } = useI18n();
  const hi = lang === 'hi';
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState('');

  async function ask(q: string) {
    if (!q.trim() || asking) return;
    setAsking(true);
    setErr('');
    try {
      await apiFetch('/founder/ai-manager/ask', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setQuestion('');
      await onRefresh();
    } catch (e: any) {
      setErr(e?.message || 'AI Super Manager query failed');
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="sg-card rounded-2xl border border-emerald-900/50 bg-gradient-to-r from-[#071412] via-[#0B201C] to-[#0E2923] text-white p-5 space-y-4 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-1.5">
                {L('AI Super Manager', 'AI सुपर मैनेजर')} <Sparkles className="h-4 w-4 text-amber-300" />
              </h2>
              <p className="text-xs text-slate-200">
                {L(
                  'Read-only authorized intelligence grounded in PostgreSQL records. Never auto-approves payments or bypasses Founder approvals.',
                  'PostgreSQL रिकॉर्ड पर आधारित केवल-पठनीय अधिकृत बुद्धिमत्ता। कभी भी भुगतान स्वतः स्वीकृत नहीं करता या फ़ाउंडर अनुमोदन को बायपास नहीं करता।',
                )}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {FOUNDER_PROMPTS.map((p) => (
            <button
              key={p.en}
              type="button"
              onClick={() => ask(hi ? p.hi : p.en)}
              disabled={asking}
              className="sg-btn rounded-full border border-emerald-800/80 bg-[#0D211E] px-3 py-1.5 text-xs font-medium text-emerald-100 hover:border-emerald-400 hover:bg-[#122D28] disabled:opacity-50"
            >
              {hi ? p.hi : p.en}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(question);
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={L(
              'Ask AI Super Manager about revenue, failed payments, expiring trials, security...',
              'राजस्व, असफल भुगतान, समाप्त होते ट्रायल, सुरक्षा के बारे में AI सुपर मैनेजर से पूछें...',
            )}
            className="flex-1 rounded-xl border border-emerald-800/80 bg-[#050E0C] px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-400"
          />
          <button
            type="submit"
            disabled={asking}
            className="sg-btn min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 hover:brightness-105 px-5 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-60 shrink-0"
          >
            <Send className="h-3.5 w-3.5" /> {asking ? L('Analyzing...', 'विश्लेषण जारी...') : L('Ask Super Manager', 'सुपर मैनेजर से पूछें')}
          </button>
        </form>
        {err && <div className="rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">{err}</div>}
      </div>

      <div className="space-y-3">
        {conversations.length === 0 ? (
          <EmptyStatePanel
            icon={<Bot className="h-5 w-5" />}
            title={L('AI Super Manager is ready', 'AI सुपर मैनेजर तैयार है')}
            description={L(
              'Tap any command above or ask a question about registrations, payments, trials, health, or security.',
              'ऊपर किसी कमांड पर टैप करें या रजिस्ट्रेशन, भुगतान, ट्रायल, हेल्थ या सुरक्षा से जुड़ा सवाल पूछें।',
            )}
          />
        ) : (
          conversations.map((c) => (
            <div key={c.id} className="sg-card rounded-2xl border border-emerald-950/10 bg-white p-4 sm:p-5 space-y-2.5 text-xs shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-950 text-sm">{L('Q:', 'प्र:')} {c.question}</span>
                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                  {c.intent} • {new Date(c.createdAt).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="rounded-xl bg-[#F5F8F6] border border-emerald-950/10 p-3.5 text-xs sm:text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                {c.answer}
              </div>
              {c.suggestedAction && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] font-medium text-amber-800">
                    {L('Suggested next step:', 'सुझाया गया अगला कदम:')} {c.suggestedAction.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => onJumpTab('automations')}
                    className="sg-btn rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-800"
                  >
                    {L('Open Automation Center', 'ऑटोमेशन सेंटर खोलें')}
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function FounderAutomationsPanel({
  data,
  onRefresh,
}: {
  data: { globalKillSwitch: boolean; killSwitchReason?: string | null; rules: any[]; recentRuns: any[] } | null;
  onRefresh: () => Promise<void>;
}) {
  const { L } = useI18n();
  const [busyKey, setBusyKey] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function toggleKillSwitch() {
    if (!data) return;
    const next = !data.globalKillSwitch;
    const reason = prompt(
      next ? 'Enter reason to pause ALL platform automations (Kill Switch):' : 'Reason to resume automations:',
      next ? 'Manual Founder maintenance hold' : 'Verified safe to resume',
    );
    if (reason === null) return;
    setBusyKey('KILL_SWITCH');
    setErr('');
    try {
      await apiFetch('/founder/automations/kill-switch', {
        method: 'POST',
        body: JSON.stringify({ enabled: next, reason }),
      });
      setMsg(next ? 'Global Automation Kill Switch ENABLED.' : 'Global Automation Kill Switch disabled.');
      await onRefresh();
    } catch (e: any) {
      setErr(e?.message || 'Could not update Kill Switch');
    } finally {
      setBusyKey('');
    }
  }

  async function toggleRule(rule: any) {
    setBusyKey(rule.key);
    setErr('');
    try {
      await apiFetch(`/founder/automations/${rule.key}`, {
        method: 'PATCH',
        body: JSON.stringify({ isEnabled: !rule.isEnabled }),
      });
      setMsg(`${rule.name} ${!rule.isEnabled ? 'enabled' : 'disabled'}.`);
      await onRefresh();
    } catch (e: any) {
      setErr(e?.message || 'Update failed');
    } finally {
      setBusyKey('');
    }
  }

  async function runRule(rule: any) {
    setBusyKey(`RUN:${rule.key}`);
    setErr('');
    try {
      const res = await apiFetch(`/founder/automations/${rule.key}/run`, { method: 'POST' });
      setMsg(res.summary || `Run completed (${res.status}).`);
      await onRefresh();
    } catch (e: any) {
      setErr(e?.message || 'Execution failed');
    } finally {
      setBusyKey('');
    }
  }

  return (
    <div className="space-y-5">
      <SuccessToastBanner message={msg} onDismiss={() => setMsg('')} />
      {err && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">{err}</div>}

      <div
        className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          data?.globalKillSwitch ? 'border-rose-300 bg-rose-50' : 'border-emerald-200 bg-emerald-50/70'
        }`}
      >
        <div className="flex items-start gap-3">
          <Power className={`h-5 w-5 shrink-0 mt-0.5 ${data?.globalKillSwitch ? 'text-rose-600' : 'text-emerald-600'}`} />
          <div>
            <div className="text-sm font-bold text-slate-950">
              {L('Global Automation Kill Switch:', 'ग्लोबल ऑटोमेशन किल स्विच:')}{' '}
              {data?.globalKillSwitch ? L('PAUSED (ALL STOPPED)', 'रोका गया (सभी बंद)') : L('ACTIVE (PERMITTED)', 'सक्रिय (अनुमत)')}
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              {L(
                'Immediately halts all background jobs and automation rules across ShopGen AI if an incident occurs.',
                'किसी घटना की स्थिति में ShopGen AI के सभी बैकग्राउंड जॉब और ऑटोमेशन नियम तुरंत रोक देता है।',
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={busyKey === 'KILL_SWITCH'}
          onClick={toggleKillSwitch}
          className={`sg-btn min-h-[42px] rounded-xl px-4 py-2 text-xs font-bold text-white shrink-0 ${
            data?.globalKillSwitch ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
          }`}
        >
          {data?.globalKillSwitch ? L('Resume Automations', 'ऑटोमेशन फिर शुरू करें') : L('Activate Kill Switch', 'किल स्विच सक्रिय करें')}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(data?.rules || []).map((r) => (
          <div key={r.id} className="sg-card rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3 text-xs shadow-2xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="inline-block rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700 mb-1">
                  {r.category} • {r.scheduleCron}
                </span>
                <h3 className="text-sm font-bold text-slate-950">{r.name}</h3>
                <p className="text-slate-500 mt-0.5">{r.description}</p>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold shrink-0 ${
                  r.isEnabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {r.isEnabled ? L('ENABLED', 'सक्षम') : L('DISABLED', 'निष्क्रिय')}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 border-t border-slate-100 pt-2.5">
              <span>
                {L('Runs:', 'रन:')} <strong className="text-slate-900">{r.runCount}</strong> • {L('Retries:', 'पुनः प्रयास:')} {r.retryCount}/{r.maxRetries} • {L('Last:', 'अंतिम:')}{' '}
                <strong className="text-slate-900">{r.lastStatus || L('NEVER', 'कभी नहीं')}</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyKey === r.key}
                  onClick={() => toggleRule(r)}
                  className="sg-btn rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {r.isEnabled ? L('Disable', 'निष्क्रिय करें') : L('Enable', 'सक्षम करें')}
                </button>
                <button
                  type="button"
                  disabled={busyKey === `RUN:${r.key}`}
                  onClick={() => runRule(r)}
                  className="sg-btn inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 px-3 py-1.5 font-semibold text-white hover:brightness-105 disabled:opacity-50"
                >
                  <Play className="h-3 w-3" /> {L('Run Now', 'अभी चलाएं')}
                </button>
              </div>
            </div>
            {r.lastError && <div className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">{L('Error:', 'त्रुटि:')} {r.lastError}</div>}
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white overflow-x-auto shadow-2xs">
        <div className="p-4 border-b border-slate-100 text-sm font-bold text-slate-900">{L('Recent Automation Executions', 'हाल के ऑटोमेशन निष्पादन')}</div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-2.5">{L('Time', 'समय')}</th>
              <th className="px-4 py-2.5">{L('Automation', 'ऑटोमेशन')}</th>
              <th className="px-4 py-2.5">{L('Status', 'स्थिति')}</th>
              <th className="px-4 py-2.5">{L('Summary', 'सारांश')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(data?.recentRuns || []).length === 0 ? (
              <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-400">{L('No executions recorded yet.', 'अभी तक कोई निष्पादन दर्ज नहीं हुआ है।')}</td></tr>
            ) : (
              data!.recentRuns.map((run) => (
                <tr key={run.id}>
                  <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{new Date(run.startedAt).toLocaleString('en-IN')}</td>
                  <td className="px-4 py-2.5 font-semibold text-slate-900">{run.rule?.name || run.ruleId}</td>
                  <td className="px-4 py-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      run.status === 'SUCCESS' ? 'bg-emerald-50 text-emerald-700' : run.status === 'SKIPPED_KILL_SWITCH' ? 'bg-amber-50 text-amber-800' : 'bg-rose-50 text-rose-700'
                    }`}>{run.status}</span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{run.summary || run.errorMessage || '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function FounderApprovalsPanel({
  data,
  onRefresh,
}: {
  data: { summary: any; items: any[] } | null;
  onRefresh: () => Promise<void>;
}) {
  const { L } = useI18n();
  const [form, setForm] = useState({
    actionType: 'SECURITY_SETTING_CHANGE',
    title: '',
    reason: '',
    targetId: '',
    targetOrganizationId: '',
  });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function queueApproval(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiFetch('/founder/approvals', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          targetId: form.targetId || undefined,
          targetOrganizationId: form.targetOrganizationId || undefined,
        }),
      });
      setForm({ actionType: 'SECURITY_SETTING_CHANGE', title: '', reason: '', targetId: '', targetOrganizationId: '' });
      setMsg('Sensitive action queued for explicit Founder approval.');
      await onRefresh();
    } catch (e: any) {
      setErr(e?.message || 'Failed to create approval request');
    }
  }

  async function decide(id: string, decision: 'APPROVED' | 'REJECTED') {
    const note = prompt(
      `Enter mandatory audit review note to ${decision} this action:`,
      decision === 'APPROVED' ? 'Verified and approved by Founder' : 'Rejected by Founder',
    );
    if (note === null) return;
    setErr('');
    setMsg('');
    try {
      await apiFetch(`/founder/approvals/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision, reviewNote: note }),
      });
      setMsg(`Approval request ${decision.toLowerCase()} and audited.`);
      await onRefresh();
    } catch (e: any) {
      setErr(e?.message || 'Approval decision failed');
    }
  }

  return (
    <div className="space-y-5">
      <SuccessToastBanner message={msg} onDismiss={() => setMsg('')} />
      {err && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">{err}</div>}

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
          <div className="text-xs text-amber-800 font-medium">{L('Pending', 'लंबित')}</div>
          <div className="text-2xl font-bold text-amber-950">{data?.summary?.pendingCount ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="text-xs text-emerald-800 font-medium">{L('Approved', 'स्वीकृत')}</div>
          <div className="text-2xl font-bold text-emerald-950">{data?.summary?.approvedCount ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
          <div className="text-xs text-rose-800 font-medium">{L('Rejected', 'अस्वीकृत')}</div>
          <div className="text-2xl font-bold text-rose-950">{data?.summary?.rejectedCount ?? 0}</div>
        </div>
      </div>

      <form onSubmit={queueApproval} className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end shadow-2xs">
        <div>
          <label className="block text-xs font-medium text-slate-600">{L('Action Type', 'कार्रवाई प्रकार')}</label>
          <select
            value={form.actionType}
            onChange={(e) => setForm({ ...form, actionType: e.target.value })}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white text-slate-900"
          >
            <option value="REFUND_PAYMENT">{L('Refund Payment', 'रिफंड भुगतान')}</option>
            <option value="SUBSCRIPTION_OVERRIDE">{L('Manual Subscription Change', 'मैनुअल सब्सक्रिप्शन बदलाव')}</option>
            <option value="SUSPEND_USER">{L('Suspend Customer Account', 'ग्राहक खाता निलंबित करें')}</option>
            <option value="ACTIVATE_USER">{L('Reactivate Customer Account', 'ग्राहक खाता पुनः सक्रिय करें')}</option>
            <option value="DELETE_USER_DATA">{L('Delete Customer Data', 'ग्राहक डेटा हटाएं')}</option>
            <option value="SECURITY_SETTING_CHANGE">{L('Security Setting Change', 'सुरक्षा सेटिंग बदलाव')}</option>
            <option value="PAYMENT_CONFIG_CHANGE">{L('Payment Configuration Change', 'पेमेंट कॉन्फ़िगरेशन बदलाव')}</option>
            <option value="PRICING_CHANGE">{L('Pricing Rule Change', 'मूल्य नियम बदलाव')}</option>
            <option value="RULE_OVERRIDE">{L('Override Platform Rule', 'प्लेटफॉर्म नियम ओवरराइड')}</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">{L('Summary Title', 'सारांश शीर्षक')}</label>
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={L('e.g. Enable strict IP limit', 'जैसे सख्त IP सीमा सक्षम करें')} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">{L('Mandatory Reason', 'अनिवार्य कारण')}</label>
          <input required value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder={L('Audit justification', 'ऑडिट औचित्य')} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <button type="submit" className="sg-btn min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-semibold text-white hover:brightness-105">
          <Plus className="h-4 w-4" /> {L('Queue Approval Request', 'अनुमोदन अनुरोध कतार में जोड़ें')}
        </button>
      </form>

      <div className="space-y-3">
        {(data?.items || []).length === 0 ? (
          <EmptyStatePanel
            icon={<ShieldCheck className="h-5 w-5" />}
            title={L('No sensitive approvals queued', 'कोई संवेदनशील अनुमोदन कतार में नहीं है')}
            description={L(
              'Sensitive actions such as refunds, suspensions, deletions, or rule overrides appear here for explicit Founder sign-off.',
              'रिफंड, निलंबन, डेटा विलोपन या नियम ओवरराइड जैसी संवेदनशील कार्रवाइयां स्पष्ट फ़ाउंडर स्वीकृति के लिए यहां दिखाई देती हैं।',
            )}
          />
        ) : (
          data!.items.map((item) => (
            <div key={item.id} className="sg-card rounded-2xl border border-slate-200/90 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-2xs">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-950 text-sm">{item.title}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">{item.actionType}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    item.status === 'PENDING' ? 'bg-amber-100 text-amber-800' : item.status === 'APPROVED' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}>{item.status}</span>
                </div>
                <div className="text-slate-600">{L('Reason:', 'कारण:')} {item.reason} • {L('Requested by:', 'अनुरोधकर्ता:')} {item.requestedBy}</div>
                {item.reviewNote && <div className="text-[11px] text-slate-500">{L('Review note:', 'समीक्षा नोट:')} {item.reviewNote}</div>}
              </div>
              {item.status === 'PENDING' && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => decide(item.id, 'APPROVED')}
                    className="sg-btn min-h-[38px] inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-1.5 font-semibold text-white"
                  >
                    <Check className="h-3.5 w-3.5" /> {L('Approve & Execute', 'स्वीकृत और निष्पादित करें')}
                  </button>
                  <button
                    type="button"
                    onClick={() => decide(item.id, 'REJECTED')}
                    className="sg-btn min-h-[38px] inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3.5 py-1.5 font-semibold text-white"
                  >
                    <X className="h-3.5 w-3.5" /> {L('Reject', 'अस्वीकृत करें')}
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function FounderHealthSecurityPanel({
  health,
  onRefresh,
}: {
  health: any;
  onRefresh: () => Promise<void>;
}) {
  const { L } = useI18n();
  if (!health) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-500">{L('Loading live health metrics...', 'लाइव हेल्थ मेट्रिक्स लोड हो रहे हैं...')}</div>;
  }
  const s = health.services || {};
  const tiles = [
    { key: 'api', name: L('Backend API', 'बैकएंड API'), status: s.api?.status, detail: `${L('Uptime', 'अपटाइम')} ${s.api?.uptimeSeconds ?? 0}s`, icon: Cpu },
    { key: 'db', name: L('PostgreSQL Database', 'PostgreSQL डेटाबेस'), status: s.database?.status, detail: L('Live SELECT 1 verified', 'लाइव SELECT 1 सत्यापित'), icon: Database },
    { key: 'web', name: L('Frontend Web', 'फ्रंटएंड वेब'), status: s.frontend?.status, detail: s.frontend?.origin, icon: CheckCircle2 },
    { key: 'wh', name: L('Payment Webhooks', 'पेमेंट वेबहुक'), status: s.razorpay?.webhookSecretConfigured ? 'VERIFIED' : 'SECRET_PENDING', detail: `${health.webhooks?.totalProcessed ?? 0} ${L('processed', 'प्रोसेस्ड')} / ${health.webhooks?.totalRejected ?? 0} ${L('rejected', 'अस्वीकृत')}`, icon: ShieldCheck },
    { key: 'jobs', name: L('Background Jobs (24h)', 'बैकग्राउंड जॉब (24 घंटे)'), status: (health.jobs24h?.failed ?? 0) === 0 ? 'HEALTHY' : 'ATTENTION', detail: `${health.jobs24h?.success ?? 0} ${L('ok', 'सफल')} / ${health.jobs24h?.failed ?? 0} ${L('failed', 'असफल')}`, icon: Clock },
    { key: 'ai', name: L('AI Services', 'AI सेवाएं'), status: s.aiService?.status, detail: s.aiService?.llmConfigured ? L('LLM active', 'LLM सक्रिय') : L('Deterministic DB fallback', 'डेटाबेस फ़ॉलबैक सक्रिय'), icon: Bot },
    { key: 'email', name: L('Email Notifications', 'ईमेल सूचनाएं'), status: s.email?.status, detail: L('Auth & verification flow', 'प्रमाणीकरण और सत्यापन प्रवाह'), icon: UserCheck },
    { key: 'wa', name: L('Meta WhatsApp Cloud', 'Meta WhatsApp क्लाउड'), status: s.whatsapp?.status, detail: L('Payment recovery templates', 'भुगतान रिकवरी टेम्पलेट'), icon: Sparkles },
    { key: 'storage', name: L('Object Storage', 'ऑब्जेक्ट स्टोरेज'), status: s.storage?.status, detail: L('Private authenticated downloads', 'निजी प्रमाणित डाउनलोड'), icon: Database },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-950">{L('Platform Health & Security Monitor', 'प्लेटफॉर्म हेल्थ और सुरक्षा मॉनिटर')}</h2>
          <p className="text-xs text-slate-500">{L('Sanitized operational telemetry (secrets & private credentials excluded)', 'सैनिटाइज़्ड परिचालन टेलीमेट्री (सीक्रेट और निजी क्रेडेंशियल बाहर रखे गए)')}</p>
        </div>
        <button
          type="button"
          onClick={() => onRefresh()}
          className="sg-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" /> {L('Re-check', 'पुनः जांचें')}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {tiles.map((t) => {
          const Icon = t.icon;
          const ok = ['HEALTHY', 'CONFIGURED', 'VERIFIED', 'LIVE_LLM', 'S3_CONFIGURED'].includes(String(t.status));
          return (
            <div key={t.key} className="sg-card rounded-2xl border border-slate-200/90 bg-white p-4 space-y-1.5 text-xs shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Icon className="h-4 w-4 text-emerald-600" /> {t.name}
                </span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                  {t.status}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">{t.detail}</div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 space-y-3 shadow-2xs">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-600" /> {L('Security & Anomaly Events (24h)', 'सुरक्षा और विसंगति घटनाएं (24 घंटे)')}
          </h3>
          {(health.securityEvents || []).length === 0 ? (
            <p className="text-xs text-slate-500 py-4">{L('Zero suspicious logins or payment tampering events detected.', 'कोई संदिग्ध लॉगिन या भुगतान छेड़छाड़ घटना नहीं मिली।')}</p>
          ) : (
            <div className="space-y-2 text-xs">
              {health.securityEvents.map((e: any) => (
                <div key={e.id} className="rounded-xl bg-rose-50/70 border border-rose-200 px-3 py-2 flex items-center justify-between gap-2">
                  <span className="font-semibold text-rose-900">{e.action}</span>
                  <span className="text-[11px] text-rose-700">{new Date(e.createdAt).toLocaleString('en-IN')}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 space-y-3 shadow-2xs">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600" /> {L('Recent System / Delivery Errors', 'हाल की सिस्टम / डिलीवरी त्रुटियां')}
          </h3>
          {(health.recentErrors || []).length === 0 ? (
            <p className="text-xs text-slate-500 py-4">{L('No failed delivery or background errors logged.', 'कोई असफल डिलीवरी या बैकग्राउंड त्रुटि दर्ज नहीं हुई।')}</p>
          ) : (
            <div className="space-y-2 text-xs">
              {health.recentErrors.map((e: any) => (
                <div key={e.id} className="rounded-xl bg-amber-50/70 border border-amber-200 px-3 py-2">
                  <div className="font-semibold text-amber-950">{e.source}</div>
                  <div className="text-[11px] text-amber-800 mt-0.5">{e.message}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
