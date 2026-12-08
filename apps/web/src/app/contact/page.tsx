'use client';

import React, { useState } from 'react';
import { Mail, MapPin } from 'lucide-react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { SectionCanvasBackdrop } from '@/components/SectionCanvasBackdrop';
import { Tilt3DCard } from '@/components/Tilt3DCard';
import { useI18n } from '@/lib/i18n';

export default function ContactPage() {
  const { lang, t } = useI18n();
  const hi = lang === 'hi';
  const [submitted, setSubmitted] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-[#f7f6f2]">
      <PublicNavbar />
      <main className="relative overflow-hidden flex-1 py-16">
        <SectionCanvasBackdrop variant="problems" />
        <div className="relative z-10 mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <h1 className="text-4xl font-extrabold text-slate-950">
            {hi ? 'ShopGen AI से संपर्क करें' : 'Contact ShopGen AI'}
          </h1>
          <p className="mt-3 text-slate-600">
            {hi
              ? 'अपने स्टोर शुरू करने, एजेंसी एक्सेस या पायलट टेस्टिंग से जुड़े सवालों के लिए हमें संदेश भेजें या सीधे संपर्क करें।'
              : 'Have questions about onboarding your stores, agency access, or pilot testing? Send us a message or reach out directly.'}
          </p>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <a
              href="mailto:shopgenai31@gmail.com"
              className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs hover:border-emerald-300 transition"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <Mail className="h-5 w-5" />
              </span>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Email</div>
                <div className="text-sm font-semibold text-slate-900">shopgenai31@gmail.com</div>
              </div>
            </a>
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <MapPin className="h-5 w-5" />
              </span>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Location</div>
                <div className="text-sm font-semibold text-slate-900">Koderma, Jharkhand, India</div>
              </div>
            </div>
          </div>

          {submitted ? (
            <div className="mt-8 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-900">
              {hi
                ? 'संपर्क करने के लिए धन्यवाद। हमारी टीम जल्द ही आपसे संपर्क करेगी।'
                : 'Thank you for reaching out. Our onboarding team will respond to your inquiry shortly.'}
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSubmitted(true);
              }}
              className="mt-8 space-y-4 rounded-2xl border border-stone-200/90 bg-white/95 backdrop-blur-sm p-6 shadow-sm"
            >
              <div>
                <label className="block text-sm font-medium text-slate-700">{t('fullNameLabel')}</label>
                <input
                  required
                  type="text"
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
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                  placeholder={hi ? 'अपने स्टोर और आवश्यकताओं के बारे में बताएं...' : 'Tell us about your stores and requirements...'}
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-3 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 hover:brightness-105 transition"
              >
                {hi ? 'संदेश भेजें' : 'Send Message'}
              </button>
            </form>
          )}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
