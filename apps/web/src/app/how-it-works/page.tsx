'use client';

import React from 'react';
import Link from 'next/link';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { SectionCanvasBackdrop } from '@/components/SectionCanvasBackdrop';
import { Tilt3DCard } from '@/components/Tilt3DCard';
import { useI18n } from '@/lib/i18n';

export default function HowItWorksPage() {
  const { lang, t } = useI18n();
  const hi = lang === 'hi';
  const workflow = hi
    ? [
        {
          step: 'चरण 1',
          title: 'रजिस्टर करें और 10-दिन का मुफ्त ट्रायल शुरू करें',
          desc: 'अपना खाता बनाएं, ईमेल वेरिफाई करें और हर ShopGen AI मॉड्यूल का तुरंत उपयोग शुरू करें।',
        },
        {
          step: 'चरण 2',
          title: 'बिज़नेस, स्टोर और टीम जोड़ें',
          desc: 'एक या अनेक बिज़नेस व शाखाएं बनाएं। स्टोर मैनेजर, अकाउंटेंट और स्टाफ को सख्त RBAC के साथ जोड़ें।',
        },
        {
          step: 'चरण 3',
          title: 'खरीद और POS बिलिंग दर्ज करें',
          desc: 'Weighted Average Cost (WAC) के लिए सप्लायर खरीद जोड़ें। हर POS बिक्री स्टॉक घटाती है और COGS स्नैपशॉट सेव करती है।',
        },
        {
          step: 'चरण 4',
          title: 'शुद्ध लाभ ट्रैक करें और बकाया वसूलें',
          desc: 'PDF/फ़ोटो चालान अपलोड करें और विनम्र रिमाइंडर व AI जवाब वर्गीकरण से कैशफ़्लो सुरक्षित रखें।',
        },
        {
          step: 'चरण 5',
          title: 'विज्ञापन बनाएं और AI सलाहकार से पूछें',
          desc: 'मालिक की मंज़ूरी से हिंदी/अंग्रेज़ी विज्ञापन बनाएं और डेटाबेस पर आधारित बिज़नेस सवाल पूछें।',
        },
      ]
    : [
        {
          step: 'Step 1',
          title: 'Register & Start Your 10-Day Free Trial',
          desc: 'Create your customer account, verify your email, and get instant access to every ShopGen AI module.',
        },
        {
          step: 'Step 2',
          title: 'Configure Businesses, Stores & Team',
          desc: 'Create one or multiple businesses and branches. Assign Store Managers, Accountants, and Staff with strict RBAC.',
        },
        {
          step: 'Step 3',
          title: 'Record Purchases & POS Billing',
          desc: 'Log supplier purchases to compute Weighted Average Cost (WAC). Every POS sale automatically deducts stock and saves a permanent COGS snapshot.',
        },
        {
          step: 'Step 4',
          title: 'Track Net Profit & Recover Overdue Invoices',
          desc: 'Upload PDF/photo invoices for OCR extraction, confirm details, and let polite reminders + AI reply classification protect your cashflow.',
        },
        {
          step: 'Step 5',
          title: 'Generate Ads & Ask Your AI Business Advisor',
          desc: 'Create Hindi/English ad variations with owner approval and ask natural-language profit questions backed strictly by database records.',
        },
      ];

  return (
    <div className="min-h-screen flex flex-col bg-[#f7f6f2]">
      <PublicNavbar />
      <main className="relative overflow-hidden flex-1 py-16">
        <SectionCanvasBackdrop variant="workflow" />
        <div className="relative z-10 mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <h1 className="text-4xl font-extrabold text-slate-950">{t('howItWorksHeading')}</h1>
          <p className="mt-4 text-lg text-slate-600">
            {hi
              ? 'खरीद लागत से लेकर रोज़ाना शुद्ध लाभ और पेमेंट रिकवरी तक एक स्पष्ट कार्यप्रणाली।'
              : 'A clear operational flow from purchase cost to daily net profit and payment recovery.'}
          </p>

          <div className="mt-10 space-y-6">
            {workflow.map((w) => (
              <Tilt3DCard
                key={w.step}
                maxTilt={3}
                className="rounded-2xl border border-stone-200/90 p-6 bg-white/95 backdrop-blur-sm shadow-2xs hover:border-emerald-300 hover:shadow-md transition"
              >
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  {w.step}
                </span>
                <h2 className="mt-1 text-xl font-bold text-slate-900">{w.title}</h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">{w.desc}</p>
              </Tilt3DCard>
            ))}
          </div>

          <div className="mt-10">
            <Link
              href="/register"
              className="inline-flex items-center rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-3 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 hover:brightness-105 transition"
            >
              {t('startTrial')}
            </Link>
          </div>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
