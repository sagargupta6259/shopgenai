'use client';

import React, { useState } from 'react';
import { Building2, Clock, Mail, MapPin, Phone, ShieldCheck } from 'lucide-react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { SectionCanvasBackdrop } from '@/components/SectionCanvasBackdrop';
import { apiFetch } from '@/lib/api';
import { BUSINESS_INFO } from '@/lib/business-info';
import { useI18n } from '@/lib/i18n';

export default function ContactPage() {
  const { lang, t } = useI18n();
  const hi = lang === 'hi';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg('');
    setSubmitting(true);
    try {
      await apiFetch('/public/contact', {
        method: 'POST',
        body: JSON.stringify({ name, email, message }),
      });
      setSubmitted(true);
    } catch (err: any) {
      setErrMsg(
        err?.message ||
          (hi
            ? 'संदेश भेजने में त्रुटि हुई।'
            : `Failed to send inquiry. Please email ${BUSINESS_INFO.supportEmail} directly.`),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#f7f6f2]">
      <PublicNavbar />
      <main className="relative overflow-hidden flex-1 py-14 sm:py-16">
        <SectionCanvasBackdrop variant="problems" />
        <div className="relative z-10 mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-950">
            {hi ? 'ShopGen AI से संपर्क करें' : 'Contact Us — ShopGen AI'}
          </h1>
          <p className="mt-3 text-slate-600">
            {hi
              ? 'सब्सक्रिप्शन, बिलिंग सहायता, स्टोर ऑनबोर्डिंग या किसी भी प्रश्न के लिए नीचे दिए गए आधिकारिक विवरणों पर हमसे संपर्क करें।'
              : 'Have questions about subscriptions, billing support, store onboarding, or technical assistance? Reach out through our official business channels below.'}
          </p>

          {/* Verified Business & Proprietor Identity Card */}
          <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Building2 className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-950">
                    {BUSINESS_INFO.businessName}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {BUSINESS_INFO.businessType} • {BUSINESS_INFO.businessCategory}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" />
                Udyam: {BUSINESS_INFO.udyamNumber}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {hi ? 'प्रोप्राइटर (स्वामी)' : 'Proprietor'}
                </div>
                <div className="mt-0.5 font-semibold text-slate-900">
                  {BUSINESS_INFO.proprietor}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {hi ? 'बिज़नेस मॉडल' : 'Business Model'}
                </div>
                <div className="mt-0.5 text-slate-700">
                  {BUSINESS_INFO.businessModel}
                </div>
              </div>
            </div>
          </div>

          {/* Direct Support Contact Cards */}
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <a
              href={`mailto:${BUSINESS_INFO.supportEmail}`}
              className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs hover:border-emerald-300 transition"
            >
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <Mail className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {hi ? 'बिज़नेस सपोर्ट ईमेल' : 'Business Support Email'}
                </div>
                <div className="mt-0.5 text-sm font-semibold text-slate-900 break-all">
                  {BUSINESS_INFO.supportEmail}
                </div>
              </div>
            </a>

            <a
              href={`tel:${BUSINESS_INFO.supportPhoneTel}`}
              className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs hover:border-emerald-300 transition"
            >
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <Phone className="h-5 w-5" />
              </span>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {hi ? 'ग्राहक सहायता फ़ोन' : 'Customer Support Phone'}
                </div>
                <div className="mt-0.5 text-sm font-semibold text-slate-900">
                  {BUSINESS_INFO.supportPhoneDisplay}
                </div>
              </div>
            </a>

            <div className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs sm:col-span-2">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <MapPin className="h-5 w-5" />
              </span>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {hi ? 'पंजीकृत व्यावसायिक पता' : 'Registered Business Address'}
                </div>
                <div className="mt-0.5 text-sm font-semibold text-slate-900 leading-relaxed">
                  {BUSINESS_INFO.registeredAddress}
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs sm:col-span-2">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <Clock className="h-5 w-5" />
              </span>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {hi ? 'सहायता समय' : 'Customer Support Hours'}
                </div>
                <div className="mt-0.5 text-sm font-semibold text-slate-900">
                  {BUSINESS_INFO.supportHours}
                </div>
              </div>
            </div>
          </div>

          {submitted ? (
            <div className="mt-8 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-900">
              {hi
                ? 'संपर्क करने के लिए धन्यवाद। हमारी टीम जल्द ही आपसे संपर्क करेगी।'
                : 'Thank you for reaching out. Our support team has received your inquiry and will respond shortly.'}
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="mt-8 space-y-4 rounded-2xl border border-stone-200/90 bg-white/95 backdrop-blur-sm p-6 shadow-sm"
            >
              <h2 className="text-base font-bold text-slate-900">
                {hi ? 'हमें संदेश भेजें' : 'Send Us a Support or Onboarding Message'}
              </h2>
              {errMsg && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {errMsg}
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-slate-700">{t('fullNameLabel')}</label>
                <input
                  required
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                  placeholder="Rohan Sharma"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  {hi ? 'बिज़नेस ईमेल' : 'Work Email'}
                </label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                  placeholder="rohan@business.in"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  {hi ? 'संदेश' : 'Message'}
                </label>
                <textarea
                  required
                  rows={4}
                  minLength={5}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                  placeholder={
                    hi
                      ? 'अपने स्टोर और आवश्यकताओं के बारे में बताएं...'
                      : 'Tell us about your stores, subscription query, or requirements...'
                  }
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-3 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 hover:brightness-105 disabled:opacity-60 transition"
              >
                {submitting ? (hi ? 'भेजा जा रहा है...' : 'Sending...') : hi ? 'संदेश भेजें' : 'Send Message'}
              </button>
            </form>
          )}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
