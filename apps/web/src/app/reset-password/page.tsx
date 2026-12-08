'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function ResetPasswordPage() {
  const { lang, setLang } = useI18n();
  const hi = lang === 'hi';
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('token');
      if (q) setToken(q);
    }
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setStatus(null);
    try {
      const res = await apiFetch('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      });
      setStatus({ ok: true, msg: res.message });
    } catch (err: any) {
      setStatus({ ok: false, msg: err.message || (hi ? 'रीसेट विफल रहा' : 'Reset failed') });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#061210] via-[#091917] to-[#050D0C] px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border border-emerald-900/50 bg-white p-8 shadow-2xl shadow-black/40">
        <div className="mb-4 flex items-center justify-between">
          <BrandLogo />
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
            className="inline-flex items-center justify-center min-h-[38px] rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-50 transition"
          >
            {lang === 'en' ? 'EN / हिंदी' : 'हिंदी / EN'}
          </button>
        </div>
        <h1 className="text-xl font-bold text-center text-slate-950">
          {hi ? 'नया पासवर्ड सेट करें' : 'Set New Password'}
        </h1>

        {status && (
          <div
            className={`mt-4 rounded-xl border px-4 py-3 text-sm ${
              status.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            {status.msg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <input
            required
            type="text"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={hi ? 'रीसेट टोकन पेस्ट करें' : 'Paste reset token'}
            className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
          />
          <input
            required
            minLength={8}
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder={hi ? 'नया पासवर्ड (कम से कम 8 अक्षर)' : 'New password (min 8 chars)'}
            className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
          />
          <button
            disabled={loading}
            type="submit"
            className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-2.5 text-sm font-semibold text-white hover:brightness-105 disabled:opacity-60 transition"
          >
            {loading ? (hi ? 'अपडेट हो रहा है...' : 'Updating...') : (hi ? 'पासवर्ड अपडेट करें' : 'Update Password')}
          </button>
        </form>

        <div className="mt-4 text-center text-sm">
          <Link href="/login" className="inline-flex items-center min-h-[38px] px-2 text-emerald-700 font-medium hover:underline">
            {hi ? 'साइन इन पर जाएं' : 'Go to Sign In'}
          </Link>
        </div>
      </div>
    </div>
  );
}
