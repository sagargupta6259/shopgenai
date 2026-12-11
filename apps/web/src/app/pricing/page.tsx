'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { SectionCanvasBackdrop } from '@/components/SectionCanvasBackdrop';
import { Tilt3DCard } from '@/components/Tilt3DCard';
import { useI18n } from '@/lib/i18n';

export default function PricingPage() {
  const { lang, t } = useI18n();
  const hi = lang === 'hi';
  const included = hi
    ? [
        'सभी बिज़नेस मैनेजमेंट फीचर्स (एक ही सिंगल प्लान)',
        'मल्टी-स्टोर मैनेजमेंट और ब्रांच कंट्रोल',
        'बिक्री, POS बिलिंग और GST इनवॉइसिंग',
        'इन्वेंट्री, बैच और लो-स्टॉक अलर्ट',
        'स्मार्ट प्रॉफिट और खर्च ट्रैकर',
        'AI पेमेंट रिकवरी रिमाइंडर',
        'AI विज्ञापन और पोस्टर स्टूडियो',
        'AI बिज़नेस सलाहकार (हिंदी व अंग्रेज़ी)',
        'रिपोर्ट, एनालिटिक्स और डेटा एक्सपोर्ट',
        'ग्राहक और सप्लायर प्रबंधन (CRM)',
      ]
    : [
        'All business management features in one single plan',
        'Multi-store & multi-branch management',
        'Sales, POS billing & invoice generation',
        'Inventory, stock batches & low-stock alerts',
        'Smart Profit & Expense Tracker',
        'AI Payment Recovery & polite reminders',
        'AI Advertising & Marketing Poster Studio',
        'AI Business Advisor (English & Hindi)',
        'Reports, analytics & billing summary export',
        'Customer, supplier & staff management',
      ];

  return (
    <div className="min-h-screen flex flex-col bg-[#f7f6f2]">
      <PublicNavbar />
      <main className="relative overflow-hidden flex-1 py-16 sm:py-20">
        <SectionCanvasBackdrop variant="showcase" />
        <div className="relative z-10 mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 text-center">
          <span className="inline-block rounded-full bg-emerald-50 border border-emerald-200 px-3.5 py-1 text-xs font-semibold text-emerald-700">
            {t('pricingBadge')}
          </span>
          <h1 className="mt-4 text-3xl sm:text-5xl font-extrabold text-slate-950">
            {t('pricingHeadline')}
          </h1>
          <p className="mt-4 text-base sm:text-lg text-slate-600">
            {t('pricingSecondary')}
          </p>

          <Tilt3DCard
            maxTilt={3}
            className="mt-10 sm:mt-12 rounded-3xl border border-stone-200/90 bg-white/95 backdrop-blur-sm p-6 sm:p-12 shadow-xl text-left"
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-100 pb-8">
              <div className="space-y-1.5">
                <span className="inline-block rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  {hi ? 'सिंगल ऑल-एक्सेस सब्सक्रिप्शन प्लान' : 'Single Subscription Plan • No Hidden Charges'}
                </span>
                <h2 className="text-2xl font-bold text-slate-950">ShopGen AI All Access</h2>
                <p className="text-sm text-slate-500">
                  {hi
                    ? '10-दिन का मुफ्त ट्रायल (शुरू करने के लिए कोई अग्रिम भुगतान आवश्यक नहीं)'
                    : '10-day free trial included • No upfront payment required to start trial'}
                </p>
              </div>
              <div className="sm:text-right">
                <div className="text-4xl sm:text-5xl font-extrabold text-slate-950">
                  ₹299 <span className="text-lg font-medium text-slate-500">{t('perMonth')}</span>
                </div>
                <div className="mt-1 text-xs font-medium text-slate-500">
                  {hi ? 'INR • सभी लागू कर शामिल • कोई छुपा शुल्क नहीं' : 'INR • All applicable taxes included • No hidden charges'}
                </div>
              </div>
            </div>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {included.map((item) => (
                <div key={item} className="flex items-start gap-3 text-sm text-slate-700">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </div>
              ))}
            </div>

            <div className="mt-8 rounded-2xl border border-stone-200 bg-slate-50 p-4 space-y-2 text-xs text-slate-600">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                {hi ? 'पारदर्शी बिलिंग नियम' : 'Transparent Subscription Terms'}
              </div>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  {hi
                    ? 'केवल एक ही प्लान: ₹299 प्रति माह, 10-दिन के निःशुल्क ट्रायल के बाद। कोई सेटअप फीस या छुपा शुल्क नहीं।'
                    : 'Single plan at ₹299/month after your 10-day free trial — zero setup fees and no hidden charges.'}
                </li>
                <li>
                  {hi
                    ? 'बाहरी विज्ञापन खर्च (Meta / Google Ads) ग्राहक के अपने विज्ञापन खाते से अलग से बिल होता है।'
                    : 'External third-party ad spend (Meta / Google Ads) is billed directly by those platforms and is separate from the ₹299/month software subscription.'}
                </li>
                <li>
                  {hi
                    ? 'अधिकृत फ़ाउंडर खातों के लिए प्लेटफ़ॉर्म पर आजीवन निःशुल्क एक्सेस आरक्षित है।'
                    : 'Authorized ShopGen AI Founder accounts have lifetime free platform access.'}
                </li>
              </ul>
            </div>

            <div className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-4 pt-6 border-t border-slate-100">
              <div className="flex flex-col sm:flex-row w-full sm:w-auto gap-3">
                <Link
                  href="/register"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-7 py-3.5 text-sm sm:text-base font-semibold text-white shadow-md shadow-emerald-600/20 hover:brightness-105 transition"
                >
                  {t('startTrial')}
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/login"
                  className="w-full sm:w-auto inline-flex items-center justify-center rounded-xl border border-stone-300 bg-white px-5 py-3.5 text-sm font-semibold text-slate-800 hover:bg-stone-50 transition"
                >
                  {hi ? 'लॉगिन और सब्सक्राइब करें (₹299/माह)' : 'Sign In to Subscribe (₹299/mo)'}
                </Link>
              </div>
              <div className="text-xs text-slate-500 text-center sm:text-right space-x-3">
                <Link href="/refund-policy" className="underline hover:text-emerald-700">
                  {hi ? 'रिफंड नीति' : 'Refund Policy'}
                </Link>
                <Link href="/terms" className="underline hover:text-emerald-700">
                  {hi ? 'नियम व शर्तें' : 'Terms'}
                </Link>
              </div>
            </div>
          </Tilt3DCard>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
