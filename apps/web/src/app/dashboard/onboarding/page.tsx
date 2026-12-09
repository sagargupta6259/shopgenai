'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Circle, SkipForward, Sparkles, ArrowRight } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

const SKIPPED_KEY = 'shopgen_onboarding_skipped_v1';

export default function OnboardingPage() {
  const { user, businesses } = useDashboard();
  const { lang } = useI18n();
  const hi = lang === 'hi';

  const [skipped, setSkipped] = useState<string[]>([]);
  const [counts, setCounts] = useState({ products: 0, purchases: 0, sales: 0, whatsapp: false });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SKIPPED_KEY);
      if (saved) setSkipped(JSON.parse(saved));
    } catch {
      // ignore
    }
    Promise.allSettled([
      apiFetch('/products?limit=1'),
      apiFetch('/purchases'),
      apiFetch('/sales'),
      apiFetch('/invoices/whatsapp/status'),
    ]).then(([p, pur, s, wa]) => {
      setCounts({
        products: p.status === 'fulfilled' ? (p.value?.meta?.total ?? p.value?.data?.length ?? 0) : 0,
        purchases: pur.status === 'fulfilled' && Array.isArray(pur.value) ? pur.value.length : 0,
        sales: s.status === 'fulfilled' && Array.isArray(s.value) ? s.value.length : 0,
        whatsapp: wa.status === 'fulfilled' ? Boolean(wa.value?.configured) : false,
      });
    });
  }, []);

  function skipStep(id: string) {
    setSkipped((prev) => {
      const next = prev.includes(id) ? prev : [...prev, id];
      localStorage.setItem(SKIPPED_KEY, JSON.stringify(next));
      return next;
    });
  }

  const biz = businesses[0];
  const steps = [
    { id: 'register', title: hi ? 'खाता और ईमेल सत्यापन' : 'Account & Email Verified', done: Boolean(user?.id), href: '/dashboard/settings', optional: false },
    { id: 'business', title: hi ? 'बिज़नेस नाम, श्रेणी और पता' : 'Business Name, Category & Address', done: Boolean(biz?.name), href: '/dashboard/businesses', optional: false },
    { id: 'store', title: hi ? 'स्टोर / ब्रांच बनाएं' : 'Create Store / Branch', done: (biz?.stores?.length || 0) > 0, href: '/dashboard/stores', optional: false },
    { id: 'product', title: hi ? 'पहला प्रोडक्ट जोड़ें या CSV इम्पोर्ट करें' : 'Add First Product or CSV Import', done: counts.products > 0, href: '/dashboard/products', optional: false },
    { id: 'purchase', title: hi ? 'पहली खरीद (Purchase) दर्ज करें' : 'Record First Purchase (Stock-In)', done: counts.purchases > 0, href: '/dashboard/purchases', optional: true },
    { id: 'sale', title: hi ? 'पहली POS बिक्री (Sale) दर्ज करें' : 'Record First POS Sale', done: counts.sales > 0, href: '/dashboard/sales', optional: false },
    { id: 'advisor', title: hi ? 'AI बिज़नेस सलाहकार से सवाल पूछें' : 'Try AI Business Advisor', done: skipped.includes('advisor'), href: '/dashboard/advisor', optional: true },
    { id: 'whatsapp', title: hi ? 'वैकल्पिक: WhatsApp Business जोड़ें' : 'Optional: Connect WhatsApp Business', done: counts.whatsapp || skipped.includes('whatsapp'), href: '/dashboard/payment-recovery', optional: true },
  ];

  const completedCount = steps.filter((s) => s.done || skipped.includes(s.id)).length;
  const pct = Math.round((completedCount / steps.length) * 100);

  return (
    <div className="space-y-6">
      <PageHeader
        title={hi ? 'ShopGen AI सेटअप गाइड' : 'Shopkeeper Onboarding Guide'}
        subtitle={hi ? 'आसान चरणों में अपना स्टोर लाइव करें — वैकल्पिक चरण स्किप कर सकते हैं।' : 'Set up your store in simple steps — skip any optional step and resume anytime.'}
      />

      <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between text-sm font-bold text-slate-900">
          <span className="inline-flex items-center gap-2"><Sparkles className="h-4 w-4 text-emerald-600" /> {hi ? 'सेटअप प्रगति' : 'Setup Progress'}</span>
          <span className="text-emerald-700">{completedCount}/{steps.length} ({pct}%)</span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-stone-100 overflow-hidden">
          <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {steps.map((st, idx) => {
          const isDone = st.done || skipped.includes(st.id);
          return (
            <div key={st.id} className={`rounded-2xl border p-4 bg-white flex items-center justify-between gap-3 ${isDone ? 'border-emerald-200 bg-emerald-50/30' : 'border-stone-200'}`}>
              <div className="flex items-center gap-3 min-w-0">
                {isDone ? <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" /> : <Circle className="h-5 w-5 text-slate-300 shrink-0" />}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">{idx + 1}. {st.title}</div>
                  {st.optional && <div className="text-[11px] text-slate-500">{hi ? 'वैकल्पिक' : 'Optional'}</div>}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {st.optional && !isDone && (
                  <button type="button" onClick={() => skipStep(st.id)} className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-stone-50">
                    <SkipForward className="h-3 w-3" /> {hi ? 'स्किप' : 'Skip'}
                  </button>
                )}
                <Link href={st.href} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700">
                  {isDone ? (hi ? 'देखें' : 'Open') : (hi ? 'शुरू करें' : 'Start')} <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
