'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Download, Mail, PlugZap, ShieldCheck, Trash2 } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch } from '@/lib/api';

export default function SettingsPage() {
  const { user, logout, refreshProfile } = useDashboard();
  const [qrData, setQrData] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  React.useEffect(() => {
    if (user?.id && typeof window !== 'undefined') {
      setAvatarUrl(localStorage.getItem(`shopgen_avatar_${user.id}`));
    }
  }, [user?.id]);

  function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !user?.id) return;
    if (file.size > 10 * 1024 * 1024) {
      setErr('Profile photo must be under 10 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const max = 256;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        localStorage.setItem(`shopgen_avatar_${user.id}`, dataUrl);
        setAvatarUrl(dataUrl);
        window.dispatchEvent(new Event('shopgen-avatar-updated'));
        setMsg('Profile photo updated.');
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  }

  function handleRemoveAvatar() {
    if (!user?.id) return;
    localStorage.removeItem(`shopgen_avatar_${user.id}`);
    setAvatarUrl(null);
    window.dispatchEvent(new Event('shopgen-avatar-updated'));
    setMsg('Profile photo removed.');
  }
  const [integrations, setIntegrations] = useState<Record<string, any> | null>(null);
  const [emailDomain, setEmailDomain] = useState<any>(null);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [replyToInput, setReplyToInput] = useState('');
  const [customDomainInput, setCustomDomainInput] = useState('');
  const [fromNameInput, setFromNameInput] = useState('');

  useEffect(() => {
    apiFetch<Record<string, any>>('/health/integrations')
      .then(setIntegrations)
      .catch((e: any) => setErr(e?.message || 'Could not load integration status'));

    apiFetch<any>('/email/domain-settings')
      .then((d) => {
        setEmailDomain(d);
        setReplyToInput(d?.replyTo || '');
        setCustomDomainInput(d?.customDomain || '');
        setFromNameInput(d?.customFromName || '');
      })
      .catch(() => undefined);

    apiFetch<any[]>('/email/logs?limit=15')
      .then((rows) => setEmailLogs(Array.isArray(rows) ? rows : []))
      .catch(() => undefined);
  }, []);

  async function saveEmailDomainSettings(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const updated = await apiFetch<any>('/email/domain-settings', {
        method: 'PATCH',
        body: JSON.stringify({
          replyTo: replyToInput || undefined,
          customDomain: customDomainInput || undefined,
          customFromName: fromNameInput || undefined,
        }),
      });
      setEmailDomain(updated);
      setMsg('Business email domain & reply-to preferences saved.');
    } catch (e: any) {
      setErr(e?.message || 'Could not save email settings');
    }
  }

  async function sendTestEmail() {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<any>('/email/test', { method: 'POST', body: JSON.stringify({}) });
      setMsg(
        res.sent
          ? `Test email sent via ${res.provider}.`
          : `Test email logged (${res.status}): ${res.error || 'Email provider credentials pending.'}`,
      );
      const rows = await apiFetch<any[]>('/email/logs?limit=15').catch(() => []);
      setEmailLogs(Array.isArray(rows) ? rows : []);
    } catch (e: any) {
      setErr(e?.message || 'Test email failed');
    }
  }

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

      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4 text-sm">
        <h2 className="font-bold text-slate-900">Profile</h2>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#DCBE7A]/50 bg-[#3B352D] text-lg font-bold text-[#DCBE7A]">
            {avatarUrl ? (
              <img src={avatarUrl} alt={user?.fullName || 'Profile'} className="h-full w-full object-cover" />
            ) : (
              (user?.fullName || 'S').charAt(0).toUpperCase()
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="cursor-pointer rounded-lg border border-[#DCBE7A]/50 bg-[#DCBE7A] px-3 py-1.5 text-xs font-semibold text-[#101B2B] hover:bg-[#E8CC91]">
              Upload Photo
              <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
            </label>
            {avatarUrl && (
              <button
                type="button"
                onClick={handleRemoveAvatar}
                className="rounded-lg border border-[#304159] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:text-[#EF4444]"
              >
                Remove
              </button>
            )}
          </div>
        </div>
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

      {/* Business Email Domain, Reply-To & Delivery Logs */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="w-5 h-5 text-emerald-700" />
            <div>
              <h2 className="font-bold text-slate-900">Transactional Email &amp; Custom Domain</h2>
              <p className="text-xs text-slate-500">
                Configure Reply-To address, custom sender name/domain, and inspect delivery logs.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={sendTestEmail}
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            Send Test Email
          </button>
        </div>

        <form onSubmit={saveEmailDomainSettings} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="text-slate-600 font-semibold">Sender Name</label>
            <input
              value={fromNameInput}
              onChange={(e) => setFromNameInput(e.target.value)}
              placeholder="Your Business Name"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="text-slate-600 font-semibold">Reply-To Email</label>
            <input
              type="email"
              value={replyToInput}
              onChange={(e) => setReplyToInput(e.target.value)}
              placeholder="billing@yourshop.in"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="text-slate-600 font-semibold">Custom Domain (optional)</label>
            <input
              value={customDomainInput}
              onChange={(e) => setCustomDomainInput(e.target.value)}
              placeholder="mail.yourshop.in"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="sm:col-span-3 flex items-center justify-between pt-1">
            <span className="text-[11px] text-slate-500">
              Platform Transport: <strong>{emailDomain?.platformProvider || 'checking…'}</strong>
              {emailDomain?.verifiedSender ? ` (${emailDomain.verifiedSender})` : ''}
            </span>
            <button
              type="submit"
              className="rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800"
            >
              Save Email Settings
            </button>
          </div>
        </form>

        {emailLogs.length > 0 && (
          <div className="border-t border-slate-100 pt-3 space-y-2 text-xs">
            <div className="font-bold text-slate-700">Recent Email Delivery Logs</div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {emailLogs.map((l) => (
                <div
                  key={l.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">
                      {l.template} → {l.recipientEmail}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {l.provider} • {l.lastError || l.subject}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      l.status === 'DELIVERED' || l.status === 'SENT'
                        ? 'bg-emerald-100 text-emerald-800'
                        : l.status === 'BOUNCED' || l.status === 'FAILED'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {l.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
