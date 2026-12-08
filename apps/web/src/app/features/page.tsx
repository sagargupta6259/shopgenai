'use client';

import React from 'react';
import Link from 'next/link';
import {
  Bot,
  CreditCard,
  Megaphone,
  Package,
  Receipt,
  ShieldCheck,
  Store,
  TrendingUp,
} from 'lucide-react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { SectionCanvasBackdrop } from '@/components/SectionCanvasBackdrop';
import { Tilt3DCard } from '@/components/Tilt3DCard';
import { useI18n } from '@/lib/i18n';

export default function FeaturesPage() {
  const { lang, t } = useI18n();
  const hi = lang === 'hi';
  const modules = hi
    ? [
        {
          icon: Store,
          title: 'मल्टी-बिज़नेस और मल्टी-स्टोर मैनेजमेंट',
          points: [
            'तीन-स्तरीय संरचना: प्लेटफॉर्म → संगठन/बिज़नेस → स्टोर',
            'स्टोर के अनुसार कीमत और स्टॉक ट्रांसफर',
            'ब्रांच के अनुसार बिक्री व मुनाफ़े की तुलना',
          ],
        },
        {
          icon: TrendingUp,
          title: 'स्मार्ट प्रॉफिट ट्रैकर (WAC + COGS स्नैपशॉट)',
          points: [
            'राजस्व = कुल बिक्री − वापसी − छूट',
            'सकल लाभ = राजस्व − COGS (बिक्री के समय सेव)',
            'शुद्ध लाभ = सकल लाभ − परिचालन खर्च',
          ],
        },
        {
          icon: Receipt,
          title: 'तेज़ POS बिक्री और खरीद प्रबंधन',
          points: [
            'बारकोड व SKU सर्च के साथ तुरंत GST गणना',
            'नकद, UPI, कार्ड, बैंक ट्रांसफर और उधार बिलिंग',
            'स्वचालित इन्वेंट्री बैच और WAC लागत अपडेट',
          ],
        },
        {
          icon: CreditCard,
          title: 'AI पेमेंट रिकवरी',
          points: [
            'PDF और फ़ोटो चालान OCR, मालिक की पुष्टि के साथ',
            'विनम्र WhatsApp और ईमेल रिमाइंडर शेड्यूल',
            'AI जवाब वर्गीकरण (भुगतान वादा, विवाद, भुगतान हो चुका)',
          ],
        },
        {
          icon: Megaphone,
          title: 'AI विज्ञापन मैनेजर',
          points: [
            'हिंदी और अंग्रेज़ी में हेडलाइन, कैप्शन व CTA',
            'Meta, Instagram, Facebook और Google के लिए ऑफर',
            'प्रकाशन से पहले मालिक की सख्त मंज़ूरी व बजट सीमा',
          ],
        },
        {
          icon: Bot,
          title: 'AI बिज़नेस सलाहकार',
          points: [
            'हिंदी और अंग्रेज़ी में बिज़नेस प्रश्नोत्तर',
            'केवल रीड-ओनली SQL आंकड़े—कोई काल्पनिक नंबर नहीं',
            'प्रॉम्प्ट इंजेक्शन से सुरक्षित डेटा पाइपलाइन',
          ],
        },
        {
          icon: Package,
          title: 'इन्वेंट्री और ग्राहक इंटेलिजेंस',
          points: [
            'रीऑर्डर पॉइंट = (औसत दैनिक बिक्री × लीड दिन) + सेफ्टी स्टॉक',
            'डेड स्टॉक पहचान और बैच एक्सपायरी अलर्ट',
            'VIP व नियमित ग्राहक विभाजन और जोखिम स्कोर',
          ],
        },
        {
          icon: ShieldCheck,
          title: 'सख्त RBAC और मल्टी-टेनेंट सुरक्षा',
          points: [
            'हर टेनेंट टेबल पर PostgreSQL Row-Level Security',
            'स्टाफ खरीद लागत या मुनाफ़ा रिपोर्ट नहीं देख सकता',
            'पूर्ण वित्तीय व गतिविधि ऑडिट लॉग',
          ],
        },
      ]
    : [
    {
      icon: Store,
      title: 'Multi-Business & Multi-Store Management',
      points: [
        'Three-level hierarchy: Platform → Organization/Business → Store',
        'Store-specific product pricing and stock transfers',
        'Branch-by-branch performance & profit comparison',
      ],
    },
    {
      icon: TrendingUp,
      title: 'Smart Profit Tracker (WAC + COGS Snapshots)',
      points: [
        'Revenue = Total Sales − Returns − Discounts',
        'Gross Profit = Revenue − COGS (saved at sale time)',
        'Net Profit = Gross Profit − Operating Expenses',
      ],
    },
    {
      icon: Receipt,
      title: 'Fast POS Sales & Purchase Management',
      points: [
        'Barcode & SKU search with instant GST calculation',
        'Cash, UPI, Card, Bank Transfer, and Credit billing',
        'Automatic inventory batch & Weighted Average Cost updates',
      ],
    },
    {
      icon: CreditCard,
      title: 'AI Payment Recovery',
      points: [
        'PDF & photo invoice OCR with owner confirmation',
        'Polite due-3, due, due+3, and due+7 WhatsApp/Email reminders',
        'AI reply classification (Promise to Pay, Dispute, Already Paid)',
      ],
    },
    {
      icon: Megaphone,
      title: 'AI Advertising Manager',
      points: [
        'Hindi & English headlines, captions, and CTAs',
        'Store-localized offers for Meta, Instagram, Facebook & Google',
        'Strict owner approval & spend limits before publishing',
      ],
    },
    {
      icon: Bot,
      title: 'AI Business Advisor',
      points: [
        'Natural language business Q&A in Hindi and English',
        'Read-only tenant-scoped SQL metrics—zero hallucinated numbers',
        'Prompt-injection hardened against untrusted invoice text',
      ],
    },
    {
      icon: Package,
      title: 'Inventory & Customer Intelligence',
      points: [
        'Reorder point = (Avg Daily Sales × Lead Days) + Safety Stock',
        'Dead stock detection & batch expiry alerts',
        'VIP & repeat-buyer segmentation with late-payment risk scores',
      ],
    },
    {
      icon: ShieldCheck,
      title: 'Strict RBAC & Multi-Tenant Isolation',
      points: [
        'PostgreSQL Row-Level Security on every tenant table',
        'Staff cannot view purchase costs or profit reports',
        'Complete financial & action audit logs',
      ],
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#f7f6f2]">
      <PublicNavbar />
      <main className="relative overflow-hidden flex-1 py-16">
        <SectionCanvasBackdrop variant="network" />
        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <h1 className="text-4xl font-extrabold text-slate-950">
              {hi
                ? 'आपके बिज़नेस का हर मॉड्यूल — एक ही छत के नीचे।'
                : 'Every module your business needs—under one roof.'}
            </h1>
            <p className="mt-4 text-lg text-slate-600">
              {hi
                ? 'ShopGen AI एक ही मल्टी-स्टोर SaaS प्लेटफॉर्म में बिलिंग, इन्वेंट्री, मुनाफ़ा हिसाब, पेमेंट रिकवरी और AI ग्रोथ टूल्स जोड़ता है।'
                : 'ShopGen AI connects billing, inventory, profit accounting, payment recovery, and AI growth tools in a single multi-store SaaS platform.'}
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-2 gap-6">
            {modules.map((m) => {
              const Icon = m.icon;
              return (
                <Tilt3DCard
                  key={m.title}
                  maxTilt={4}
                  className="rounded-2xl border border-stone-200/90 bg-white/90 backdrop-blur-sm p-6 shadow-sm hover:border-emerald-300 hover:shadow-lg transition"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-emerald-100 to-teal-100 text-emerald-700 flex items-center justify-center">
                      <Icon className="h-5 w-5" />
                    </div>
                    <h2 className="text-lg font-bold text-slate-900">{m.title}</h2>
                  </div>
                  <ul className="mt-4 space-y-2 text-sm text-slate-600">
                    {m.points.map((pt) => (
                      <li key={pt} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-emerald-600 shrink-0" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </Tilt3DCard>
              );
            })}
          </div>

          <div className="mt-12 text-center">
            <Link
              href="/register"
              className="inline-flex items-center rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-8 py-3.5 text-base font-semibold text-white shadow-md shadow-emerald-600/20 hover:brightness-105 transition"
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
