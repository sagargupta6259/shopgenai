'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Clock,
  Command,
  CornerDownLeft,
  FileBarChart2,
  Package,
  Receipt,
  Search,
  Sparkles,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { canRoleAccess, getAllSearchablePages, QUICK_ACTIONS } from '@/lib/navigation';

interface SearchResultItem {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  moduleLabel: string;
  href: string;
  badge?: string;
}

const RECENT_SEARCHES_KEY = 'shopgen_recent_searches_v1';
const SUGGESTED_TERMS = ['pos', 'low stock', 'profit', 'invoice', 'supplier', 'expense', 'customer'];

export function UniversalSearchModal() {
  const router = useRouter();
  const { user, selectedBusinessId, selectedStoreId, searchOpen, setSearchOpen } = useDashboard();
  const { lang } = useI18n();
  const hi = lang === 'hi';
  const role = user?.memberships?.[0]?.role;

  const [query, setQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [remoteGroups, setRemoteGroups] = useState<Record<string, any[]>>({});
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setRecentSearches(parsed.slice(0, 6));
        }
      } catch {
        // ignore
      }
    }
  }, []);

  // Global Cmd+K / Ctrl+K hotkey
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape' && searchOpen) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, setSearchOpen]);

  useEffect(() => {
    if (searchOpen) {
      setActiveIndex(0);
      const id = setTimeout(() => inputRef.current?.focus(), 40);
      return () => clearTimeout(id);
    } else {
      setQuery('');
      setRemoteGroups({});
    }
  }, [searchOpen]);

  // Debounced live DB search across Products, Customers, Suppliers, Invoices, Sales, Purchases, Expenses
  useEffect(() => {
    if (!searchOpen) return;
    const q = query.trim();
    if (q.length < 2) {
      setRemoteGroups({});
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const qs = new URLSearchParams({ q });
        if (selectedBusinessId) qs.set('businessId', selectedBusinessId);
        if (selectedStoreId) qs.set('storeId', selectedStoreId);
        const res = await apiFetch<{ groups: Record<string, any[]> }>(`/search?${qs.toString()}`);
        if (!cancelled) {
          setRemoteGroups(res?.groups || {});
        }
      } catch {
        if (!cancelled) setRemoteGroups({});
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, searchOpen, selectedBusinessId, selectedStoreId]);

  const allPages = useMemo(() => getAllSearchablePages(role), [role]);
  const permittedQuickActions = useMemo(
    () => QUICK_ACTIONS.filter((qa) => canRoleAccess(role, qa.roles)),
    [role],
  );

  const groupedResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    const groups: Array<{ key: string; label: string; items: SearchResultItem[] }> = [];

    if (!q) {
      groups.push({
        key: 'quick-actions',
        label: hi ? 'क्विक एक्शंस' : 'Quick Actions',
        items: permittedQuickActions.map((qa) => ({
          id: qa.id,
          group: 'Quick Actions',
          title: hi ? qa.titleHi : qa.titleEn,
          subtitle: hi ? qa.subtitleHi : qa.subtitleEn,
          moduleLabel: hi ? 'डैशबोर्ड शॉर्टकट' : 'Quick Action',
          href: qa.href,
        })),
      });
      groups.push({
        key: 'top-workspaces',
        label: hi ? 'मुख्य वर्कस्पेस' : 'Core Workspaces',
        items: allPages.slice(0, 8).map((p) => ({
          id: p.id,
          group: 'Workspaces',
          title: hi ? p.titleHi : p.titleEn,
          subtitle: hi ? p.descriptionHi : p.descriptionEn,
          moduleLabel: hi ? p.moduleHi : p.moduleEn,
          href: p.href,
        })),
      });
      return groups;
    }

    const matchedFeatures = allPages
      .filter((p) => {
        const hay = `${p.titleEn} ${p.titleHi} ${p.descriptionEn} ${p.moduleEn} ${p.keywords.join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 7)
      .map<SearchResultItem>((p) => ({
        id: p.id,
        group: 'Features & Pages',
        title: hi ? p.titleHi : p.titleEn,
        subtitle: hi ? p.descriptionHi : p.descriptionEn,
        moduleLabel: hi ? p.moduleHi : p.moduleEn,
        href: p.href,
      }));

    if (matchedFeatures.length > 0) {
      groups.push({
        key: 'features',
        label: hi ? 'फीचर्स और पेजेस' : 'Features & Pages',
        items: matchedFeatures,
      });
    }

    const matchedActions = permittedQuickActions
      .filter((qa) =>
        `${qa.titleEn} ${qa.titleHi} ${qa.subtitleEn}`.toLowerCase().includes(q),
      )
      .map<SearchResultItem>((qa) => ({
        id: qa.id,
        group: 'Quick Actions',
        title: hi ? qa.titleHi : qa.titleEn,
        subtitle: hi ? qa.subtitleHi : qa.subtitleEn,
        moduleLabel: hi ? 'क्विक एक्शन' : 'Quick Action',
        href: qa.href,
      }));

    if (matchedActions.length > 0) {
      groups.push({
        key: 'actions',
        label: hi ? 'क्विक एक्शंस' : 'Quick Actions',
        items: matchedActions,
      });
    }

    const dbCategories: Array<{ key: string; labelEn: string; labelHi: string }> = [
      { key: 'products', labelEn: 'Products', labelHi: 'प्रोडक्ट्स' },
      { key: 'sales', labelEn: 'Sales Orders', labelHi: 'सेल्स ऑर्डर्स' },
      { key: 'invoices', labelEn: 'Invoices & Recovery', labelHi: 'इनवॉइस' },
      { key: 'customers', labelEn: 'Customers', labelHi: 'ग्राहक' },
      { key: 'purchases', labelEn: 'Purchase Orders', labelHi: 'खरीद ऑर्डर्स' },
      { key: 'suppliers', labelEn: 'Suppliers', labelHi: 'सप्लायर्स' },
      { key: 'expenses', labelEn: 'Expenses & Transactions', labelHi: 'खर्चे और लेन-देन' },
    ];

    for (const cat of dbCategories) {
      const hits = remoteGroups[cat.key];
      if (Array.isArray(hits) && hits.length > 0) {
        groups.push({
          key: cat.key,
          label: hi ? cat.labelHi : cat.labelEn,
          items: hits.map((h) => ({
            id: `${cat.key}-${h.id}`,
            group: cat.labelEn,
            title: h.title,
            subtitle: h.subtitle,
            moduleLabel: h.moduleLabel,
            href: h.href,
            badge: h.badge,
          })),
        });
      }
    }

    const matchedReports = allPages
      .filter(
        (p) =>
          (p.moduleId === 'reports' || p.id.includes('report') || p.id.includes('pnl')) &&
          `${p.titleEn} ${p.keywords.join(' ')}`.toLowerCase().includes(q),
      )
      .slice(0, 4)
      .map<SearchResultItem>((p) => ({
        id: `rep-${p.id}`,
        group: 'Reports',
        title: hi ? p.titleHi : p.titleEn,
        subtitle: hi ? p.descriptionHi : p.descriptionEn,
        moduleLabel: hi ? p.moduleHi : p.moduleEn,
        href: p.href,
      }));
    if (matchedReports.length > 0 && groups[0]?.key !== 'features') {
      groups.push({
        key: 'reports',
        label: hi ? 'रिपोर्ट्स' : 'Reports',
        items: matchedReports,
      });
    }

    return groups;
  }, [query, allPages, permittedQuickActions, remoteGroups, hi]);

  const flatItems = useMemo(
    () => groupedResults.flatMap((g) => g.items),
    [groupedResults],
  );

  function saveSearchTerm(term: string) {
    const clean = term.trim();
    if (clean.length < 2) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
      if (typeof window !== 'undefined') {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      }
      return next;
    });
  }

  function navigateToResult(item: SearchResultItem) {
    if (query.trim()) saveSearchTerm(query);
    setSearchOpen(false);
    router.push(item.href);
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (flatItems.length === 0 ? 0 : (prev + 1) % flatItems.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        flatItems.length === 0 ? 0 : (prev - 1 + flatItems.length) % flatItems.length,
      );
    } else if (e.key === 'Enter' && flatItems[activeIndex]) {
      e.preventDefault();
      navigateToResult(flatItems[activeIndex]);
    }
  }

  if (!searchOpen) return null;

  let itemCursor = -1;

  const groupIcon = (key: string) => {
    switch (key) {
      case 'products':
        return <Package className="h-3.5 w-3.5 text-emerald-600" />;
      case 'sales':
        return <Receipt className="h-3.5 w-3.5 text-teal-600" />;
      case 'customers':
        return <Users className="h-3.5 w-3.5 text-cyan-600" />;
      case 'suppliers':
      case 'purchases':
        return <Truck className="h-3.5 w-3.5 text-amber-600" />;
      case 'invoices':
      case 'expenses':
        return <Wallet className="h-3.5 w-3.5 text-rose-600" />;
      case 'reports':
        return <FileBarChart2 className="h-3.5 w-3.5 text-emerald-700" />;
      default:
        return <Sparkles className="h-3.5 w-3.5 text-emerald-600" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 backdrop-blur-xs px-3 pt-12 sm:pt-20 pb-8"
      onClick={() => setSearchOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Universal Search"
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-emerald-950/15 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input */}
        <div className="flex items-center gap-2.5 border-b border-stone-200 px-4 py-3 bg-[#F7FAF8]">
          <Search className="h-4 w-4 text-emerald-700 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onInputKeyDown}
            placeholder={
              hi
                ? 'कोई भी फीचर, प्रोडक्ट, ग्राहक, इनवॉइस, सप्लायर या रिपोर्ट खोजें...'
                : 'Search any feature, product, customer, invoice, supplier, sale, or report...'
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
            onClick={() => setSearchOpen(false)}
            aria-label="Close universal search"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-stone-200/70 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Recent Searches & Smart Suggestions (when empty) */}
        {!query.trim() && (
          <div className="px-4 py-2.5 border-b border-stone-100 bg-white flex flex-wrap items-center gap-2 text-xs">
            {recentSearches.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 mr-1">
                  <Clock className="h-3 w-3" /> {hi ? 'हाल की खोज:' : 'Recent:'}
                </span>
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setQuery(term)}
                    className="rounded-full bg-stone-100 hover:bg-emerald-50 border border-stone-200 hover:border-emerald-300 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 transition"
                  >
                    {term}
                  </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-400 mr-1">
                {hi ? 'सुझाव:' : 'Try:'}
              </span>
              {SUGGESTED_TERMS.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setQuery(term)}
                  className="rounded-full bg-[var(--bg-panel)] hover:bg-[var(--accent-muted)] border border-[var(--border-color)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent-primary)] transition"
                >
                  {term}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Grouped Results */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {groupedResults.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {hi
                ? `"${query}" के लिए कोई मिलान नहीं मिला।`
                : `No matching features or records found for "${query}".`}
            </div>
          ) : (
            groupedResults.map((group) => (
              <div key={group.key}>
                <div className="px-2 pb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {groupIcon(group.key)}
                  <span>{group.label}</span>
                </div>
                <div className="space-y-1">
                  {group.items.map((item) => {
                    itemCursor += 1;
                    const idx = itemCursor;
                    const isActive = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => navigateToResult(item)}
                        className={`w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                          isActive
                            ? 'bg-emerald-50 ring-1 ring-emerald-500/40'
                            : 'hover:bg-stone-50'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 truncate">
                              {item.title}
                            </span>
                            <span className="rounded-md bg-emerald-950/5 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                              {item.moduleLabel}
                            </span>
                            {item.badge && (
                              <span className="rounded-md bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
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
                            isActive ? 'text-emerald-700' : 'text-slate-300'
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

        {/* Keyboard Footer */}
        <div className="border-t border-stone-200 bg-[#F7FAF8] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[10px]">
                ↑↓
              </kbd>
              {hi ? 'चुनें' : 'Navigate'}
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[10px] inline-flex items-center gap-0.5">
                <CornerDownLeft className="h-2.5 w-2.5" /> Enter
              </kbd>
              {hi ? 'खोलें' : 'Open'}
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[10px]">
                Esc
              </kbd>
              {hi ? 'बंद करें' : 'Close'}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-emerald-800 font-medium">
            <Command className="h-3 w-3" />K {hi ? 'हर पेज से खोजें' : 'Universal Search'}
          </span>
        </div>
      </div>
    </div>
  );
}
