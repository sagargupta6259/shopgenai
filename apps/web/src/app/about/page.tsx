'use client';

import React from 'react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { SectionCanvasBackdrop } from '@/components/SectionCanvasBackdrop';
import { TeamShowcaseSection } from '@/components/TeamShowcaseSection';
import { Tilt3DCard } from '@/components/Tilt3DCard';
import { useI18n } from '@/lib/i18n';

export default function AboutPage() {
  const { lang } = useI18n();
  const hi = lang === 'hi';
  return (
    <div className="min-h-screen flex flex-col bg-[#f7f6f2]">
      <PublicNavbar />
      <main className="relative overflow-hidden flex-1 py-16">
        <SectionCanvasBackdrop variant="about" />
        <div className="pointer-events-none absolute -left-24 top-16 h-72 w-72 rounded-full bg-emerald-400/15 blur-3xl sg-aurora" />
        <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="max-w-4xl space-y-6">
            <h1 className="text-4xl font-extrabold text-slate-950">
              {hi ? 'ShopGen AI के बारे में' : 'About ShopGen AI'}
            </h1>
            <p className="text-lg text-slate-600 leading-relaxed">
              {hi
                ? 'ShopGen AI भारतीय रिटेल दुकानदारों, होलसेलरों, डिस्ट्रीब्यूटर्स, मल्टी-ब्रांच बिज़नेस और मार्केटिंग एजेंसियों के लिए बना AI बिज़नेस ऑपरेटिंग सिस्टम है।'
                : 'ShopGen AI is an AI Business Operating System built for Indian retail shop owners, wholesalers, distributors, multi-branch businesses, and marketing agencies.'}
            </p>
            <p className="text-slate-600 leading-relaxed">
              {hi
                ? 'हमारा मिशन बिल्कुल सीधा है: व्यापारियों को एक ही समझदार प्लेटफॉर्म से पूरा बिज़नेस चलाने में मदद करना — मल्टी-स्टोर मैनेजमेंट, सटीक COGS मुनाफ़ा हिसाब, विनम्र पेमेंट रिकवरी और हिंदी व अंग्रेज़ी में AI ऑटोमेशन।'
                : 'Our mission is straightforward: help business owners run their entire operation from one intelligent platform—simplifying multi-store management, protecting profit margins with deterministic COGS accounting, recovering pending payments respectfully, and automating repetitive tasks in both English and Hindi.'}
            </p>
            <Tilt3DCard maxTilt={3.5} className="rounded-2xl border border-stone-200 bg-white/95 backdrop-blur-sm p-6 shadow-sm">
              <h2 className="text-lg font-bold text-slate-900">
                {hi ? 'हमारा मुख्य वादा' : 'Our Core Promise'}
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                {hi
                  ? '“आपके हर स्टोर का मुनाफ़ा, पेमेंट और ग्रोथ एक स्क्रीन पर, AI की सलाह के साथ।”'
                  : '“Aapke har store ka profit, payment aur growth ek screen par, AI ki salah ke saath.”'}
              </p>
            </Tilt3DCard>
          </div>

          <TeamShowcaseSection variant="about" />
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
