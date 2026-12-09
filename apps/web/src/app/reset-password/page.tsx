'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function ResetPasswordPage() {
  const { lang, setLang } = useI18n();
  const hi = lang === 'hi';
  const [mode, setMode] = useState<'otp' | 'token'>('token');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const strongMix =
    newPassword.length >= 8 &&
    /[A-Z]/.test(newPassword) &&
    /[a-z]/.test(newPassword) &&
    /[0-9]/.test(newPassword) &&
    /[^A-Za-z0-9]/.test(newPassword);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search);
      const qToken = qs.get('token');
      const qEmail = qs.get('email');
      if (qEmail) setEmail(qEmail);
      if (qToken) {
        setToken(qToken);
        setMode('token');
      } else if (qEmail) {
        setMode('otp');
      }
    }
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    if (newPassword !== confirmPassword) {
      setStatus({
        ok: false,
        msg: hi ? 'नया पासवर्ड और पुष्टि पासवर्ड मेल नहीं खाते' : 'Passwords do not match',
      });
      return;
    }
    setLoading(true);
    try {
      const payload =
        mode === 'otp'
          ? { email: email.trim(), otp: otp.trim(), newPassword, confirmPassword }
          : { token: token.trim(), newPassword, confirmPassword };
      const res = await apiFetch('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setStatus({ ok: true, msg: res.message });
    } catch (err: any) {
      setStatus({
        ok: false,
        msg: err.message || (hi ? 'रीसेट विफल रहा' : 'Reset failed'),
      });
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

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setMode('otp')}
            className={`rounded-lg py-1.5 transition ${
              mode === 'otp' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {hi ? '6-अंकों का OTP' : 'Email + 6-Digit OTP'}
          </button>
          <button
            type="button"
            onClick={() => setMode('token')}
            className={`rounded-lg py-1.5 transition ${
              mode === 'token' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {hi ? 'रीसेट टोकन' : 'Reset Link Token'}
          </button>
        </div>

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

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          {mode === 'otp' ? (
            <>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={hi ? 'पंजीकृत ईमेल पता' : 'Registered email address'}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
              />
              <input
                required
                type="text"
                inputMode="numeric"
                maxLength={6}
                pattern="\d{6}"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder={hi ? '6-अंकों का रिकवरी OTP' : '6-digit recovery OTP'}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-center font-mono font-bold tracking-[0.35em] text-base focus:border-emerald-600 focus:outline-none"
              />
            </>
          ) : (
            <input
              required
              type="text"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={hi ? 'रीसेट टोकन पेस्ट करें' : 'Paste reset token'}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
            />
          )}

          <div>
            <input
              required
              minLength={8}
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={hi ? 'नया मजबूत पासवर्ड (उदा. Shop@2026)' : 'New strong password (e.g. Shop@2026)'}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
            />
            {newPassword.length > 0 && (
              <div className={`mt-1 text-[11px] ${strongMix ? 'text-emerald-700' : 'text-amber-600'}`}>
                {strongMix
                  ? '✓ Strong password (upper, lower, number & symbol)'
                  : 'Include 8+ chars, uppercase, lowercase, number & symbol'}
              </div>
            )}
          </div>

          <input
            required
            minLength={8}
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder={hi ? 'नए पासवर्ड की पुष्टि करें' : 'Confirm new password'}
            className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
          />

          <button
            disabled={loading}
            type="submit"
            className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-2.5 text-sm font-semibold text-white hover:brightness-105 disabled:opacity-60 transition"
          >
            {loading
              ? hi
                ? 'अपडेट हो रहा है...'
                : 'Updating...'
              : hi
                ? 'पासवर्ड अपडेट करें'
                : 'Update Password'}
          </button>
        </form>

        <div className="mt-4 text-center text-sm">
          <Link
            href="/login"
            className="inline-flex items-center min-h-[38px] px-2 text-emerald-700 font-medium hover:underline"
          >
            {hi ? 'लॉगिन पर वापस जाएं' : 'Back to Sign In'}
          </Link>
        </div>
      </div>
    </div>
  );
}
