'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
  Bell,
  Building2,
  CheckCheck,
  ChevronDown,
  CreditCard,
  FileSearch,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { FounderSearchModal } from './FounderSearchModal';
import { PREMIUM_EASE } from './MotionPrimitives';
import { apiFetch, clearClientTokens } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

interface NavGroup {
  id: string;
  labelEn: string;
  labelHi: string;
  items: Array<{
    href: string;
    labelEn: string;
    labelHi: string;
    icon: any;
  }>;
}

const FOUNDER_NAV_GROUPS: NavGroup[] = [
  {
    id: 'main',
    labelEn: 'MAIN',
    labelHi: 'मुख्य',
    items: [
      { href: '/founder/dashboard', labelEn: 'Overview', labelHi: 'अवलोकन', icon: LayoutDashboard },
    ],
  },
  {
    id: 'platform',
    labelEn: 'PLATFORM MANAGEMENT',
    labelHi: 'प्लेटफॉर्म प्रबंधन',
    items: [
      { href: '/founder/users', labelEn: 'Users & Trials', labelHi: 'यूज़र और ट्रायल', icon: Users },
      { href: '/founder/businesses', labelEn: 'Businesses & Shops', labelHi: 'बिज़नेस और दुकानें', icon: Building2 },
      { href: '/founder/subscriptions', labelEn: 'Subscriptions & Plans', labelHi: 'सब्सक्रिप्शन व प्लान', icon: CreditCard },
    ],
  },
  {
    id: 'financial',
    labelEn: 'FINANCIAL CONTROL',
    labelHi: 'वित्तीय नियंत्रण',
    items: [
      { href: '/founder/revenue', labelEn: 'Revenue & Payments', labelHi: 'राजस्व और भुगतान', icon: BarChart3 },
    ],
  },
  {
    id: 'system',
    labelEn: 'SYSTEM CONTROL',
    labelHi: 'सिस्टम नियंत्रण',
    items: [
      { href: '/founder/audit-logs', labelEn: 'Audit Logs', labelHi: 'ऑडिट लॉग', icon: FileSearch },
      { href: '/founder/settings', labelEn: 'Platform Settings', labelHi: 'प्लेटफॉर्म सेटिंग्स', icon: Settings },
    ],
  },
];

export function FounderShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { lang, setLang, t } = useI18n();
  const hi = lang === 'hi';

  const [founder, setFounder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  async function loadNotifications() {
    try {
      const res = await apiFetch<{ unreadCount: number; items: any[] }>('/founder/notifications');
      setNotifications(res.items || []);
      setUnreadCount(res.unreadCount || 0);
    } catch {
      // ignore transient error
    }
  }

  useEffect(() => {
    apiFetch('/auth/me')
      .then((me) => {
        if (me.globalRole !== 'FOUNDER_SUPER_ADMIN') {
          router.replace('/dashboard');
          return;
        }
        setFounder(me);
        loadNotifications();
      })
      .catch((err: any) => {
        const status = Number(err?.status || 0);
        if (status === 401 || status === 403 || status === 404 || status === 0) {
          clearClientTokens();
          router.replace('/founder/login');
        }
      })
      .finally(() => setLoading(false));
  }, [router]);

  // Global Cmd+K / Ctrl+K + Esc hotkeys across every Founder page
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setMobileOpen(false);
        setNotifOpen(false);
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function handleLogout() {
    try {
      await apiFetch('/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    } catch {
      // ignore
    }
    clearClientTokens();
    router.push('/founder/login');
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#EAF0EC] text-slate-900">
        <div className="space-y-3 text-center">
          <div className="h-9 w-9 mx-auto animate-spin rounded-full border-4 border-emerald-600 border-t-transparent" />
          <div className="text-sm font-medium text-slate-600">
            {hi ? 'फ़ाउंडर सुपर एडमिन सत्र जांचा जा रहा है...' : 'Verifying Founder Super Admin session...'}
          </div>
        </div>
      </div>
    );
  }

  const toggleGroup = (id: string) =>
    setCollapsedGroups((prev) => ({ ...prev, [id]: !prev[id] }));

  const currentNavItem = FOUNDER_NAV_GROUPS.flatMap((g) => g.items).find((i) => i.href === pathname);

  const renderGroups = (isMobile: boolean) => (
    <div className="space-y-3.5">
      {FOUNDER_NAV_GROUPS.map((group) => {
        const isCollapsed = Boolean(collapsedGroups[group.id]);
        return (
          <div key={group.id}>
            <button
              type="button"
              onClick={() => toggleGroup(group.id)}
              aria-expanded={!isCollapsed}
              className="w-full flex items-center justify-between px-2.5 mb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-500/75 hover:text-emerald-300 transition"
            >
              <span>{hi ? group.labelHi : group.labelEn}</span>
              <ChevronDown
                className={`h-3 w-3 transition-transform ${isCollapsed ? '-rotate-90' : 'rotate-0'}`}
              />
            </button>
            {!isCollapsed && (
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => isMobile && setMobileOpen(false)}
                      className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                        isMobile ? 'min-h-[42px]' : ''
                      } ${
                        active
                          ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
                          : 'text-slate-400 hover:bg-[#0D211E] hover:text-white'
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-400'}`} />
                      <span className="truncate">{hi ? item.labelHi : item.labelEn}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#EAF0EC] text-slate-900">
      <FounderSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />

      {/* Compact Dark Forest-Obsidian Founder Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#071412] text-slate-300 border-r border-emerald-950/70 shadow-xl z-30">
        {/* Compact Brand Header + Inline Super Admin Pill */}
        <div className="flex h-14 items-center justify-between gap-2 px-3.5 border-b border-emerald-950/70 shrink-0">
          <BrandLogo dark compact href="/founder/dashboard" />
          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 border border-emerald-400/25 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300 shrink-0">
            <ShieldCheck className="h-2.5 w-2.5" /> {hi ? 'एडमिन' : 'Admin'}
          </span>
        </div>

        {/* Sidebar Search Trigger */}
        <div className="px-3 pt-3 pb-1 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="w-full flex items-center justify-between rounded-xl border border-emerald-900/70 bg-[#0B1D1A] px-3 py-1.5 text-xs text-slate-300 hover:border-emerald-500/50 hover:text-white transition"
          >
            <span className="flex items-center gap-2 truncate text-[11px] text-slate-400">
              <Search className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>{hi ? 'प्लेटफॉर्म खोजें...' : 'Admin search...'}</span>
            </span>
            <kbd className="rounded bg-emerald-950 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
              ⌘K
            </kbd>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3" aria-label="Founder navigation">
          {renderGroups(false)}
        </nav>

        {/* Bottom Founder Account Section */}
        <div className="border-t border-emerald-950/70 p-3 space-y-2.5 bg-[#050E0C]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-full bg-gradient-to-br from-emerald-500 to-teal-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
              {founder?.fullName?.slice(0, 2).toUpperCase() || 'FS'}
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="text-xs font-semibold text-white truncate">{founder?.fullName}</div>
              <div className="text-[10px] text-slate-400 truncate">{founder?.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-emerald-900/60 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-rose-500/15 hover:border-rose-500/30 hover:text-rose-300 transition"
          >
            <LogOut className="h-3.5 w-3.5" /> {t('signOut')}
          </button>
        </div>
      </aside>

      {/* Responsive Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ duration: 0.22, ease: PREMIUM_EASE }}
              className="relative w-72 max-w-[85vw] bg-[#071412] text-slate-300 z-10 flex flex-col border-r border-emerald-950/70"
            >
              <div className="flex h-14 items-center justify-between px-4 border-b border-emerald-950/70">
                <BrandLogo dark compact href="/founder/dashboard" />
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close menu"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-emerald-950"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="px-3 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    setSearchOpen(true);
                  }}
                  className="w-full flex items-center gap-2 rounded-xl border border-emerald-900/70 bg-[#0B1D1A] px-3 py-2.5 text-xs font-medium text-slate-200"
                >
                  <Search className="h-4 w-4 text-emerald-400" />
                  <span>{hi ? 'ग्लोबल एडमिन खोज...' : 'Global admin search...'}</span>
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto p-3">{renderGroups(true)}</nav>
              <div className="border-t border-emerald-950/70 p-3 space-y-2 bg-[#050E0C]">
                <div className="text-xs px-1">
                  <div className="font-semibold text-white truncate">{founder?.fullName}</div>
                  <div className="text-[11px] text-slate-400 truncate">{founder?.email}</div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2 rounded-xl px-3 py-2.5 min-h-[44px] text-xs font-medium text-rose-400 hover:bg-rose-500/15"
                >
                  <LogOut className="h-4 w-4" /> {t('signOut')}
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Compact Professional Sticky Header */}
        <header className="sticky top-0 z-30 h-14 border-b border-emerald-950/10 bg-[#F5F8F6]/95 backdrop-blur-md px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-700 hover:bg-emerald-50 shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>

            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 truncate shrink-0">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
              <span>
                {currentNavItem
                  ? hi
                    ? currentNavItem.labelHi
                    : currentNavItem.labelEn
                  : hi
                    ? 'फ़ाउंडर कंट्रोल सेंटर'
                    : 'Founder Control Center'}
              </span>
            </span>

            {/* Global Admin Search Bar */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Open global admin search"
              className="flex items-center justify-between gap-2 flex-1 max-w-md rounded-xl border border-stone-200 bg-white px-3 py-1.5 min-h-[34px] text-xs text-slate-500 hover:border-emerald-400 hover:text-slate-800 transition min-w-0"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                <span className="truncate">
                  {hi
                    ? 'यूज़र, बिज़नेस, पेमेंट, इनवॉइस खोजें... (⌘K)'
                    : 'Search users, shops, subscriptions, payments... (Ctrl+K)'}
                </span>
              </span>
              <kbd className="hidden sm:inline-block rounded border border-stone-200 bg-stone-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 shrink-0">
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 text-xs text-slate-600 shrink-0">
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 transition"
              aria-label="Switch language"
            >
              <Globe className="h-3.5 w-3.5 text-emerald-600" />
              <span className="hidden sm:inline">{lang === 'en' ? 'EN / हिंदी' : 'हिंदी / EN'}</span>
              <span className="sm:hidden">{lang.toUpperCase()}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen(!notifOpen)}
                aria-label="Founder notifications"
                className="relative min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-emerald-50"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={{ duration: 0.16, ease: PREMIUM_EASE }}
                    className="absolute right-0 mt-2 w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-emerald-950/10 bg-white p-3 shadow-xl z-50 origin-top-right"
                  >
                    <div className="flex items-center justify-between px-2 pb-2 border-b border-slate-100">
                      <span className="text-xs font-bold text-slate-900">
                        {hi ? `प्लेटफॉर्म अलर्ट (${unreadCount})` : `Platform Alerts (${unreadCount})`}
                      </span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch('/founder/notifications/read-all', { method: 'PATCH' });
                            setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
                            setUnreadCount(0);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
                        >
                          <CheckCheck className="h-3.5 w-3.5" /> {hi ? 'सभी पढ़ें' : 'Read all'}
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-500">
                          {hi ? 'अभी कोई प्लेटफॉर्म अलर्ट नहीं है।' : 'No platform alerts yet.'}
                        </p>
                      ) : (
                        notifications.slice(0, 10).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={async () => {
                              if (!n.isRead) {
                                await apiFetch(`/founder/notifications/${n.id}/read`, { method: 'PATCH' }).catch(() => {});
                                setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
                                setUnreadCount((c) => Math.max(0, c - 1));
                              }
                            }}
                            className={`w-full text-left py-2.5 px-2 text-xs hover:bg-emerald-50/40 ${n.isRead ? 'opacity-60' : ''}`}
                          >
                            <div className="font-semibold text-slate-900 flex items-center justify-between gap-2">
                              <span className="truncate">{n.title}</span>
                              {!n.isRead && <span className="h-2 w-2 rounded-full bg-emerald-600 shrink-0" />}
                            </div>
                            <div className="text-slate-600 mt-0.5">{n.message}</div>
                          </button>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <span className="hidden md:inline-flex items-center gap-1 rounded-lg bg-[#071412] px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
              <ShieldCheck className="h-3 w-3 text-emerald-400" /> {hi ? 'सुपर एडमिन' : 'Super Admin'}
            </span>
          </div>
        </header>

        <main className="flex-1 min-w-0 overflow-x-clip p-3 sm:p-5 lg:p-6 pb-24 lg:pb-8">
          <div className="mx-auto w-full max-w-[1600px] min-w-0">{children}</div>
        </main>

        <nav
          aria-label="Founder mobile navigation"
          className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-emerald-950/10 bg-white/95 backdrop-blur-md px-1 py-1 grid grid-cols-4 shadow-lg"
        >
          {[
            { href: '/founder/dashboard', label: hi ? 'अवलोकन' : 'Overview', icon: LayoutDashboard },
            { href: '/founder/users', label: hi ? 'यूज़र' : 'Users', icon: Users },
            { href: '/founder/revenue', label: hi ? 'राजस्व' : 'Revenue', icon: BarChart3 },
          ].map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center min-h-[48px] rounded-xl text-[10px] font-semibold ${
                  active ? 'text-emerald-700 bg-emerald-50' : 'text-slate-500'
                }`}
              >
                <Icon className="h-4 w-4 mb-0.5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex flex-col items-center justify-center min-h-[48px] rounded-xl text-[10px] font-semibold text-slate-600"
          >
            <Menu className="h-4 w-4 mb-0.5" />
            <span>{hi ? 'मेनू' : 'Menu'}</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
