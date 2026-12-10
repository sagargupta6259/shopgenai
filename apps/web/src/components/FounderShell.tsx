'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  Building2,
  CreditCard,
  FileSearch,
  Globe,
  LayoutDashboard,
  LogOut,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Users,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { FounderSearchModal } from './FounderSearchModal';
import { apiFetch, clearClientTokens } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export function FounderShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { lang, setLang } = useI18n();
  const hi = lang === 'hi';
  const [searchOpen, setSearchOpen] = useState(false);
  const [isLight, setIsLight] = useState(false);

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('shopgen_theme') : null;
    if (saved === 'light') {
      document.documentElement.classList.add('light');
      setIsLight(true);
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

  const navItems = [
    { href: '/founder/dashboard', label: hi ? 'ओवरव्यू' : 'Overview', icon: LayoutDashboard },
    { href: '/founder/businesses', label: hi ? 'बिज़नेस' : 'Businesses', icon: Building2 },
    { href: '/founder/users', label: hi ? 'यूज़र्स' : 'Users', icon: Users },
    { href: '/founder/subscriptions', label: hi ? 'सदस्यता' : 'Subscriptions', icon: CreditCard },
    { href: '/founder/revenue', label: hi ? 'रेवेन्यू' : 'Revenue', icon: BarChart3 },
    { href: '/founder/settings', label: hi ? 'सेटिंग्स' : 'Settings', icon: Settings },
  ];

  const handleSignOut = async () => {
    const refreshToken =
      typeof window !== 'undefined' ? localStorage.getItem('shopgen_refresh_token') : null;
    try {
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify(refreshToken ? { refreshToken } : {}),
      });
    } catch {
      // ignore network error during logout cleanup
    }
    clearClientTokens();
    router.replace('/founder/login');
  };

  return (
    <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-40 border-b border-[var(--border-color)] bg-[var(--bg-header)]/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 md:px-8">
          <div className="flex items-center gap-3">
            <BrandLogo href="/founder/dashboard" compact />
            <span className="hidden items-center gap-1 whitespace-nowrap rounded-full border border-[var(--accent-primary)]/40 bg-[var(--accent-muted)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)] xl:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5" />
              Founder Admin
            </span>
          </div>

          <nav
            className="hidden items-center gap-1 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)]/95 p-1.5 lg:flex"
            aria-label="Founder navigation"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href || pathname?.startsWith(item.href + '/');
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={true}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-all duration-150 ${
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
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-panel)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              title="Search"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setLang(hi ? 'en' : 'hi')}
              className="flex items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{hi ? 'EN' : 'हिं'}</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-panel)] p-2 text-[var(--text-secondary)]"
              title="Toggle Theme"
            >
              {isLight ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border-color)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs font-medium text-[var(--status-error)] hover:opacity-90"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{hi ? 'साइन आउट' : 'Sign Out'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 md:px-8">{children}</main>
      {searchOpen && <FounderSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />}
    </div>
  );
}
