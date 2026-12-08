'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Building2,
  Clock,
  Command,
  CornerDownLeft,
  CreditCard,
  FileText,
  IndianRupee,
  Search,
  Shield,
  Store,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

interface Hit {
  id: string;
  groupKey: string;
  title: string;
  subtitle: string;
  href: string;
  badge?: string;
}

const ADMIN_PAGES = [
  {
    id: 'adm-overview',
    titleEn: 'Overview — Founder Command Center',
    titleHi: 'अवलोकन — फ़ाउंडर कमांड सेंटर',
    subtitleEn: 'KPIs, AI Super Manager, Automations Kill Switch & Approvals',
    href: '/founder/dashboard',
    keywords: ['overview', 'dashboard', 'command center', 'ai', 'approvals', 'automations'],
  },
  {
    id: 'adm-users',
    titleEn: 'Users & Trials',
    titleHi: 'यूज़र और ट्रायल',
    subtitleEn: 'All Users, Active, Trial, Expired Trials, Suspended & Account Details',
    href: '/founder/users',
    keywords: ['users', 'trials', 'expired', 'suspended', 'customers', 'extend'],
  },
  {
    id: 'adm-businesses',
    titleEn: 'Businesses & Shops',
    titleHi: 'बिज़नेस और दुकानें',
    subtitleEn: 'All Businesses, Shops/Branches, Shop Owners & Business Activity',
    href: '/founder/businesses',
    keywords: ['businesses', 'shops', 'stores', 'owners', 'branches'],
  },
  {
    id: 'adm-subs',
    titleEn: 'Subscriptions & Plans',
    titleHi: 'सब्सक्रिप्शन और प्लान',
    subtitleEn: 'Active Subscriptions, Free Trials, ₹299/mo All Access, Renewals & History',
    href: '/founder/subscriptions',
    keywords: ['subscriptions', 'plans', '299', 'all access', 'renewals', 'cancellations'],
  },
  {
    id: 'adm-revenue',
    titleEn: 'Revenue & Payments',
    titleHi: 'राजस्व और भुगतान',
    subtitleEn: 'Total Revenue, Captured/Failed/Pending Payments, Refunds & Invoices',
    href: '/founder/revenue',
    keywords: ['revenue', 'payments', 'refunds', 'failed', 'pending', 'upi', 'invoices'],
  },
  {
    id: 'adm-audit',
    titleEn: 'Audit Logs',
    titleHi: 'ऑडिट लॉग',
    subtitleEn: 'Admin Activity, User Activity, Login History & Security Events',
    href: '/founder/audit-logs',
    keywords: ['audit', 'logs', 'login', 'security', 'admin activity'],
  },
  {
    id: 'adm-settings',
    titleEn: 'Platform Settings',
    titleHi: 'प्लेटफॉर्म सेटिंग्स',
    subtitleEn: 'Integrations Health, Subscription Config, Preferences & Notifications',
    href: '/founder/settings',
    keywords: ['settings', 'integrations', 'razorpay', 'whatsapp', 'preferences', 'security'],
  },
];

const RECENT_KEY = 'shopgen_founder_recent_searches_v1';

export function FounderSearchModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { lang } = useI18n();
  const hi = lang === 'hi';

  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  const [groups, setGroups] = useState<Record<string, any[]>>({});
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(RECENT_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setRecent(parsed.slice(0, 5));
        }
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    if (open) {
      setActiveIndex(0);
      const t = setTimeout(() => inputRef.current?.focus(), 40);
      return () => clearTimeout(t);
    }
    setQuery('');
    setGroups({});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setGroups({});
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<{ groups: Record<string, any[]> }>(
          `/founder/search?q=${encodeURIComponent(q)}`,
        );
        if (!cancelled) setGroups(res?.groups || {});
      } catch {
        if (!cancelled) setGroups({});
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: Array<{ key: string; label: string; items: Hit[] }> = [];

    const matchedPages = ADMIN_PAGES.filter((p) => {
      if (!q) return true;
      return `${p.titleEn} ${p.titleHi} ${p.subtitleEn} ${p.keywords.join(' ')}`
        .toLowerCase()
        .includes(q);
    }).map<Hit>((p) => ({
      id: p.id,
      groupKey: 'pages',
      title: hi ? p.titleHi : p.titleEn,
      subtitle: p.subtitleEn,
      href: p.href,
    }));

    if (matchedPages.length > 0) {
      out.push({
        key: 'pages',
        label: hi ? 'एडमिन वर्कस्पेस' : 'Admin Workspaces',
        items: matchedPages,
      });
    }

    const dbOrder: Array<{ key: string; labelEn: string; labelHi: string }> = [
      { key: 'users', labelEn: 'Users & Email Accounts', labelHi: 'यूज़र और ईमेल' },
      { key: 'businesses', labelEn: 'Businesses', labelHi: 'बिज़नेस' },
      { key: 'stores', labelEn: 'Shops & Stores', labelHi: 'दुकानें / स्टोर्स' },
      { key: 'subscriptions', labelEn: 'Subscriptions', labelHi: 'सब्सक्रिप्शन' },
      { key: 'payments', labelEn: 'Payments & Orders', labelHi: 'पेमेंट्स' },
      { key: 'invoices', labelEn: 'Invoices', labelHi: 'इनवॉइस' },
    ];

    for (const def of dbOrder) {
      const list = groups[def.key];
      if (Array.isArray(list) && list.length > 0) {
        out.push({
          key: def.key,
          label: hi ? def.labelHi : def.labelEn,
          items: list.map((h) => ({
            id: `${def.key}-${h.id}`,
            groupKey: def.key,
            title: h.title,
            subtitle: h.subtitle,
            href: h.href,
            badge: h.badge,
          })),
        });
      }
    }

    return out;
  }, [query, groups, hi]);

  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);

  function openResult(hit: Hit) {
    const clean = query.trim();
    if (clean.length >= 2) {
      setRecent((prev) => {
        const next = [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
        if (typeof window !== 'undefined') localStorage.setItem(RECENT_KEY, JSON.stringify(next));
        return next;
      });
    }
    onClose();
    router.push(hit.href);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((p) => (flat.length === 0 ? 0 : (p + 1) % flat.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((p) => (flat.length === 0 ? 0 : (p - 1 + flat.length) % flat.length));
    } else if (e.key === 'Enter' && flat[activeIndex]) {
      e.preventDefault();
      openResult(flat[activeIndex]);
    }
  }

  if (!open) return null;

  const iconFor = (k: string) => {
    switch (k) {
      case 'users':
        return <Users className="h-3.5 w-3.5 text-emerald-600" />;
      case 'businesses':
        return <Building2 className="h-3.5 w-3.5 text-teal-600" />;
      case 'stores':
        return <Store className="h-3.5 w-3.5 text-cyan-600" />;
      case 'subscriptions':
        return <CreditCard className="h-3.5 w-3.5 text-emerald-700" />;
      case 'payments':
        return <IndianRupee className="h-3.5 w-3.5 text-amber-600" />;
      case 'invoices':
        return <FileText className="h-3.5 w-3.5 text-rose-600" />;
      default:
        return <Shield className="h-3.5 w-3.5 text-emerald-700" />;
    }
  };

  let cursor = -1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/55 backdrop-blur-xs px-3 pt-12 sm:pt-20 pb-8"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Global Admin Search"
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-emerald-950/15 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-stone-200 px-4 py-3 bg-[#F5F8F6]">
          <Search className="h-4 w-4 text-emerald-700 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              hi
                ? 'यूज़र, ईमेल, बिज़नेस, दुकान, सब्सक्रिप्शन, पेमेंट या इनवॉइस खोजें...'
                : 'Search users, emails, businesses, shops, subscriptions, payments, or invoices...'
            }
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none min-w-0"
          />
          {searching && (
            <span className="text-[11px] font-medium text-emerald-700 shrink-0">
              {hi ? 'खोज रहे हैं...' : 'Searching...'}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin search"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-stone-200/70 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!query.trim() && recent.length > 0 && (
          <div className="px-4 py-2 border-b border-stone-100 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 mr-1">
              <Clock className="h-3 w-3" /> {hi ? 'हाल की खोज:' : 'Recent:'}
            </span>
            {recent.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => setQuery(term)}
                className="rounded-full bg-stone-100 hover:bg-emerald-50 border border-stone-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-700"
              >
                {term}
              </button>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {sections.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {hi
                ? `"${query}" से मेल खाने वाला कोई प्लेटफॉर्म रिकॉर्ड या एडमिन टूल नहीं मिला।`
                : `No platform records or admin tools matched "${query}".`}
            </div>
          ) : (
            sections.map((sec) => (
              <div key={sec.key}>
                <div className="px-2 pb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {iconFor(sec.key)}
                  <span>{sec.label}</span>
                </div>
                <div className="space-y-1">
                  {sec.items.map((item) => {
                    cursor += 1;
                    const idx = cursor;
                    const active = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => openResult(item)}
                        className={`w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                          active ? 'bg-emerald-50 ring-1 ring-emerald-500/40' : 'hover:bg-stone-50'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 truncate">
                              {item.title}
                            </span>
                            {item.badge && (
                              <span className="rounded bg-emerald-950/5 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                {item.badge}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {item.subtitle}
                          </div>
                        </div>
                        <ArrowRight
                          className={`h-3.5 w-3.5 shrink-0 ${
                            active ? 'text-emerald-700' : 'text-slate-300'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="border-t border-stone-200 bg-[#F5F8F6] px-4 py-2 flex items-center justify-between text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[10px]">
                ↑↓
              </kbd>
              {hi ? 'नेविगेट' : 'Navigate'}
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[10px] inline-flex items-center gap-0.5">
                <CornerDownLeft className="h-2.5 w-2.5" /> Enter
              </kbd>
              {hi ? 'खोलें' : 'Open'}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-emerald-800 font-semibold">
            <Command className="h-3 w-3" />K {hi ? 'ग्लोबल एडमिन खोज' : 'Global Admin Search'}
          </span>
        </div>
      </div>
    </div>
  );
}
