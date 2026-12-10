'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function VerifyEmailPage() {
  const { lang, setLang } = useI18n();
  const hi = lang === 'hi';
  const [mode, setMode] = useState<'otp' | 'token'>('otp');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [token, setToken] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [status, setStatus] = useState<{ ok: boolean; msg: string; readyToLogin?: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search);
      const qToken = qs.get('token');
      const qEmail = qs.get('email');
      if (qEmail) setEmail(qEmail);
      if (qToken) {
        setToken(qToken);
        setMode('token');
      }
    }
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setStatus(null);
    try {
      const res = await apiFetch('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify(
          mode === 'otp' ? { email: email.trim(), otp: otp.trim() } : { token: token.trim() },
        ),
      });
      setStatus({ ok: true, msg: res.message, readyToLogin: true });
    } catch (err: any) {
      setStatus({
        ok: false,
        msg: err.message || (hi ? 'सत्यापन विफल रहा' : 'Verification failed'),
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleResendOtp() {
    if (!email.trim()) {
      setStatus({
        ok: false,
        msg: hi ? 'OTP फिर से भेजने के लिए ईमेल दर्ज करें' : 'Enter your registered email to resend OTP',
      });
      return;
    }
    setResending(true);
    setStatus(null);
    try {
      const res = await apiFetch('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setCooldown(res.resendCooldownSeconds || 60);
      setStatus({
        ok: true,
        msg: res.message,
        readyToLogin: Boolean(res.autoVerified),
      });
    } catch (err: any) {
      setStatus({
        ok: false,
        msg: err.message || (hi ? 'OTP भेजने में त्रुटि' : 'Could not resend OTP'),
      });
      if (String(err.message || '').match(/(\d+)s/)) {
        const m = String(err.message).match(/(\d+)s/);
        if (m) setCooldown(Number(m[1]));
      }
    } finally {
      setResending(false);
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
          {hi ? 'अपना ईमेल सत्यापित करें' : 'Verify Your Email'}
        </h1>
        <p className="mt-1 text-xs text-center text-slate-500">
          {hi
            ? '10-दिन का मुफ्त ट्रायल शुरू करने के लिए 6-अंकों का OTP दर्ज करें (5 मिनट में समाप्त होता है)।'
            : 'Enter the 6-digit OTP sent to your email (expires in 5 minutes) to activate your 10-day free trial.'}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setMode('otp')}
            className={`rounded-lg py-1.5 transition ${
              mode === 'otp' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {hi ? '6-अंकों का OTP' : '6-Digit Email OTP'}
          </button>
          <button
            type="button"
            onClick={() => setMode('token')}
            className={`rounded-lg py-1.5 transition ${
              mode === 'token' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {hi ? 'वेरिफिकेशन टोकन' : 'Link Token'}
          </button>
        </div>

        {status && (
          <div
            className={`mt-4 rounded-xl border px-4 py-3 text-sm space-y-2 ${
              status.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            <p>{status.msg}</p>
            {status.readyToLogin && (
              <div>
                <Link
                  href={email ? `/login?email=${encodeURIComponent(email.trim())}` : '/login'}
                  className="inline-block rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 transition"
                >
                  {hi ? 'अभी साइन इन करें →' : 'Continue to Sign In →'}
                </Link>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === 'otp' ? (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {hi ? 'पंजीकृत ईमेल' : 'Registered Email'}
                </label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@business.in"
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {hi ? '6-अंकों का OTP कोड' : '6-Digit OTP Code'}
                </label>
                <input
                  required
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  pattern="\d{6}"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-center text-lg font-mono font-bold tracking-[0.4em] focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </>
          ) : (
            <input
              required
              type="text"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={hi ? 'वेरिफिकेशन टोकन पेस्ट करें' : 'Paste verification token'}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
            />
          )}

          <button
            disabled={loading}
            type="submit"
            className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-2.5 text-sm font-semibold text-white hover:brightness-105 disabled:opacity-60 transition"
          >
            {loading
              ? hi
                ? 'सत्यापित हो रहा है...'
                : 'Verifying...'
              : hi
                ? 'सत्यापित करें और 10-दिन का ट्रायल शुरू करें'
                : 'Verify & Activate 10-Day Trial'}
          </button>
        </form>

        {mode === 'otp' && (
          <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
            <span>{hi ? 'OTP प्राप्त नहीं हुआ?' : "Didn't receive the OTP?"}</span>
            <button
              type="button"
              disabled={resending || cooldown > 0}
              onClick={handleResendOtp}
              className="font-semibold text-emerald-700 hover:underline disabled:text-slate-400 disabled:no-underline"
            >
              {cooldown > 0
                ? `${hi ? 'फिर से भेजें' : 'Resend in'} ${cooldown}s`
                : resending
                  ? hi
                    ? 'भेजा जा रहा है...'
                    : 'Sending...'
                  : hi
                    ? 'नया OTP भेजें'
                    : 'Resend OTP'}
            </button>
          </div>
        )}

        <div className="mt-4 text-center text-sm">
          <Link
            href="/login"
            className="inline-flex items-center min-h-[38px] px-2 text-emerald-700 font-medium hover:underline"
          >
            {hi ? 'लॉगिन पर वापस जाएं' : 'Back to Login'}
          </Link>
        </div>
      </div>
    </div>
  );
}
