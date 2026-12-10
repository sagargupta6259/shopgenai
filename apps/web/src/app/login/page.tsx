'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { ArrowRight, Loader2, Lock, Mail } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch, saveClientTokens } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function LoginPage() {
  const router = useRouter();
  const { lang, setLang, t } = useI18n();
  const hi = lang === 'hi';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needs2fa, setNeeds2fa] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const qEmail = new URLSearchParams(window.location.search).get('email');
      if (qEmail) setEmail(qEmail);
    }
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          ...(needs2fa && totpCode ? { totpCode } : {}),
        }),
      });
      saveClientTokens(res.accessToken, res.refreshToken);
      if (res.user?.activeOrganization?.id) {
        localStorage.setItem('shopgen_org_id', res.user.activeOrganization.id);
      }
      router.push('/dashboard');
    } catch (err: any) {
      if (err.message?.includes('2FA')) {
        setNeeds2fa(true);
      }
      setError(err.message || 'Login failed');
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
        <h1 className="text-2xl font-bold text-center text-slate-950">{t('welcomeBack')}</h1>
        <p className="mt-1 text-sm text-center text-slate-500">
          {t('signInSub')}
        </p>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 space-y-2">
            <p>{error}</p>
            {error.includes('/founder/login') && (
              <div>
                <Link
                  href="/founder/login"
                  className="inline-block rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition"
                >
                  {hi ? 'फ़ाउंडर लॉगिन पर जाएं →' : 'Go to Founder Login →'}
                </Link>
              </div>
            )}
            {error.toLowerCase().includes('verify your email') && (
              <div>
                <Link
                  href={email ? `/verify-email?email=${encodeURIComponent(email.trim())}` : '/verify-email'}
                  className="inline-block rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 transition"
                >
                  {hi ? 'ईमेल सत्यापित करें →' : 'Verify Email →'}
                </Link>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">{t('emailLabel')}</label>
            <div className="relative mt-1">
              <Mail className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-stone-300 pl-10 pr-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                placeholder="owner@business.in"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="block text-sm font-medium text-slate-700">{t('passwordLabel')}</label>
              <Link
                href="/forgot-password"
                className="inline-flex items-center min-h-[36px] px-1 text-xs font-medium text-emerald-700 hover:underline"
              >
                {t('forgotPassword')}
              </Link>
            </div>
            <div className="relative mt-1">
              <Lock className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-stone-300 pl-10 pr-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                placeholder="••••••••"
              />
            </div>
          </div>

          {needs2fa && (
            <div>
              <label className="block text-sm font-medium text-slate-700">
                2FA Authenticator Code
              </label>
              <input
                required
                type="text"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                placeholder="6-digit code"
              />
            </div>
          )}

          <button
            disabled={loading}
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-3 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 hover:brightness-105 disabled:opacity-60 transition"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t('signInLink')}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-stone-600">
          {t('newToShopGen')}{' '}
          <Link href="/register" className="font-semibold text-emerald-700 hover:underline">
            {t('startTrial')}
          </Link>
        </p>
        {hi ? (
          <p className="mt-2 text-center text-[11px] text-slate-400">
            2FA कोड सक्रिय होने पर लॉगिन के समय पूछा जाएगा।
          </p>
        ) : null}
      </motion.div>
    </div>
  );
}
