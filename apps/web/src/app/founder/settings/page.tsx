'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  CreditCard,
  Database,
  PlugZap,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  XCircle,
} from 'lucide-react';
import { FounderShell } from '@/components/FounderShell';
import { apiFetch, formatInr } from '@/lib/api';

type IntegrationStatus =
  | 'Connected'
  | 'Test Mode'
  | 'Not Configured'
  | 'Partially Configured'
  | 'Connection Failed'
  | 'Disabled';

interface IntegrationItem {
  key: string;
  name: string;
  status: IntegrationStatus;
  configured: boolean;
  mode: string;
  summary: string;
  missingFields: string[];
  lastCheckedAt: string;
  liveCheckPerformed: boolean;
  liveCheckOk: boolean | null;
  latencyMs?: number | null;
}

function statusBadgeStyle(status: IntegrationStatus) {
  switch (status) {
    case 'Connected':
      return { cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: CheckCircle2 };
    case 'Test Mode':
      return { cls: 'bg-teal-50 text-teal-700 border-teal-200', Icon: Clock };
    case 'Partially Configured':
      return { cls: 'bg-amber-50 text-amber-800 border-amber-200', Icon: AlertTriangle };
    case 'Connection Failed':
      return { cls: 'bg-rose-50 text-rose-700 border-rose-200', Icon: XCircle };
    default:
      return { cls: 'bg-slate-100 text-slate-700 border-slate-200', Icon: Clock };
  }
}

export default function FounderSettingsPage() {
  const [settings, setSettings] = useState<any>(null);
  const [prefs, setPrefs] = useState({
    defaultCurrency: 'INR',
    defaultTimezone: 'Asia/Kolkata',
    notifyTrialExpiring: true,
    notifyFailedPayments: true,
    notifySecurityAlerts: true,
    requireReasonForOverrides: true,
    strictWebhookSignatures: true,
  });
  const [probingAll, setProbingAll] = useState(false);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [twoFaSetup, setTwoFaSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [twoFaCode, setTwoFaCode] = useState('');
  const [twoFaEnabled, setTwoFaEnabled] = useState(false);
  const [emailMonitor, setEmailMonitor] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function setupFounder2FA() {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ secret: string; otpauthUrl: string }>('/auth/2fa/setup', {
        method: 'POST',
      });
      setTwoFaSetup(res);
    } catch (e: any) {
      setErr(e?.message || 'Failed to initiate Founder 2FA setup');
    }
  }

  async function enableFounder2FA() {
    if (!twoFaCode.trim()) return;
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ message: string }>('/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: twoFaCode.trim() }),
      });
      setTwoFaEnabled(true);
      setTwoFaSetup(null);
      setTwoFaCode('');
      setMsg(res.message || 'Founder 2FA enabled successfully.');
    } catch (e: any) {
      setErr(e?.message || 'Invalid TOTP verification code');
    }
  }

  async function loadSettings(probe = false) {
    setErr('');
    if (probe) setProbingAll(true);
    try {
      const [s, em] = await Promise.all([
        apiFetch(`/founder/settings${probe ? '?probe=true' : ''}`),
        apiFetch('/founder/email-logs?limit=15').catch(() => null),
      ]);
      setSettings(s);
      if (s?.preferences) setPrefs(s.preferences);
      setEmailMonitor(em);
    } catch (e: any) {
      setErr(e?.message || 'Could not load platform configuration');
    } finally {
      if (probe) setProbingAll(false);
    }
  }

  useEffect(() => {
    loadSettings(false);
  }, []);

  async function testSingleIntegration(key: string) {
    setTestingKey(key);
    setErr('');
    try {
      const res = await apiFetch<{ item: IntegrationItem; database: any }>(
        `/founder/integrations/${key}/test`,
        { method: 'POST' },
      );
      setSettings((prev: any) => {
        if (!prev?.integrationReport) return prev;
        return {
          ...prev,
          integrationReport: {
            ...prev.integrationReport,
            database: res.database,
            integrations: prev.integrationReport.integrations.map((it: IntegrationItem) =>
              it.key === key ? res.item : it,
            ),
          },
        };
      });
    } catch (e: any) {
      setErr(e?.message || `Live connectivity check failed for ${key}`);
    } finally {
      setTestingKey(null);
    }
  }

  async function savePreferences(e: React.FormEvent) {
    e.preventDefault();
    setSavingPrefs(true);
    setMsg('');
    setErr('');
    try {
      const res = await apiFetch<{ preferences: typeof prefs }>('/founder/settings', {
        method: 'PATCH',
        body: JSON.stringify(prefs),
      });
      if (res?.preferences) setPrefs(res.preferences);
      setMsg('Platform preferences, notification & security rules saved with audit log.');
    } catch (e: any) {
      setErr(e?.message || 'Failed to save platform preferences');
    } finally {
      setSavingPrefs(false);
    }
  }

  const report = settings?.integrationReport;
  const integrations: IntegrationItem[] = report?.integrations || [];

  return (
    <FounderShell>
      <div className="space-y-6 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-950">Platform Settings</h1>
            <p className="text-xs text-slate-500">
              Platform configuration, subscription tier rules, system preferences, notification controls, and security readiness
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {report?.database && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${
                  report.database.status === 'Connected'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                <Database className="h-3.5 w-3.5" />
                PostgreSQL {report.database.status} ({report.database.latencyMs}ms)
              </span>
            )}
            <button
              type="button"
              disabled={probingAll}
              onClick={() => loadSettings(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:brightness-105 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${probingAll ? 'animate-spin' : ''}`} />
              {probingAll ? 'Probing Connections...' : 'Test All Connections'}
            </button>
          </div>
        </div>

        {msg && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">{msg}</div>}
        {err && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">{err}</div>}

        {/* Subscription Configuration */}
        {settings?.plan && (
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 flex flex-wrap items-center justify-between gap-4 shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <CreditCard className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Subscription Configuration</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {settings.plan.name} ({settings.plan.code}) · {settings.plan.trialDays}-day free trial · Currency {settings.plan.currency}
                </p>
              </div>
            </div>
            <div className="rounded-xl bg-[#071412] px-4 py-2 text-xs font-bold text-emerald-300">
              {formatInr(settings.plan.priceInr)} / month
            </div>
          </div>
        )}

        {/* System Preferences, Notification Settings & Security Settings */}
        <form
          onSubmit={savePreferences}
          className="rounded-2xl border border-slate-200/90 bg-white p-5 space-y-5 shadow-2xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sliders className="h-4 w-4 text-emerald-700" />
                System Preferences, Notifications &amp; Security Controls
              </h2>
              <p className="text-[11px] text-slate-500">
                Persisted in PostgreSQL PlatformSetting and audited cleanly
              </p>
            </div>
            <Link
              href="/founder/audit-logs"
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Open Audit Logs →
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-xs">
            {/* System Preferences */}
            <div className="space-y-3">
              <div className="font-bold text-slate-800 uppercase tracking-wider text-[10px]">
                System Preferences
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Default Currency</label>
                <select
                  value={prefs.defaultCurrency}
                  onChange={(e) => setPrefs({ ...prefs, defaultCurrency: e.target.value })}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs"
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Platform Timezone</label>
                <select
                  value={prefs.defaultTimezone}
                  onChange={(e) => setPrefs({ ...prefs, defaultTimezone: e.target.value })}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs"
                >
                  <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                  <option value="UTC">UTC</option>
                </select>
              </div>
            </div>

            {/* Notification Settings */}
            <div className="space-y-2.5">
              <div className="font-bold text-slate-800 uppercase tracking-wider text-[10px] flex items-center gap-1">
                <Bell className="h-3 w-3 text-emerald-700" /> Notification Settings
              </div>
              <label className="flex items-center gap-2 text-slate-700 py-1">
                <input
                  type="checkbox"
                  checked={prefs.notifyTrialExpiring}
                  onChange={(e) => setPrefs({ ...prefs, notifyTrialExpiring: e.target.checked })}
                />
                Alert on expiring 10-day customer trials
              </label>
              <label className="flex items-center gap-2 text-slate-700 py-1">
                <input
                  type="checkbox"
                  checked={prefs.notifyFailedPayments}
                  onChange={(e) => setPrefs({ ...prefs, notifyFailedPayments: e.target.checked })}
                />
                Alert on failed ₹299 payment webhooks
              </label>
              <label className="flex items-center gap-2 text-slate-700 py-1">
                <input
                  type="checkbox"
                  checked={prefs.notifySecurityAlerts}
                  onChange={(e) => setPrefs({ ...prefs, notifySecurityAlerts: e.target.checked })}
                />
                Alert on security / CSRF / replay rejections
              </label>
            </div>

            {/* Security Settings */}
            <div className="space-y-2.5">
              <div className="font-bold text-slate-800 uppercase tracking-wider text-[10px] flex items-center gap-1">
                <ShieldCheck className="h-3 w-3 text-emerald-700" /> Security Settings
              </div>
              <label className="flex items-center gap-2 text-slate-700 py-1">
                <input
                  type="checkbox"
                  checked={prefs.requireReasonForOverrides}
                  onChange={(e) => setPrefs({ ...prefs, requireReasonForOverrides: e.target.checked })}
                />
                Require audit reason on manual overrides
              </label>
              <label className="flex items-center gap-2 text-slate-700 py-1">
                <input
                  type="checkbox"
                  checked={prefs.strictWebhookSignatures}
                  onChange={(e) => setPrefs({ ...prefs, strictWebhookSignatures: e.target.checked })}
                />
                Enforce HMAC signatures on Razorpay/WhatsApp webhooks
              </label>
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={savingPrefs}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-semibold text-white hover:brightness-105 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {savingPrefs ? 'Saving...' : 'Save Platform Preferences'}
            </button>
          </div>
        </form>

        {/* Founder Two-Factor Authentication (2FA) */}
        <div className="rounded-2xl border border-emerald-200/80 bg-white p-5 space-y-3 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                Founder Super Admin 2FA (TOTP Security)
              </h2>
              <p className="text-[11px] text-slate-500">
                Protect `/founder/login` with an Authenticator app (Google Authenticator / Authy / 1Password).
              </p>
            </div>
            {!twoFaSetup && (
              <button
                type="button"
                onClick={setupFounder2FA}
                className="rounded-xl border border-emerald-600 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                {twoFaEnabled ? 'Rotate 2FA Secret' : 'Configure Founder 2FA'}
              </button>
            )}
          </div>
          {twoFaSetup && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs">
              <div>
                <strong>1.</strong> Add this secret key to your authenticator app:{' '}
                <code className="rounded bg-white border border-slate-200 px-2 py-0.5 font-mono text-emerald-800">
                  {twoFaSetup.secret}
                </code>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={twoFaCode}
                  onChange={(e) => setTwoFaCode(e.target.value)}
                  placeholder="Enter 6-digit TOTP code"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={enableFounder2FA}
                  className="rounded-lg bg-emerald-600 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                >
                  Verify &amp; Enable 2FA
                </button>
                <button
                  type="button"
                  onClick={() => setTwoFaSetup(null)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-600"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Platform Configuration & Integrations */}
        {settings && (
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 space-y-4 shadow-2xs">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <PlugZap className="h-4 w-4 text-emerald-600" /> Platform Integrations &amp; Environment Readiness
              </h2>
              <p className="text-[11px] text-slate-500">
                Real environment and non-destructive health diagnostics (secrets stay masked server-side; zero fabricated status).
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 text-xs">
              {integrations.map((item) => {
                const { cls, Icon } = statusBadgeStyle(item.status);
                return (
                  <div
                    key={item.key}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">{item.name}</div>
                          <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                            mode: {item.mode}
                            {typeof item.latencyMs === 'number' ? ` · ${item.latencyMs}ms` : ''}
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cls}`}
                        >
                          <Icon className="h-3 w-3" />
                          {item.status}
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-slate-600">{item.summary}</p>
                      {item.missingFields.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {item.missingFields.map((field) => (
                            <span
                              key={field}
                              className="rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] font-mono text-slate-600"
                            >
                              {field}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-200/70">
                      <span className="text-[10px] text-slate-400">
                        {item.liveCheckPerformed
                          ? item.liveCheckOk
                            ? 'Live probe passed'
                            : 'Probe failed'
                          : 'Env verified'}
                      </span>
                      <button
                        type="button"
                        disabled={testingKey === item.key}
                        onClick={() => testSingleIntegration(item.key)}
                        className="inline-flex items-center justify-center min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        {testingKey === item.key ? 'Testing...' : 'Verify'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {emailMonitor && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Platform Transactional Email Delivery &amp; Bounce Monitor
              </h2>
              <div className="flex flex-wrap gap-2 text-[11px]">
                {Object.entries(emailMonitor.countsByStatus || {}).map(([st, cnt]: any) => (
                  <span
                    key={st}
                    className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700"
                  >
                    {st}: {cnt}
                  </span>
                ))}
              </div>
            </div>
            {(emailMonitor.logs || []).length === 0 ? (
              <p className="text-xs text-slate-500">No transactional email logs recorded yet.</p>
            ) : (
              <div className="space-y-1.5 text-xs max-h-60 overflow-y-auto">
                {emailMonitor.logs.map((log: any) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">
                        {log.template} • {log.recipientEmail}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {log.provider} • {log.bounceReason || log.lastError || log.subject}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      {log.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </FounderShell>
  );
}
