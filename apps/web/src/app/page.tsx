'use client';

import React, { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { motion } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowRight,
  BarChart3,
  Bot,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Layers,
  Megaphone,
  Package,
  Receipt,
  ShieldCheck,
  Store,
  TrendingUp,
} from 'lucide-react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { SectionCanvasBackdrop } from '@/components/SectionCanvasBackdrop';
import { TeamShowcaseSection } from '@/components/TeamShowcaseSection';
import { Tilt3DCard } from '@/components/Tilt3DCard';
import { useI18n } from '@/lib/i18n';

const HeroAiCoreScene = dynamic(
  () => import('@/components/HeroAiCoreScene').then((m) => m.HeroAiCoreScene),
  { ssr: false },
);

const fadeUp = {
  initial: { opacity: 0, y: 18 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true },
  transition: { duration: 0.45 },
};

export default function HomePage() {
  const { lang, t } = useI18n();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const hi = lang === 'hi';

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    gsap.registerPlugin(ScrollTrigger);
    const ctx = gsap.context(() => {
      gsap.from('.hero-reveal', {
        y: 22,
        duration: 0.65,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform',
      });

      gsap.utils.toArray<HTMLElement>('.gsap-stagger-section').forEach((sec) => {
        const items = sec.querySelectorAll('.gsap-stagger-item');
        if (!items.length) return;
        gsap.from(items, {
          y: 26,
          duration: 0.55,
          stagger: 0.07,
          ease: 'power2.out',
          clearProps: 'transform',
          scrollTrigger: {
            trigger: sec,
            start: 'top 90%',
            once: true,
          },
        });
      });

      gsap.to('.showcase-parallax', {
        y: -14,
        ease: 'none',
        scrollTrigger: {
          trigger: '.showcase-parallax',
          start: 'top bottom',
          end: 'bottom top',
          scrub: 0.6,
        },
      });
    }, pageRef);

    return () => ctx.revert();
  }, []);

  const problems = hi
    ? [
        {
          problem: 'नोटबुक और Excel में मुनाफ़े का सिर्फ अंदाज़ा',
          solution: 'Weighted Average Cost स्नैपशॉट से रोज़ाना, प्रोडक्ट-वाइज़ और स्टोर-वाइज़ सटीक मुनाफ़ा।',
        },
        {
          problem: 'ग्राहकों से देरी से भुगतान और फॉलो-अप की झंझट',
          solution: 'OCR चालान अपलोड, ऑटोमैटिक ड्यू-डेट रिमाइंडर और AI जवाब वर्गीकरण।',
        },
        {
          problem: 'कई स्टोर ब्रांचों पर कोई रियल-टाइम नज़र नहीं',
          solution: 'लाइव ब्रांच तुलना और रोल-आधारित एक्सेस (RBAC) के साथ मल्टी-स्टोर डैशबोर्ड।',
        },
        {
          problem: 'बिखरी विज्ञापन एजेंसियां और अलग इन्वेंट्री',
          solution: 'हिंदी और अंग्रेज़ी में AI विज्ञापन क्रिएटिव, खर्च से पहले मालिक की मंज़ूरी के साथ।',
        },
      ]
    : [
        {
          problem: 'Profit guesswork in notebooks & Excel',
          solution: 'Automatic daily, product-wise & store-wise profit using Weighted Average Cost snapshots.',
        },
        {
          problem: 'Delayed customer payments & awkward follow-ups',
          solution: 'OCR invoice capture, automated due-date reminders & AI reply classification.',
        },
        {
          problem: 'Zero visibility across multiple store branches',
          solution: 'Unified multi-business & multi-store dashboard with real-time branch comparison and RBAC.',
        },
        {
          problem: 'Scattered ad agencies & disconnected inventory',
          solution: 'AI Ad Creative Generator in Hindi & English with strict owner approval before spend.',
        },
      ];

  const features = [
    {
      icon: TrendingUp,
      title: hi ? 'स्मार्ट प्रॉफिट ट्रैकर' : 'Smart Profit Tracker',
      desc: hi
        ? 'बिक्री के समय COGS स्नैपशॉट लॉक होता है ताकि पुराना मुनाफ़ा 100% सटीक रहे।'
        : 'Deterministic COGS snapshots at sale time so historical profit stays 100% accurate.',
    },
    {
      icon: Store,
      title: hi ? 'मल्टी-स्टोर मैनेजमेंट' : 'Multi-Store Management',
      desc: hi
        ? 'कई बिज़नेस, शाखाएं, स्टोर के हिसाब से कीमतें और स्टाफ अनुमतियां कंट्रोल करें।'
        : 'Control multiple businesses, branches, store-specific prices, and staff permissions.',
    },
    {
      icon: Receipt,
      title: hi ? 'तेज़ POS बिलिंग और खरीद' : 'Fast POS Billing & Purchases',
      desc: hi
        ? 'बारकोड सर्च, GST गणना, PDF रसीदें और तुरंत स्टॉक अपडेट।'
        : 'Barcode search, GST/tax calculation, PDF receipts, and real-time stock deductions.',
    },
    {
      icon: CreditCard,
      title: hi ? 'AI पेमेंट रिकवरी' : 'AI Payment Recovery',
      desc: hi
        ? 'PDF/फ़ोटो बिल अपलोड करें, ड्यू डेट निकालें, विनम्र रिमाइंडर भेजें और वादे ट्रैक करें।'
        : 'Upload PDF/photo invoices, extract due dates, send polite reminders, and track promises.',
    },
    {
      icon: Megaphone,
      title: hi ? 'AI विज्ञापन मैनेजर' : 'AI Advertising Manager',
      desc: hi
        ? 'Meta, Instagram, Facebook और Google के लिए हिंदी व अंग्रेज़ी विज्ञापन बनाएं।'
        : 'Generate localized Hindi & English ad variations for Meta, Instagram, Facebook & Google.',
    },
    {
      icon: Bot,
      title: hi ? 'AI बिज़नेस सलाहकार' : 'AI Business Advisor',
      desc: hi
        ? 'हिंदी या अंग्रेज़ी में पूछें "आज कितना मुनाफ़ा हुआ?" — सीधे असली SQL डेटा से जवाब पाएं।'
        : 'Ask "How much profit did I make today?" in English or Hindi—backed strictly by SQL data.',
    },
    {
      icon: Package,
      title: hi ? 'स्मार्ट इन्वेंट्री' : 'Intelligent Inventory',
      desc: hi
        ? 'बैच एक्सपायरी अलर्ट, स्टोर ट्रांसफर, डेड स्टॉक पहचान और रीऑर्डर सुझाव।'
        : 'Batch expiry alerts, inter-store transfers, dead stock detection & reorder suggestions.',
    },
    {
      icon: ShieldCheck,
      title: hi ? 'एंटरप्राइज़ डेटा सुरक्षा' : 'Enterprise Tenant Isolation',
      desc: hi
        ? 'PostgreSQL Row-Level Security, Argon2id सुरक्षा, ऑडिट लॉग और रोल-आधारित एक्सेस।'
        : 'PostgreSQL Row-Level Security, Argon2id auth, audit trails, and role-based access.',
    },
  ];

  const steps = hi
    ? [
        {
          num: '01',
          title: 'खाता बनाएं और 10 दिन ट्रायल शुरू करें',
          desc: '60 सेकंड में साइन अप करें और तुरंत All Access मुफ्त ट्रायल पाएं।',
        },
        {
          num: '02',
          title: 'स्टोर, प्रोडक्ट और सप्लायर जोड़ें',
          desc: 'शाखाएं जोड़ें, CSV या बारकोड से प्रोडक्ट डालें और स्टाफ को जोड़ें।',
        },
        {
          num: '03',
          title: 'खरीद और POS बिक्री दर्ज करें',
          desc: 'ShopGen AI अपने आप COGS लॉक करके लाइव मुनाफ़ा और स्टॉक अपडेट करता है।',
        },
        {
          num: '04',
          title: 'रिकवरी, विज्ञापन और AI सुझाव पाएं',
          desc: 'बकाया वसूली करें, विज्ञापन बनाएं और कभी भी AI सलाहकार से पूछें।',
        },
      ]
    : [
        {
          num: '01',
          title: 'Create Account & Verify Email',
          desc: 'Sign up in 60 seconds and immediately unlock your 10-day All Access free trial.',
        },
        {
          num: '02',
          title: 'Add Stores, Products & Suppliers',
          desc: 'Set up your branches, import products via CSV or barcode, and invite your team.',
        },
        {
          num: '03',
          title: 'Record Purchases & POS Sales',
          desc: 'ShopGen AI locks COGS snapshots automatically and updates your live profit & stock.',
        },
        {
          num: '04',
          title: 'Automate Recovery, Ads & Insights',
          desc: 'Recover overdue payments, craft ad creatives, and ask the AI Advisor anytime.',
        },
      ];

  const faqs = hi
    ? [
        {
          q: '₹299/माह ShopGen AI All Access प्लान में क्या-क्या शामिल है?',
          a: 'सभी फीचर्स शामिल हैं: मल्टी-बिज़नेस व मल्टी-स्टोर, POS बिलिंग, इन्वेंट्री, स्मार्ट प्रॉफिट ट्रैकर, AI पेमेंट रिकवरी, AI विज्ञापन, AI बिज़नेस सलाहकार, ग्राहक/सप्लायर और टीम RBAC।',
        },
        {
          q: '10 दिन का मुफ्त ट्रायल कैसे काम करता है?',
          a: 'ईमेल वेरिफाई करते ही 10 दिन का All Access ट्रायल अपने आप शुरू हो जाता है। आपकी मंज़ूरी के बिना कोई चार्ज नहीं काटा जाता।',
        },
        {
          q: 'क्या मेरा स्टाफ खरीद मूल्य और मुनाफ़ा देख सकता है?',
          a: 'नहीं। रोल-आधारित एक्सेस कंट्रोल (RBAC) खरीद लागत और मुनाफ़ा रिपोर्ट केवल मालिक, एडमिन और अकाउंटेंट को ही दिखाता है।',
        },
        {
          q: 'क्या AI बिज़नेस सलाहकार कभी आंकड़ों का अंदाज़ा लगाता है?',
          a: 'बिल्कुल नहीं। सभी वित्तीय आंकड़े बैकएंड SQL और सटीक पैसे (paise) गणना से आते हैं। AI केवल प्रमाणित नंबर समझाता है।',
        },
      ]
    : [
        {
          q: 'What is included in the ₹299/month ShopGen AI All Access plan?',
          a: 'Every single feature: multi-business and multi-store management, POS sales & billing, inventory & batch tracking, Smart Profit Tracker, AI Payment Recovery, AI Advertising Manager, AI Business Advisor, customer & supplier management, and team RBAC.',
        },
        {
          q: 'How does the 10-day free trial work?',
          a: 'After verifying your email, your 10-day All Access trial activates automatically with full feature access. We never auto-charge without your explicit consent.',
        },
        {
          q: 'Can my staff see purchase costs and profit margins?',
          a: 'No. Role-Based Access Control (RBAC) restricts purchase costs and profit reports to Business Owners, Admins, and Accountants—never Staff.',
        },
        {
          q: 'Does the AI Business Advisor ever guess financial numbers?',
          a: 'Never. All financial metrics are computed deterministically via backend SQL & integer paise math. The AI Advisor only explains verified numbers.',
        },
      ];

  return (
    <div ref={pageRef} className="min-h-screen flex flex-col bg-white">
      <PublicNavbar />

      <main className="flex-1">
        {/* Interactive 3D WebGL Emerald-Noir Hero */}
        <section className="relative overflow-hidden border-b border-emerald-950/70 bg-gradient-to-b from-[#040D0B] via-[#071815] to-[#061210] text-white pt-16 pb-20 sm:pt-24 sm:pb-28">
          <HeroAiCoreScene />

          <div className="pointer-events-none absolute inset-x-0 -top-40 z-0 flex justify-center overflow-hidden blur-3xl">
            <div className="sg-aurora h-96 w-[48rem] rounded-full bg-gradient-to-r from-emerald-500/25 via-teal-400/20 to-amber-400/15" />
          </div>
          <div className="pointer-events-none absolute -right-24 top-20 z-0 h-80 w-80 rounded-full bg-emerald-400/10 blur-3xl sg-float-slow" />

          <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 text-center">
            <div className="mx-auto max-w-3xl">
              <span className="hero-reveal inline-flex items-center gap-2 rounded-full border border-emerald-400/35 bg-emerald-500/15 backdrop-blur-md px-3.5 py-1 text-xs font-semibold text-emerald-200 mb-6 shadow-sm shadow-emerald-950/50">
                <Layers className="h-3.5 w-3.5 text-emerald-300" />
                {t('heroBadge')}
              </span>

              <h1 className="hero-reveal text-4xl font-extrabold tracking-tight text-white sm:text-6xl leading-[1.08] drop-shadow-[0_4px_24px_rgba(0,0,0,0.45)]">
                {t('heroHeadline')}
              </h1>

              <p className="hero-reveal mt-6 text-lg text-slate-200/95 sm:text-xl leading-relaxed">
                {t('heroSubheading')}
              </p>

              <div className="hero-reveal mt-9 flex flex-col sm:flex-row items-center justify-center gap-4">
                <Link
                  href="/register"
                  className="sg-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 via-teal-400 to-emerald-300 px-7 py-3.5 text-base font-bold text-slate-950 shadow-xl shadow-emerald-500/25 hover:brightness-105 hover:-translate-y-0.5 transition-all"
                >
                  {t('startTrial')}
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/features"
                  className="sg-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-[#0B1F1B]/80 backdrop-blur-md px-7 py-3.5 text-base font-semibold text-emerald-100 hover:bg-[#122D27] hover:border-emerald-400/70 transition-all"
                >
                  {t('exploreFeatures')}
                </Link>
              </div>

              <p className="hero-reveal mt-4 text-xs text-slate-300/85">
                {t('heroFootnote')}
              </p>
            </div>

            {/* Layered 3D Product Showcase Workspace Preview */}
            <div className="showcase-parallax mt-14 mx-auto max-w-5xl">
              <Tilt3DCard
                maxTilt={3.5}
                dark
                className="rounded-2xl border border-emerald-500/35 bg-[#0A1A17]/80 backdrop-blur-xl p-2 shadow-[0_28px_70px_-15px_rgba(0,0,0,0.65)] ring-1 ring-white/10"
              >
                <div className="rounded-xl border border-emerald-900/70 bg-[#071412] text-white overflow-hidden">
                <div className="flex items-center justify-between border-b border-emerald-950/90 px-4 py-2.5 text-xs text-slate-400">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                    <span className="ml-2 font-medium text-emerald-100">
                      {hi ? 'ShopGen AI कार्यक्षेत्र' : 'ShopGen AI Workspace'}
                    </span>
                  </div>
                  <span className="rounded-md border border-emerald-800/60 bg-emerald-950/60 px-2.5 py-0.5 text-[11px] text-emerald-300">
                    {hi ? 'उदाहरण झलक • सभी स्टोर (INR ₹)' : 'Illustrative Sample • All Stores (INR ₹)'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 bg-[#f7f6f2] text-slate-900">
                  <div className="hidden md:block md:col-span-3 bg-[#071412] border-r border-emerald-950 text-slate-300 p-4 space-y-1 text-left text-xs">
                    <div className="text-white font-bold mb-3 flex items-center gap-2 px-2">
                      <BarChart3 className="h-4 w-4 text-emerald-400" /> {hi ? 'बिज़नेस OS' : 'Business OS'}
                    </div>
                    {[
                      t('navOverview'),
                      hi ? 'बिज़नेस और स्टोर' : 'Businesses & Stores',
                      hi ? 'प्रोडक्ट और इन्वेंट्री' : 'Products & Inventory',
                      hi ? 'बिक्री और बिलिंग (POS)' : 'Sales & Billing (POS)',
                      t('navProfitTracker'),
                      t('navPaymentRecovery'),
                      t('navAdvertising'),
                      t('navAdvisor'),
                    ].map((item, i) => (
                      <div
                        key={item}
                        className={`rounded-lg px-2.5 py-1.5 font-medium ${
                          i === 0
                            ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35'
                            : 'text-slate-400'
                        }`}
                      >
                        {item}
                      </div>
                    ))}
                  </div>

                  <div className="md:col-span-9 p-5 text-left space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {[
                        { label: t('kpiTotalRevenue'), val: '₹1,48,250', badge: '+14.2%', accent: 'text-teal-700' },
                        { label: t('kpiNetProfit'), val: '₹31,420', badge: hi ? '21.2% मार्जिन' : '21.2% margin', accent: 'text-emerald-700' },
                        { label: hi ? 'AI रिकवरी' : 'AI Recovered', val: '₹42,000', badge: hi ? '11 चालान' : '11 invoices', accent: 'text-amber-700' },
                        { label: t('kpiLowStock'), val: hi ? '4 आइटम' : '4 Items', badge: hi ? 'रीऑर्डर तैयार' : 'Reorder ready', accent: 'text-rose-700' },
                      ].map((card) => (
                        <div
                          key={card.label}
                          className="rounded-xl border border-stone-200/90 bg-white p-3.5 shadow-2xs"
                        >
                          <div className="text-[11px] font-medium text-stone-500">
                            {card.label}
                          </div>
                          <div className="mt-1 text-base font-extrabold text-slate-950 tabular-nums">
                            {card.val}
                          </div>
                          <div className={`mt-0.5 text-[10px] font-semibold ${card.accent}`}>
                            {card.badge}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="rounded-xl border border-stone-200/90 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                          <Bot className="h-3.5 w-3.5" /> {t('navAdvisor')} (English / हिंदी)
                        </div>
                        <p className="text-xs text-stone-600">
                          {hi
                            ? '“आज सबसे ज़्यादा मुनाफ़ा मेन स्टोर ने दिया: COGS और खर्च के बाद ₹18,450 शुद्ध लाभ।”'
                            : '“Aaj sabse zyada profit Main Store ne diya: ₹18,450 net profit after COGS & expenses.”'}
                        </p>
                      </div>
                      <Link
                        href="/register"
                        className="sg-btn shrink-0 rounded-xl bg-[#071412] px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-950 transition"
                      >
                        {t('tryWorkspace')}
                      </Link>
                    </div>
                  </div>
                </div>
                </div>
              </Tilt3DCard>
            </div>
          </div>
        </section>

        {/* Meet the Team Behind ShopGen AI — Directly Below Hero */}
        <TeamShowcaseSection variant="home" />

        {/* Problems We Solve — Animated Embers + Network Drift */}
        <section className="gsap-stagger-section relative overflow-hidden py-20 bg-[#f7f6f2]">
          <SectionCanvasBackdrop variant="problems" />
          <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <motion.div {...fadeUp} className="max-w-2xl">
              <h2 className="text-3xl font-bold tracking-tight text-slate-950">
                {t('problemsHeading')}
              </h2>
              <p className="mt-3 text-stone-600">
                {t('problemsSub')}
              </p>
            </motion.div>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-6">
              {problems.map((item) => (
                <Tilt3DCard
                  key={item.problem}
                  maxTilt={4.5}
                  className="gsap-stagger-item rounded-2xl border border-stone-200/90 bg-white/90 backdrop-blur-sm p-6 shadow-sm hover:border-emerald-300 hover:shadow-lg transition"
                >
                  <div className="text-xs font-semibold uppercase tracking-wider text-rose-600">
                    {t('problemLabel')}
                  </div>
                  <h3 className="mt-1 text-lg font-bold text-slate-900">{item.problem}</h3>
                  <div className="mt-4 text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    {t('solutionLabel')}
                  </div>
                  <p className="mt-1 text-sm text-stone-600">{item.solution}</p>
                </Tilt3DCard>
              ))}
            </div>
          </div>
        </section>

        {/* Core Features — Live Neural Network Backdrop + 3D Feature Cards */}
        <section className="gsap-stagger-section relative overflow-hidden py-20 bg-white border-y border-stone-200/80">
          <SectionCanvasBackdrop variant="network" />
          <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <motion.div {...fadeUp} className="text-center max-w-2xl mx-auto">
              <h2 className="text-3xl font-bold tracking-tight text-slate-950">
                {t('featuresHeading')}
              </h2>
              <p className="mt-3 text-stone-600">
                {t('featuresSub')}
              </p>
            </motion.div>

            <div className="mt-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {features.map((f) => {
                const Icon = f.icon;
                return (
                  <Tilt3DCard
                    key={f.title}
                    maxTilt={5.5}
                    className="gsap-stagger-item rounded-2xl border border-stone-200/90 bg-[#f7f6f2]/75 backdrop-blur-sm p-6 shadow-2xs hover:bg-white hover:shadow-lg hover:border-emerald-300 transition"
                  >
                    <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-emerald-100 to-teal-100 text-emerald-700 flex items-center justify-center shadow-2xs">
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="mt-4 text-base font-bold text-slate-900">{f.title}</h3>
                    <p className="mt-2 text-sm text-stone-600 leading-relaxed">{f.desc}</p>
                  </Tilt3DCard>
                );
              })}
            </div>
          </div>
        </section>

        {/* How It Works — Travelling Energy Beam & Workflow Nodes */}
        <section className="gsap-stagger-section relative overflow-hidden py-20 bg-[#f7f6f2]">
          <SectionCanvasBackdrop variant="workflow" />
          <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <motion.div {...fadeUp} className="max-w-2xl">
              <h2 className="text-3xl font-bold tracking-tight text-slate-950">
                {t('howItWorksHeading')}
              </h2>
              <p className="mt-3 text-stone-600">
                {t('howItWorksSub')}
              </p>
            </motion.div>

            <div className="relative mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              <div
                aria-hidden="true"
                className="hidden lg:block pointer-events-none absolute top-9 left-8 right-8 h-0.5 bg-gradient-to-r from-emerald-300/60 via-teal-400/70 to-emerald-500/60"
              />
              {steps.map((s) => (
                <Tilt3DCard
                  key={s.num}
                  maxTilt={4.5}
                  className="gsap-stagger-item rounded-2xl border border-stone-200/90 p-6 bg-white/95 backdrop-blur-sm shadow-2xs hover:border-emerald-300 hover:shadow-lg transition"
                >
                  <span className="relative z-10 inline-flex items-center justify-center rounded-lg bg-emerald-50 border border-emerald-200/70 px-2.5 py-1 text-xs font-bold text-emerald-700 shadow-2xs">
                    {s.num}
                  </span>
                  <h3 className="mt-3 text-base font-bold text-slate-900">{s.title}</h3>
                  <p className="mt-2 text-sm text-stone-600">{s.desc}</p>
                </Tilt3DCard>
              ))}
            </div>
          </div>
        </section>

        {/* Single Plan Pricing — Flowing Energy Waves & Glassmorphic Monolith */}
        <section className="gsap-stagger-section relative overflow-hidden py-20 bg-gradient-to-b from-[#071412] via-[#061210] to-[#050D0C] text-white">
          <SectionCanvasBackdrop variant="showcase" dark />
          <div className="pointer-events-none absolute inset-x-0 top-12 z-0 flex justify-center blur-3xl">
            <div className="sg-aurora h-72 w-[36rem] rounded-full bg-gradient-to-r from-emerald-500/15 via-teal-400/15 to-amber-300/10" />
          </div>
          <div className="relative z-10 mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 text-center">
            <motion.div {...fadeUp}>
              <span className="inline-block rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-1 text-xs font-semibold text-emerald-300">
                {t('pricingBadge')}
              </span>
              <h2 className="mt-4 text-3xl sm:text-4xl font-bold tracking-tight">
                {t('pricingHeadline')}
              </h2>
              <p className="mt-3 text-slate-300">{t('pricingSecondary')}</p>
            </motion.div>

            <Tilt3DCard
              maxTilt={3}
              dark
              className="gsap-stagger-item mt-10 rounded-3xl border border-emerald-500/30 bg-[#0B1B18]/85 backdrop-blur-xl p-8 sm:p-10 text-left shadow-[0_24px_70px_-12px_rgba(0,0,0,0.65)]"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-emerald-950 pb-6">
                <div>
                  <h3 className="text-xl font-bold text-white">{t('pricingBadge')}</h3>
                  <p className="text-sm text-slate-400 mt-1">
                    {t('pricingTrialNote')}
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <div className="text-4xl font-extrabold text-white">
                    ₹299 <span className="text-base font-normal text-slate-400">{t('perMonth')}</span>
                  </div>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-slate-200">
                {(hi
                  ? [
                      'सभी बिज़नेस मैनेजमेंट फीचर्स',
                      'मल्टी-स्टोर मैनेजमेंट',
                      'बिक्री और बिलिंग (POS)',
                      'इन्वेंट्री और बैच मैनेजमेंट',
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
                    ]
                ).map((feat) => (
                  <div key={feat} className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span>{feat}</span>
                  </div>
                ))}
              </div>

              <div className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-4">
                <Link
                  href="/register"
                  className="sg-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 px-8 py-3.5 text-base font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:brightness-105 hover:-translate-y-0.5 transition-all"
                >
                  {t('startTrial')}
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <span className="text-xs text-slate-400">
                  {t('razorpayNote')}
                </span>
              </div>
            </Tilt3DCard>
          </div>
        </section>

        {/* FAQ */}
        <section className="relative overflow-hidden py-20 bg-white">
          <SectionCanvasBackdrop variant="about" />
          <div className="relative z-10 mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
            <h2 className="text-3xl font-bold text-center text-slate-950">
              {t('faqHeading')}
            </h2>
            <div className="mt-10 space-y-3">
              {faqs.map((faq, idx) => (
                <div
                  key={faq.q}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                    className="w-full flex items-center justify-between px-5 py-4 text-left text-sm font-semibold text-slate-900 hover:bg-slate-50"
                  >
                    <span>{faq.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 text-slate-500 transition-transform ${
                        openFaq === idx ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {openFaq === idx && (
                    <div className="px-5 pb-4 text-sm text-slate-600 leading-relaxed">
                      {faq.a}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
