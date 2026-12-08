'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function ForgotPasswordPage() {
  const { lang, setLang } = useI18n();
  const hi = lang === 'hi';
  const [email, setEmail] = useState('');
  const [result, setResult] = useState<{ msg: string; resetToken?: string } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setResult({ msg: res.message, resetToken: res.resetToken });
    } catch (err: any) {
      setError(err?.message || (hi ? 'रीसेट अनुरोध विफल रहा' : 'Could not request password reset'));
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
          {hi ? 'पासवर्ड रीसेट करें' : 'Reset your password'}
        </h1>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        {result && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-slate-800 space-y-2">
            <p>{result.msg}</p>
            {result.resetToken && (
              <div className="text-xs break-all bg-white p-2 rounded border border-emerald-100">
                Test-mode Reset Token: <strong>{result.resetToken}</strong>
              </div>
            )}
            <Link
              href={result.resetToken ? `/reset-password?token=${encodeURIComponent(result.resetToken)}` : '/reset-password'}
              className="inline-flex items-center min-h-[36px] text-xs font-semibold text-emerald-700 underline"
            >
              {hi ? 'नया पासवर्ड सेट करें →' : 'Proceed to Reset Password →'}
            </Link>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={hi ? 'पंजीकृत ईमेल पता' : 'Registered email address'}
            className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
          />
          <button
            disabled={loading}
            type="submit"
            className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:brightness-105 disabled:opacity-60 transition"
          >
            {loading ? (hi ? 'भेजा जा रहा है...' : 'Sending...') : (hi ? 'रीसेट लिंक भेजें' : 'Request Reset Link')}
          </button>
        </form>

        <div className="mt-4 text-center text-sm">
          <Link href="/login" className="inline-flex items-center min-h-[38px] px-2 text-emerald-700 font-medium hover:underline">
            {hi ? 'लॉगिन पर वापस जाएं' : 'Back to Login'}
          </Link>
        </div>
      </div>
    </div>
  );
}
