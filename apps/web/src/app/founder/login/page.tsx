'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Globe, Loader2, ShieldAlert, Terminal } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch, saveClientTokens } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function FounderLoginPage() {
  const router = useRouter();
  const { lang, setLang, L } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needs2fa, setNeeds2fa] = useState(false);
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const reason = new URLSearchParams(window.location.search).get('reason');
      if (reason === 'founder_only') {
        setError('Founder Super Admin authentication is required to access Founder Control Plane routes.');
      }
    }
    apiFetch<{ initialized: boolean }>('/auth/founder/status')
      .then((res) => setInitialized(res.initialized))
      .catch(() => setInitialized(true));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/auth/founder/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          ...(needs2fa && totpCode ? { totpCode } : {}),
        }),
      });
      saveClientTokens(res.accessToken, res.refreshToken);
      router.push('/founder/dashboard');
    } catch (err: any) {
      if (err.message?.includes('2FA')) {
        setNeeds2fa(true);
      }
      setError(err.message || 'Founder authentication failed');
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
        <div className="mb-6 flex items-center justify-between gap-2">
          <BrandLogo href="/founder/login" />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-emerald-50"
            >
              <Globe className="h-3 w-3 text-emerald-600" />
              {lang === 'en' ? 'EN / हिंदी' : 'हिंदी / EN'}
            </button>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
              <ShieldAlert className="h-3.5 w-3.5 text-emerald-600" />
              {L('FOUNDER', 'फ़ाउंडर')}
            </span>
          </div>
        </div>

        <h1 className="text-xl font-bold text-slate-950">{L('Founder Control Plane Sign In', 'फ़ाउंडर कंट्रोल प्लेन साइन इन')}</h1>
        <p className="mt-1 text-xs text-slate-500">
          {L(
            'Restricted access. Initialized exclusively via secure server environment bootstrap.',
            'सीमित पहुँच। केवल सुरक्षित सर्वर बूटस्ट्रैप द्वारा प्रारंभिकृत।',
          )}
        </p>

        {initialized === false && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-2">
            <div className="font-bold flex items-center gap-1.5 text-amber-900">
              <Terminal className="h-4 w-4" />
              {L('Founder Account Not Yet Initialized', 'फ़ाउंडर खाता अभी प्रारंभिकृत नहीं है')}
            </div>
            <p className="leading-relaxed">
              {L(
                'For security, no default Founder password exists. Run the one-time setup command on your server with your chosen email & password (min 10 chars):',
                'सुरक्षा के लिए कोई डिफ़ॉल्ट फ़ाउंडर पासवर्ड मौजूद नहीं है। अपने चुने हुए ईमेल और पासवर्ड (कम से कम 10 अक्षर) के साथ सर्वर पर एक बार सेटअप कमांड चलाएं:',
              )}
            </p>
            <pre className="rounded-lg bg-slate-950 p-2.5 text-[11px] text-emerald-300 overflow-x-auto">
{`FOUNDER_EMAIL="you@domain.com" \\
FOUNDER_PASSWORD="YourPassword!123" \\
npm run bootstrap:founder`}
            </pre>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-medium uppercase tracking-wider text-slate-600">
              {L('Founder Email', 'फ़ाउंडर ईमेल')}
            </label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 focus:border-emerald-600 focus:outline-none"
              placeholder="founder@domain.com"
            />
          </div>

          <div>
            <label className="block text-xs font-medium uppercase tracking-wider text-slate-600">
              {L('Password', 'पासवर्ड')}
            </label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 focus:border-emerald-600 focus:outline-none"
              placeholder="••••••••••••"
            />
          </div>

          {needs2fa && (
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-600">
                {L('2FA Code', '2FA कोड')}
              </label>
              <input
                required
                type="text"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 focus:border-emerald-600 focus:outline-none"
                placeholder={L('6-digit TOTP', '6-अंकीय TOTP')}
              />
            </div>
          )}

          <button
            disabled={loading}
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-105 py-3 text-sm font-semibold text-white disabled:opacity-60 transition"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {L('Authenticate as Founder', 'फ़ाउंडर के रूप में लॉग इन करें')}
          </button>
        </form>
      </motion.div>
    </div>
  );
}
