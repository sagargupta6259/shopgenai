'use client';

import React from 'react';
import Link from 'next/link';
import { CheckCircle2, ArrowRight } from 'lucide-react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { SectionCanvasBackdrop } from '@/components/SectionCanvasBackdrop';
import { Tilt3DCard } from '@/components/Tilt3DCard';
import { useI18n } from '@/lib/i18n';

export default function PricingPage() {
  const { lang, t } = useI18n();
  const hi = lang === 'hi';
  const included = hi
    ? [
        'सभी बिज़नेस मैनेजमेंट फीचर्स',
        'मल्टी-स्टोर मैनेजमेंट',
        'बिक्री और बिलिंग (POS)',
        'इन्वेंट्री मैनेजमेंट',
        'स्मार्ट प्रॉफिट ट्रैकर',
        'AI पेमेंट रिकवरी',
        'AI विज्ञापन मैनेजर',
        'AI बिज़नेस सलाहकार',
        'रिपोर्ट और एनालिटिक्स',
        'ग्राहक प्रबंधन (CRM)',
      ]
    : [
        'All business management features',
        'Multi-store management',
        'Sales and billing',
        'Inventory management',
        'Smart Profit Tracker',
        'AI Payment Recovery',
        'AI Advertising Manager',
        'AI Business Advisor',
        'Reports and analytics',
        'Customer management',
      ];

  return (
    <div className="min-h-screen flex flex-col bg-[#f7f6f2]">
      <PublicNavbar />
      <main className="relative overflow-hidden flex-1 py-20">
        <SectionCanvasBackdrop variant="showcase" />
        <div className="relative z-10 mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 text-center">
          <span className="inline-block rounded-full bg-emerald-50 border border-emerald-200 px-3.5 py-1 text-xs font-semibold text-emerald-700">
            {t('pricingBadge')}
          </span>
          <h1 className="mt-4 text-4xl sm:text-5xl font-extrabold text-slate-950">
            {t('pricingHeadline')}
          </h1>
          <p className="mt-4 text-lg text-slate-600">
            {t('pricingSecondary')}
          </p>

          <Tilt3DCard
            maxTilt={3}
            className="mt-12 rounded-3xl border border-stone-200/90 bg-white/95 backdrop-blur-sm p-8 sm:p-12 shadow-xl text-left"
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-100 pb-8">
              <div>
                <h2 className="text-2xl font-bold text-slate-950">{t('pricingBadge')}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {t('pricingTrialNote')}
                </p>
              </div>
              <div className="text-5xl font-extrabold text-slate-950">
                ₹299 <span className="text-lg font-medium text-slate-500">{t('perMonth')}</span>
              </div>
            </div>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {included.map((item) => (
                <div key={item} className="flex items-center gap-3 text-sm text-slate-700">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                  <span>{item}</span>
                </div>
              ))}
            </div>

            <div className="mt-10 flex flex-col sm:flex-row items-center justify-between gap-4 pt-6 border-t border-slate-100">
              <Link
                href="/register"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-8 py-4 text-base font-semibold text-white shadow-md shadow-emerald-600/20 hover:brightness-105 transition"
              >
                {t('startTrial')}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <p className="text-xs text-slate-500">
                {t('razorpayNote')}
              </p>
            </div>
          </Tilt3DCard>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
