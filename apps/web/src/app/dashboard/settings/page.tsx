'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Download, PlugZap, ShieldCheck, Trash2 } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch } from '@/lib/api';

export default function SettingsPage() {
  const { user, logout, refreshProfile } = useDashboard();
  const [qrData, setQrData] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [integrations, setIntegrations] = useState<Record<string, any> | null>(null);

  useEffect(() => {
    apiFetch<Record<string, any>>('/health/integrations')
      .then(setIntegrations)
      .catch((e: any) => setErr(e?.message || 'Could not load integration status'));
  }, []);

  async function init2fa() {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch('/auth/2fa/setup', { method: 'POST' });
      setQrData(res);
    } catch (e: any) {
      setErr(e?.message || 'Failed to initialize 2FA setup');
    }
  }

  async function enable2fa(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch('/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
      });
      setMsg(res.message);
      setQrData(null);
      setTotpCode('');
      await refreshProfile();
    } catch (e: any) {
      setErr(e?.message || 'Invalid verification code');
    }
  }

  async function exportData() {
    setErr('');
    try {
      const res = await apiFetch('/auth/privacy/export');
      const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `shopgen-ai-dpdp-export.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setErr(e?.message || 'Failed to export account data');
    }
  }

  async function deleteAccount() {
    if (!confirm('Deactivate and request deletion of your account? This logs you out immediately.')) return;
    setErr('');
    try {
      await apiFetch('/auth/privacy/delete-account', { method: 'POST' });
      await logout();
    } catch (e: any) {
      setErr(e?.message || 'Failed to request account deletion');
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Account & Security Settings"
        subtitle="Two-factor authentication, privacy controls, and DPDP data portability"
      />

      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-900">{msg}</div>}
      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-800">{err}</div>}

      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-2 text-sm">
        <h2 className="font-bold text-slate-900">Profile</h2>
        <div className="text-xs text-slate-600">Name: <strong>{user?.fullName}</strong></div>
        <div className="text-xs text-slate-600">Email: <strong>{user?.email}</strong></div>
        <div className="text-xs text-slate-600">Organization: <strong>{user?.activeOrganization?.name}</strong></div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-blue-600" /> Two-Factor Authentication (TOTP)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Status: <strong>{user?.twoFactorEnabled ? 'Enabled' : 'Not Enabled'}</strong>
            </p>
          </div>
          {!user?.twoFactorEnabled && !qrData && (
            <button type="button" onClick={init2fa} className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white">
              Setup 2FA
            </button>
          )}
        </div>

        {qrData && (
          <form onSubmit={enable2fa} className="rounded-xl bg-slate-50 p-4 space-y-3 text-xs">
            <p>Add this secret to Google Authenticator / Authy: <strong className="font-mono">{qrData.secret}</strong></p>
            <div className="flex gap-2">
              <input required value={totpCode} onChange={(e) => setTotpCode(e.target.value)} placeholder="Enter 6-digit code" className="rounded-lg border border-slate-300 px-3 py-1.5" />
              <button type="submit" className="rounded-lg bg-blue-600 px-4 py-1.5 font-semibold text-white">Verify & Enable</button>
            </div>
          </form>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-sm font-bold text-slate-900">Privacy & Compliance (India DPDP Act / GDPR)</h2>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={exportData} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <Download className="h-3.5 w-3.5" /> Export My Data (JSON)
          </button>
          <button type="button" onClick={deleteAccount} className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100">
            <Trash2 className="h-3.5 w-3.5" /> Request Account Deletion
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <PlugZap className="h-4 w-4 text-violet-600" /> External Integrations & System Status
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live server-checked configuration state (missing providers stay safely in setup-pending or fallback mode).
            </p>
          </div>
        </div>
        {!integrations ? (
          <p className="text-xs text-slate-500">Checking integration configuration...</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { title: 'AI Advisor & Ad Studio', data: integrations.ai },
              { title: 'Email Verification & Alerts', data: integrations.email },
              { title: 'Meta WhatsApp Cloud API', data: integrations.whatsapp },
              { title: 'Razorpay Billing (₹299/mo)', data: integrations.razorpay },
              { title: 'Document & Receipt Storage', data: integrations.storage },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">{item.title}</span>
                  {item.data?.status === 'Connected' || item.data?.configured ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                      <CheckCircle2 className="h-3 w-3" /> {item.data?.status || 'Connected'}
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        item.data?.status === 'Connection Failed'
                          ? 'bg-rose-100 text-rose-800'
                          : item.data?.status === 'Not Configured'
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      <Clock className="h-3 w-3" /> {item.data?.status || item.data?.mode || 'Not Configured'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600">{item.data?.message}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
