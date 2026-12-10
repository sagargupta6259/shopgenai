'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  Bot,
  Building2,
  ChevronDown,
  CreditCard,
  FileText,
  Globe,
  HelpCircle,
  Home,
  LayoutGrid,
  LogOut,
  Megaphone,
  Moon,
  Package,
  Receipt,
  Search,
  Settings,
  ShoppingBag,
  Sun,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useDashboard } from './DashboardContext';
import { UniversalSearchModal } from './UniversalSearchModal';
import { useI18n } from '@/lib/i18n';
import { clearClientTokens } from '@/lib/api';

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { lang, setLang } = useI18n();
  const hi = lang === 'hi';

  const {
    user,
    businesses,
    selectedBusinessId,
    selectedStoreId,
    setSelectedBusinessId,
    setSelectedStoreId,
    loading,
    logout,
  } = useDashboard();

  const activeBusiness = businesses.find((b) => b.id === selectedBusinessId) || businesses[0];
  const stores = activeBusiness?.stores || [];
  const alerts: Array<{ id?: string; title?: string; message?: string }> = [];

  const [moreOpen, setMoreOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [isLight, setIsLight] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  useEffect(() => {
    const syncAvatar = () => {
      if (user?.id && typeof window !== 'undefined') {
        setAvatarUrl(localStorage.getItem(`shopgen_avatar_${user.id}`));
      }
    };
    syncAvatar();
    window.addEventListener('shopgen-avatar-updated', syncAvatar);
    return () => window.removeEventListener('shopgen-avatar-updated', syncAvatar);
  }, [user?.id]);

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('shopgen_theme') : null;
    if (saved === 'light') {
      document.documentElement.classList.add('light');
      setIsLight(true);
    } else {
      document.documentElement.classList.remove('light');
      setIsLight(false);
    }
  }, []);

  const toggleTheme = () => {
    const next = !isLight;
    setIsLight(next);
    if (next) {
      document.documentElement.classList.add('light');
      localStorage.setItem('shopgen_theme', 'light');
    } else {
      document.documentElement.classList.remove('light');
      localStorage.setItem('shopgen_theme', 'dark');
    }
  };

  const handleSignOut = async () => {
    await logout();
  };

  const primaryNav = [
    { href: '/dashboard', label: hi ? 'होम' : 'Home', icon: Home },
    { href: '/dashboard/sales', label: hi ? 'बिक्री' : 'Sales', icon: ShoppingBag },
    { href: '/dashboard/products', label: hi ? 'उत्पाद' : 'Products', icon: Package },
    { href: '/dashboard/payment-recovery', label: hi ? 'भुगतान' : 'Payments', icon: Wallet },
    { href: '/dashboard/customers', label: hi ? 'ग्राहक' : 'Customers', icon: Users },
  ];

  const moreItems = [
    { href: '/dashboard/purchases', label: hi ? 'खरीद और सप्लायर' : 'Purchases & Suppliers', icon: Receipt },
    { href: '/dashboard/expenses', label: hi ? 'खर्चे' : 'Expenses', icon: FileText },
    { href: '/dashboard/profit', label: hi ? 'लाभ और हानि' : 'Profit & Loss', icon: TrendingUp },
    { href: '/dashboard/reports', label: hi ? 'रिपोर्ट और विश्लेषण' : 'Reports & Analytics', icon: LayoutGrid },
    { href: '/dashboard/advisor', label: hi ? 'AI बिज़नेस सलाहकार' : 'AI Business Advisor', icon: Bot },
    { href: '/dashboard/advertising', label: hi ? 'मार्केटिंग और विज्ञापन' : 'Marketing & Campaigns', icon: Megaphone },
    { href: '/dashboard/businesses', label: hi ? 'बिज़नेस और स्टोर' : 'Business & Stores', icon: Building2 },
    { href: '/dashboard/team', label: hi ? 'स्टाफ प्रबंधन' : 'Staff Management', icon: UserCheck },
    { href: '/dashboard/subscription', label: hi ? 'सदस्यता और बिलिंग' : 'Subscription & Billing', icon: CreditCard },
    { href: '/dashboard/settings', label: hi ? 'सेटिंग्स' : 'Settings', icon: Settings },
    { href: '/dashboard/support', label: hi ? 'सहायता और समर्थन' : 'Help & Support', icon: HelpCircle },
  ];

  const isActive = (href: string) =>
    href === '/dashboard' ? pathname === '/dashboard' : pathname?.startsWith(href);

  const isMoreActive = moreItems.some((item) => isActive(item.href));

  if (loading || !user || user.globalRole === 'FOUNDER_SUPER_ADMIN') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-page)] text-[var(--text-primary)]">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-8 py-6 shadow-xl">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--accent-primary)] border-t-transparent" />
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {hi ? 'सुरक्षित सत्र सत्यापित किया जा रहा है…' : 'Verifying secure workspace session…'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] transition-colors duration-200">
      {/* Top Header */}
      <header className="sticky top-0 z-40 border-b border-[var(--border-color)] bg-[var(--bg-header)]/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 md:px-8">
          {/* Left: Logo */}
          <BrandLogo href="/dashboard" compact />

          {/* Center: 6-Item Horizontal Pill Nav (Desktop) */}
          <nav
            className="hidden items-center gap-1 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)]/95 p-1.5 lg:flex"
            aria-label="Main navigation"
          >
            {primaryNav.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={true}
                  className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-all duration-150 ${
                    active
                      ? 'border border-[var(--accent-primary)]/40 bg-[var(--accent-muted)] text-[var(--accent-primary)]'
                      : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}

            {/* More Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen((v) => !v);
                  setProfileOpen(false);
                  setAlertsOpen(false);
                }}
                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-all duration-150 ${
                  isMoreActive || moreOpen
                    ? 'border border-[var(--accent-primary)]/40 bg-[var(--accent-muted)] text-[var(--accent-primary)]'
                    : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
                <span>{hi ? 'और' : 'More'}</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${moreOpen ? 'rotate-180' : ''}`} />
              </button>

              {moreOpen && (
                <div className="absolute left-0 top-full mt-2 w-64 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 shadow-xl">
                  {moreItems.map((item) => {
                    const Icon = item.icon;
                    const active = isActive(item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMoreOpen(false)}
                        className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                          active
                            ? 'bg-[var(--accent-muted)] font-medium text-[var(--accent-primary)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </nav>

          {/* Right: Business/Store, Search, Lang, Theme, Alerts, Profile */}
          <div className="flex items-center gap-2">
            {businesses.length > 0 && (
              <select
                aria-label="Select business"
                value={activeBusiness?.id || ''}
                onChange={(e) => setSelectedBusinessId(e.target.value)}
                className="hidden max-w-[140px] rounded-lg border border-[var(--border-color)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none sm:block"
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}

            {stores.length > 0 && (
              <select
                aria-label="Select store"
                value={selectedStoreId || ''}
                onChange={(e) => setSelectedStoreId(e.target.value)}
                className="hidden max-w-[130px] rounded-lg border border-[var(--border-color)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none xl:block"
              >
                <option value="">{hi ? 'सभी स्टोर' : 'All Stores'}</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, ctrlKey: true, bubbles: true }));
              }}
              title={hi ? 'खोजें (⌘K)' : 'Search (⌘K)'}
              className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-panel)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Search className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setLang(hi ? 'en' : 'hi')}
              className="flex items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{hi ? 'EN' : 'हिं'}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={isLight ? 'Dark Navy Mode' : 'Light Mode'}
              className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-panel)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {isLight ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setAlertsOpen((v) => !v);
                  setProfileOpen(false);
                  setMoreOpen(false);
                }}
                aria-label="Notifications"
                className="relative rounded-lg border border-[var(--border-color)] bg-[var(--bg-panel)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Bell className="h-4 w-4" />
                {alerts.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[10px] font-bold text-[#101B2B]">
                    {alerts.length > 9 ? '9+' : alerts.length}
                  </span>
                )}
              </button>

              {alertsOpen && (
                <div className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 shadow-xl">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {hi ? 'सूचनाएं' : 'Notifications'}
                  </p>
                  {alerts.length === 0 ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                      {hi ? 'कोई नई सूचना नहीं है।' : 'You are all caught up.'}
                    </p>
                  ) : (
                    <div className="max-h-60 space-y-2 overflow-y-auto">
                      {alerts.slice(0, 5).map((a: any, idx: number) => (
                        <div key={a.id || idx} className="rounded-lg bg-[var(--bg-panel)] p-2 text-xs">
                          <p className="font-medium text-[var(--text-primary)]">{a.title || a.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setMoreOpen(false);
                  setAlertsOpen(false);
                }}
                className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-[var(--accent-primary)]/50 bg-[var(--accent-muted)] text-xs font-bold text-[var(--accent-primary)]"
              >
                {avatarUrl ? (
                  <img src={avatarUrl} alt={user?.fullName || 'Profile'} className="h-full w-full object-cover" />
                ) : (
                  (user?.fullName || 'S').charAt(0).toUpperCase()
                )}
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-full mt-2 w-52 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 shadow-xl">
                  <div className="border-b border-[var(--border-color)] px-3 py-2">
                    <p className="truncate text-sm font-medium text-[var(--text-primary)]">{user?.fullName || 'Business Owner'}</p>
                    <p className="truncate text-xs text-[var(--text-muted)]">{user?.email || ''}</p>
                  </div>
                  <Link href="/dashboard/settings" onClick={() => setProfileOpen(false)} className="mt-1 block rounded-lg px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]">
                    {hi ? 'मेरी प्रोफ़ाइल' : 'My Profile'}
                  </Link>
                  <Link href="/dashboard/businesses" onClick={() => setProfileOpen(false)} className="block rounded-lg px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]">
                    {hi ? 'मेरा बिज़नेस' : 'My Business'}
                  </Link>
                  <Link href="/dashboard/subscription" onClick={() => setProfileOpen(false)} className="block rounded-lg px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]">
                    {hi ? 'सदस्यता (₹299/माह)' : 'Subscription'}
                  </Link>
                  <Link href="/dashboard/settings" onClick={() => setProfileOpen(false)} className="block rounded-lg px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]">
                    {hi ? 'सेटिंग्स' : 'Settings'}
                  </Link>
                  <Link href="/dashboard/support" onClick={() => setProfileOpen(false)} className="block rounded-lg px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]">
                    {hi ? 'सहायता' : 'Help & Support'}
                  </Link>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-[var(--status-error)] hover:bg-[var(--bg-panel)]"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>{hi ? 'साइन आउट' : 'Sign Out'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1440px] px-4 py-6 pb-24 md:px-8 lg:pb-10">
        {loading ? (
          <div className="space-y-4">
            <div className="h-24 animate-pulse rounded-xl bg-[var(--bg-surface)]" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-28 animate-pulse rounded-xl bg-[var(--bg-surface)]" />
              ))}
            </div>
          </div>
        ) : (
          children
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t border-[var(--border-color)] bg-[var(--bg-header)]/95 px-2 py-2 backdrop-blur lg:hidden"
        aria-label="Mobile navigation"
      >
        {primaryNav.slice(0, 4).map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-medium ${
                active ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMoreOpen(true)}
          className={`flex flex-col items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-medium ${
            isMoreActive || isActive('/dashboard/customers')
              ? 'text-[var(--accent-primary)]'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          <LayoutGrid className="h-5 w-5" />
          <span>{hi ? 'और' : 'More'}</span>
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {mobileMoreOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60 lg:hidden">
          <div className="max-h-[80vh] overflow-y-auto rounded-t-2xl border-t border-[var(--border-color)] bg-[var(--bg-surface)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                {hi ? 'सभी विकल्प' : 'All Modules'}
              </h3>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="rounded-lg p-1.5 text-[var(--text-secondary)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Link
                href="/dashboard/customers"
                onClick={() => setMobileMoreOpen(false)}
                className="flex items-center gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-panel)] p-3 text-sm text-[var(--text-primary)]"
              >
                <Users className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>{hi ? 'ग्राहक' : 'Customers'}</span>
              </Link>
              {moreItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMoreOpen(false)}
                    className="flex items-center gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-panel)] p-3 text-sm text-[var(--text-primary)]"
                  >
                    <Icon className="h-4 w-4 text-[var(--accent-primary)]" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <UniversalSearchModal />
    </div>
  );
}
