'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, Loader2 } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function RegisterPage() {
  const { lang, setLang, t } = useI18n();
  const hi = lang === 'hi';
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [verificationState, setVerificationState] = useState<{
    message: string;
    email: string;
    autoVerified?: boolean;
  } | null>(null);

  const hasMinLen = password.length >= 8;
  const hasMix = /[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError(hi ? 'पासवर्ड और कन्फर्म पासवर्ड मेल नहीं खाते' : 'Password and confirm password do not match');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          businessName: businessName || undefined,
          email,
          phone: phone || undefined,
          password,
          confirmPassword,
          preferredLang: lang,
        }),
      });
      setVerificationState({
        message: res.message,
        email,
        autoVerified: Boolean(res.autoVerified),
      });
    } catch (err: any) {
      setError(err.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#061210] via-[#091917] to-[#050D0C] px-4 py-12">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md rounded-3xl border border-emerald-900/50 bg-white p-8 shadow-2xl shadow-black/40"
      >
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

        <h1 className="text-2xl font-bold text-center text-slate-950">
          {t('createAccountTitle')}
        </h1>
        <p className="mt-1 text-sm text-center text-slate-500">
          {t('createAccountSub')}
        </p>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        {verificationState ? (
          <div className="mt-6 space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              <p className="text-sm text-slate-800">{verificationState.message}</p>
            </div>
            <div className="text-center text-xs text-stone-600">
              {verificationState.autoVerified ? (
                <Link
                  href={`/login?email=${encodeURIComponent(verificationState.email)}`}
                  className="inline-block rounded-lg bg-emerald-600 px-4 py-2 text-white font-semibold hover:bg-emerald-700 transition"
                >
                  {hi ? 'अभी साइन इन करें →' : 'Sign In to Your Workspace →'}
                </Link>
              ) : (
                <Link
                  href={`/verify-email?email=${encodeURIComponent(verificationState.email)}`}
                  className="inline-block rounded-lg bg-emerald-600 px-4 py-2 text-white font-semibold hover:bg-emerald-700 transition"
                >
                  {hi ? '6-अंकों के OTP से ईमेल सत्यापित करें →' : 'Verify with 6-Digit Email OTP →'}
                </Link>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleRegister} className="mt-6 space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700">{t('fullNameLabel')}</label>
              <input
                required
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                placeholder="Sagar Gupta"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {t('businessNameLabel')} <span className="text-slate-400">{t('optionalLabel')}</span>
              </label>
              <input
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                placeholder="Gupta Retail Enterprises"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">{t('emailLabel')}</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                placeholder="owner@business.in"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {t('phoneLabel')} <span className="text-slate-400">{t('optionalLabel')}</span>
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                placeholder="+91 98765 43210"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {t('passwordLabel')} <span className="text-slate-400">{hi ? '(कम से कम 8 अक्षर)' : '(min 8 chars)'}</span>
              </label>
              <input
                required
                minLength={8}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                placeholder={hi ? 'मजबूत पासवर्ड बनाएं' : 'Create a strong password (Abc@1234)'}
              />
              {password.length > 0 && (
                <div className="mt-1 flex gap-3 text-[11px]">
                  <span className={hasMinLen ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                    ✓ 8+ chars
                  </span>
                  <span className={hasMix ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                    ✓ Upper, lower, number &amp; symbol
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {hi ? 'पासवर्ड की पुष्टि करें' : 'Confirm Password'}
              </label>
              <input
                required
                minLength={8}
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                placeholder={hi ? 'पासवर्ड दोबारा दर्ज करें' : 'Re-enter password'}
              />
            </div>

            <button
              disabled={loading}
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-3 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 hover:brightness-105 disabled:opacity-60 transition"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t('startTrial')}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-sm text-stone-600">
          {t('alreadyHaveAccount')}{' '}
          <Link href="/login" className="font-semibold text-emerald-700 hover:underline">
            {t('signInLink')}
          </Link>
        </p>
      </motion.div>
    </div>
  );
}
