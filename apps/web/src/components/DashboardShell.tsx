'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  Bot,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  CreditCard,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Search,
  ShoppingBag,
  Star,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useDashboard } from './DashboardContext';
import { PREMIUM_EASE } from './MotionPrimitives';
import { UniversalSearchModal } from './UniversalSearchModal';
import { useI18n } from '@/lib/i18n';
import { apiFetch } from '@/lib/api';
import { canRoleAccess, MODULES, resolveRouteMeta } from '@/lib/navigation';

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { lang, setLang, t } = useI18n();
  const hi = lang === 'hi';
  const {
    user,
    loading,
    businesses,
    selectedBusinessId,
    setSelectedBusinessId,
    selectedStoreId,
    setSelectedStoreId,
    dateRange,
    setDateRange,
    favorites,
    toggleFavorite,
    moveFavorite,
    recentPages,
    setSearchOpen,
    logout,
  } = useDashboard();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});
  const [favsOpen, setFavsOpen] = useState(true);
  const [recentsOpen, setRecentsOpen] = useState(false);

  const role = user?.memberships?.[0]?.role;
  const activeRouteMeta = useMemo(() => resolveRouteMeta(pathname), [pathname]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setSidebarCollapsed(localStorage.getItem('shopgen_sidebar_collapsed') === 'true');
    }
  }, []);

  useEffect(() => {
    if (activeRouteMeta.module?.id && activeRouteMeta.module.id !== 'dashboard') {
      setExpandedModules((prev) => ({
        ...prev,
        [activeRouteMeta.module.id]: true,
      }));
    }
  }, [activeRouteMeta.module?.id]);

  function toggleSidebarCollapse() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('shopgen_sidebar_collapsed', String(next));
      }
      return next;
    });
  }

  function toggleModuleExpand(moduleId: string) {
    setExpandedModules((prev) => ({ ...prev, [moduleId]: !prev[moduleId] }));
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (user) {
      apiFetch('/notifications')
        .then((res) => setNotifications(Array.isArray(res) ? res : []))
        .catch(() => {});
    }
  }, [user]);

  const visibleModules = useMemo(() => {
    return MODULES.filter((m) => canRoleAccess(role, m.roles)).map((m) => ({
      ...m,
      items: m.items.filter((sub) => canRoleAccess(role, sub.roles)),
    }));
  }, [role]);

  const favoriteItems = useMemo(() => {
    return favorites
      .map((href) => {
        const meta = resolveRouteMeta(href);
        if (!canRoleAccess(role, meta.module.roles)) return null;
        if (meta.subItem && !canRoleAccess(role, meta.subItem.roles)) return null;
        const label = meta.subItem
          ? hi
            ? meta.subItem.titleHi
            : meta.subItem.titleEn
          : hi
            ? meta.module.titleHi
            : meta.module.titleEn;
        return { href, label, icon: meta.subItem?.icon || meta.module.icon };
      })
      .filter(Boolean) as Array<{ href: string; label: string; icon: any }>;
  }, [favorites, role, hi]);

  const recentItems = useMemo(() => {
    return recentPages
      .map((href) => {
        const meta = resolveRouteMeta(href);
        if (!canRoleAccess(role, meta.module.roles)) return null;
        const label = meta.subItem
          ? hi
            ? meta.subItem.titleHi
            : meta.subItem.titleEn
          : hi
            ? meta.module.titleHi
            : meta.module.titleEn;
        return { href, label };
      })
      .filter(Boolean) as Array<{ href: string; label: string }>;
  }, [recentPages, role, hi]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#EAF0EC]">
        <div className="space-y-3 text-center">
          <div className="h-9 w-9 mx-auto animate-spin rounded-full border-4 border-emerald-600 border-t-transparent" />
          <p className="text-sm font-medium text-slate-600">Loading ShopGen AI Workspace...</p>
        </div>
      </div>
    );
  }

  const org = user?.activeOrganization;
  const subStatus = org?.subscriptionStatus || 'TRIAL_ACTIVE';
  const isSubscriptionBlocked = subStatus !== 'TRIAL_ACTIVE' && subStatus !== 'ACTIVE';
  const isAllowedWhenExpired =
    pathname === '/dashboard/subscription' || pathname === '/dashboard/settings';

  const currentBusiness =
    businesses.find((b) => b.id === selectedBusinessId) || businesses[0];
  const stores = currentBusiness?.stores || [];
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const renderNavModules = (isMobileDrawer: boolean) => (
    <div className="space-y-1">
      {visibleModules.map((mod) => {
        const Icon = mod.icon;
        const isModuleActive = activeRouteMeta.module.id === mod.id;
        const isHubActive = pathname === mod.hubHref;
        const hasSubs = mod.items.length > 0;
        const isExpanded = hasSubs && Boolean(expandedModules[mod.id]);
        const modLabel = hi ? mod.titleHi : mod.titleEn;

        return (
          <div key={mod.id} className="space-y-0.5">
            <div
              className={`flex items-center rounded-xl transition-colors ${
                isHubActive
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
                  : isModuleActive
                    ? 'bg-[#0D211E] text-emerald-200'
                    : 'text-slate-300 hover:bg-[#0D211E] hover:text-white'
              }`}
            >
              <Link
                href={mod.hubHref}
                onClick={() => isMobileDrawer && setMobileOpen(false)}
                title={!isMobileDrawer && sidebarCollapsed ? modLabel : undefined}
                className={`flex-1 flex items-center ${
                  !isMobileDrawer && sidebarCollapsed
                    ? 'justify-center px-2 py-2.5'
                    : 'gap-2.5 px-3 py-2.5'
                } text-xs font-semibold min-w-0 ${isMobileDrawer ? 'min-h-[42px]' : ''}`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isModuleActive ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                />
                {(isMobileDrawer || !sidebarCollapsed) && (
                  <span className="truncate">{modLabel}</span>
                )}
              </Link>
              {hasSubs && (isMobileDrawer || !sidebarCollapsed) && (
                <button
                  type="button"
                  onClick={() => toggleModuleExpand(mod.id)}
                  aria-expanded={isExpanded}
                  aria-label={`Toggle ${modLabel} submenu`}
                  className="p-2 text-slate-400 hover:text-emerald-300 shrink-0"
                >
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-150 ${
                      isExpanded ? 'rotate-0' : '-rotate-90'
                    }`}
                  />
                </button>
              )}
            </div>

            {hasSubs && isExpanded && (isMobileDrawer || !sidebarCollapsed) && (
              <div className="ml-4 pl-2.5 border-l border-emerald-900/70 space-y-0.5 py-0.5">
                {mod.items.map((sub) => {
                  const subActive = pathname === sub.href;
                  const subLabel = hi ? sub.titleHi : sub.titleEn;
                  return (
                    <Link
                      key={sub.href}
                      href={sub.href}
                      onClick={() => isMobileDrawer && setMobileOpen(false)}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                        isMobileDrawer ? 'min-h-[38px]' : ''
                      } ${
                        subActive
                          ? 'bg-emerald-500/20 text-emerald-300 font-semibold'
                          : 'text-slate-400 hover:bg-[#0D211E] hover:text-slate-100'
                      }`}
                    >
                      <span className="truncate">{subLabel}</span>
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
    <div className="min-h-screen flex bg-[#EAF0EC]">
      {/* Global Ctrl+K / Cmd+K Universal Search */}
      <UniversalSearchModal />

      {/* Collapsible 8-Module Deep Forest-Obsidian Desktop Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 overflow-hidden bg-[#071412] text-slate-300 border-r border-emerald-950/70 shadow-xl transition-[width] duration-200 z-30 ${
          sidebarCollapsed ? 'lg:w-[76px]' : 'lg:w-68'
        }`}
      >
        <div
          className={`flex h-16 items-center border-b border-emerald-950/70 shrink-0 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!sidebarCollapsed && <BrandLogo dark href="/dashboard" />}
          <button
            type="button"
            onClick={toggleSidebarCollapse}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="sg-btn inline-flex items-center justify-center rounded-xl p-2 text-slate-400 hover:bg-emerald-950/80 hover:text-emerald-300 shrink-0"
          >
            {sidebarCollapsed ? (
              <ChevronsRight className="h-5 w-5" />
            ) : (
              <ChevronsLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        <div className="px-3 pt-3 pb-1 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
            } rounded-xl border border-emerald-900/70 bg-[#0B1D1A] py-2 text-xs text-slate-300 hover:border-emerald-500/50 hover:text-white transition`}
            title={t('searchShortcutHint')}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Search className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              {!sidebarCollapsed && (
                <span className="truncate text-[11px] text-slate-400">
                  {hi ? 'फीचर / डेटा खोजें...' : 'Quick find...'}
                </span>
              )}
            </span>
            {!sidebarCollapsed && (
              <kbd className="rounded bg-emerald-950 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                ⌘K
              </kbd>
            )}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-2.5 space-y-4" aria-label="Main navigation">
          {/* Pinned Favorites (Collapsible & Reorderable) */}
          {!sidebarCollapsed && favoriteItems.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setFavsOpen((o) => !o)}
                className="w-full flex items-center justify-between px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-amber-300/80 hover:text-amber-200"
              >
                <span className="flex items-center gap-1.5">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {t('favoritesSection')}
                </span>
                <ChevronDown
                  className={`h-3 w-3 transition-transform ${favsOpen ? 'rotate-0' : '-rotate-90'}`}
                />
              </button>
              {favsOpen && (
                <div className="space-y-0.5">
                  {favoriteItems.map((fav, idx) => {
                    const active = pathname === fav.href;
                    return (
                      <div
                        key={fav.href}
                        className={`group flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'text-slate-300 hover:bg-[#0D211E] hover:text-white'
                        }`}
                      >
                        <Link href={fav.href} className="truncate flex-1 pr-1">
                          {fav.label}
                        </Link>
                        <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => moveFavorite(fav.href, -1)}
                              aria-label={`Move ${fav.label} up`}
                              className="p-0.5 text-slate-400 hover:text-white"
                            >
                              <ArrowUp className="h-2.5 w-2.5" />
                            </button>
                          )}
                          {idx < favoriteItems.length - 1 && (
                            <button
                              type="button"
                              onClick={() => moveFavorite(fav.href, 1)}
                              aria-label={`Move ${fav.label} down`}
                              className="p-0.5 text-slate-400 hover:text-white"
                            >
                              <ArrowDown className="h-2.5 w-2.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleFavorite(fav.href)}
                            aria-label={`Remove ${fav.label} from favorites`}
                            className="p-0.5 text-slate-400 hover:text-rose-400"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 8 Primary Modules */}
          <div>
            {!sidebarCollapsed && (
              <div className="px-2 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-500/70">
                {t('exploreModulesTitle')}
              </div>
            )}
            {renderNavModules(false)}
          </div>

          {/* Recently Used Pages */}
          {!sidebarCollapsed && recentItems.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setRecentsOpen((o) => !o)}
                className="w-full flex items-center justify-between px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-200"
              >
                <span className="flex items-center gap-1.5">
                  <Clock className="h-3 w-3" />
                  {t('recentSection')}
                </span>
                <ChevronDown
                  className={`h-3 w-3 transition-transform ${
                    recentsOpen ? 'rotate-0' : '-rotate-90'
                  }`}
                />
              </button>
              {recentsOpen && (
                <div className="space-y-0.5">
                  {recentItems.map((rec) => (
                    <Link
                      key={rec.href}
                      href={rec.href}
                      className="block truncate rounded-lg px-2.5 py-1 text-[11px] text-slate-400 hover:bg-[#0D211E] hover:text-white transition"
                    >
                      {rec.label}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </nav>

        <div className="border-t border-emerald-950/70 p-3 space-y-2 bg-[#050E0C]">
          {!sidebarCollapsed && subStatus === 'TRIAL_ACTIVE' && (
            <Link
              href="/dashboard/subscription"
              className="block rounded-xl bg-emerald-950/60 border border-emerald-800/60 p-3 text-xs text-emerald-100 hover:border-emerald-500/50 transition"
            >
              <div className="font-bold text-emerald-300">
                {org?.trialDaysRemaining ?? 10} {t('freeTrialDaysLeft')}
              </div>
              <div className="mt-0.5 text-[11px] font-medium text-emerald-200/80">
                {t('upgradePlanCta')}
              </div>
            </Link>
          )}
          {!sidebarCollapsed && subStatus === 'ACTIVE' && org?.currentPeriodEnd && (
            <Link
              href="/dashboard/subscription"
              className="block rounded-xl bg-emerald-950/60 border border-emerald-700/50 p-3 text-xs text-emerald-100 hover:border-emerald-500/60 transition"
            >
              <div className="font-bold text-emerald-300">{t('allAccessActive')}</div>
              <div className="mt-0.5 text-[11px] text-emerald-200/80">
                {hi ? 'समाप्ति' : 'Expires'}{' '}
                {new Date(org.currentPeriodEnd).toLocaleDateString(hi ? 'hi-IN' : 'en-IN')}
              </div>
            </Link>
          )}
          <button
            type="button"
            onClick={logout}
            title={sidebarCollapsed ? t('signOut') : undefined}
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
            } rounded-xl py-2.5 text-xs font-semibold text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 transition`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>{t('signOut')}</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ duration: 0.22, ease: PREMIUM_EASE }}
              className="relative w-72 max-w-[85vw] bg-[#071412] text-slate-300 flex flex-col z-10 shadow-2xl"
            >
              <div className="flex h-16 items-center justify-between px-4 border-b border-emerald-950/70">
                <BrandLogo dark href="/dashboard" />
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation menu"
                  className="sg-btn p-1.5 rounded-lg text-slate-400 hover:bg-emerald-950 hover:text-white"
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
                  <span>{hi ? 'कुछ भी खोजें...' : 'Search anything...'}</span>
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
                {favoriteItems.length > 0 && (
                  <div>
                    <div className="px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-amber-300/80 flex items-center gap-1.5">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      {t('favoritesSection')}
                    </div>
                    <div className="space-y-0.5">
                      {favoriteItems.map((fav) => (
                        <Link
                          key={fav.href}
                          href={fav.href}
                          onClick={() => setMobileOpen(false)}
                          className="block rounded-lg px-2.5 py-2 text-xs font-medium text-slate-300 hover:bg-[#0D211E] hover:text-white"
                        >
                          {fav.label}
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="px-2 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-500/70">
                    {t('exploreModulesTitle')}
                  </div>
                  {renderNavModules(true)}
                </div>

                {recentItems.length > 0 && (
                  <div>
                    <div className="px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                      <Clock className="h-3 w-3" /> {t('recentSection')}
                    </div>
                    <div className="space-y-0.5">
                      {recentItems.map((rec) => (
                        <Link
                          key={rec.href}
                          href={rec.href}
                          onClick={() => setMobileOpen(false)}
                          className="block truncate rounded-lg px-2.5 py-1.5 text-xs text-slate-400 hover:bg-[#0D211E] hover:text-white"
                        >
                          {rec.label}
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                <div className="border-t border-emerald-950/70 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      logout();
                    }}
                    className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 min-h-[44px] text-xs font-semibold text-rose-400 hover:bg-rose-500/15"
                  >
                    <LogOut className="h-4 w-4" /> {t('signOut')}
                  </button>
                </div>
              </nav>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ${
          sidebarCollapsed ? 'lg:pl-[76px]' : 'lg:pl-68'
        }`}
      >
        <header className="sticky top-0 z-30 border-b border-emerald-950/10 bg-[#F5F8F6]/95 backdrop-blur-md">
          <div className="h-14 sm:h-16 px-3 sm:px-6 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={toggleSidebarCollapse}
                title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="hidden lg:inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-stone-200 bg-[#f7f6f2] text-stone-700 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 shrink-0 transition"
              >
                {sidebarCollapsed ? (
                  <ChevronsRight className="h-4 w-4" />
                ) : (
                  <ChevronsLeft className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <Menu className="h-5 w-5" />
              </button>

              <select
                value={selectedBusinessId}
                onChange={(e) => {
                  const nextBizId = e.target.value;
                  setSelectedBusinessId(nextBizId);
                  const biz = businesses.find((b) => b.id === nextBizId);
                  setSelectedStoreId(biz?.stores?.[0]?.id || '');
                }}
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 min-w-0 max-w-[125px] sm:max-w-[170px] truncate"
                aria-label="Select Business"
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              <select
                value={selectedStoreId}
                onChange={(e) => setSelectedStoreId(e.target.value)}
                className="hidden sm:block rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 max-w-[155px]"
                aria-label="Select Store"
              >
                <option value="">{t('allStores')}</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.city})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Open universal search"
                className="hidden md:flex items-center justify-between gap-2 flex-1 max-w-sm rounded-xl border border-stone-200 bg-white px-3 py-1.5 min-h-[36px] text-xs text-slate-500 hover:border-emerald-400 hover:text-slate-800 transition min-w-0"
              >
                <span className="flex items-center gap-2 truncate">
                  <Search className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                  <span className="truncate">{t('searchShortcutHint')}</span>
                </span>
                <kbd className="rounded border border-stone-200 bg-stone-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 shrink-0">
                  ⌘K
                </kbd>
              </button>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <select
                value={dateRange}
                onChange={(e) => setDateRange(e.target.value as any)}
                className="hidden sm:block rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                aria-label="Date filter"
              >
                <option value="today">{t('dateToday')}</option>
                <option value="7d">{t('date7d')}</option>
                <option value="30d">{t('date30d')}</option>
                <option value="90d">{t('date90d')}</option>
              </select>

              <button
                type="button"
                onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 min-h-[36px] text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 transition"
                aria-label="Switch language"
                title="Switch Language (English / हिंदी)"
              >
                <Globe className="h-3.5 w-3.5 text-emerald-600" />
                <span>{lang === 'en' ? 'EN / हिंदी' : 'हिंदी / EN'}</span>
              </button>

              {canRoleAccess(role, [
                'BUSINESS_OWNER',
                'BUSINESS_ADMIN',
                'STORE_MANAGER',
                'ACCOUNTANT',
                'MARKETING_MANAGER',
                'AGENCY_MANAGER',
              ]) && (
                <Link
                  href="/dashboard/advisor"
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition"
                >
                  <Bot className="h-3.5 w-3.5 text-emerald-600" />
                  {t('aiAdvisorShort')}
                </Link>
              )}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen(!notifOpen)}
                  className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-rose-500" />
                  )}
                </button>
                <AnimatePresence>
                  {notifOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.97 }}
                      transition={{ duration: 0.16, ease: PREMIUM_EASE }}
                      className="absolute right-0 mt-2 w-[min(20rem,calc(100vw-1.5rem))] rounded-2xl border border-slate-200 bg-white p-3 shadow-xl z-50 origin-top-right"
                    >
                      <div className="text-xs font-bold text-slate-900 px-2 pb-2 border-b border-slate-100">
                        {t('notificationsTitle')} ({unreadCount} {t('unreadLabel')})
                      </div>
                      <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                        {notifications.length === 0 ? (
                          <p className="py-6 text-center text-xs text-slate-500">
                            {t('noNotifications')}
                          </p>
                        ) : (
                          notifications.slice(0, 8).map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={async () => {
                                if (n.isRead) return;
                                try {
                                  await apiFetch(`/notifications/${n.id}/read`, { method: 'PATCH' });
                                  setNotifications((prev) =>
                                    prev.map((item) =>
                                      item.id === n.id ? { ...item, isRead: true } : item,
                                    ),
                                  );
                                } catch {
                                  // ignore transient error
                                }
                              }}
                              className={`w-full text-left py-2.5 px-2 text-xs transition hover:bg-slate-50 ${
                                n.isRead ? 'opacity-65' : ''
                              }`}
                            >
                              <div className="font-semibold text-slate-900 flex items-center justify-between gap-2">
                                <span>{n.title}</span>
                                {!n.isRead && (
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 shrink-0" />
                                )}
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

              <div className="flex items-center gap-2 pl-1.5 border-l border-stone-200">
                <div className="h-8 w-8 rounded-full bg-gradient-to-br from-emerald-600 to-teal-700 text-white text-xs font-bold flex items-center justify-center shadow-xs shrink-0">
                  {user?.fullName?.slice(0, 2).toUpperCase() || 'SG'}
                </div>
                <div className="hidden xl:block text-left leading-tight">
                  <div className="text-xs font-semibold text-slate-900 truncate max-w-[120px]">
                    {user?.fullName}
                  </div>
                  <div className="text-[10px] text-slate-500">{role || 'OWNER'}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile & Small-Tablet Context Strip */}
          <div className="md:hidden border-t border-stone-200/80 bg-[#F5F8F6] px-3 py-2 flex flex-wrap items-center gap-2">
            <select
              value={selectedStoreId}
              onChange={(e) => setSelectedStoreId(e.target.value)}
              className="sm:hidden flex-1 min-w-[115px] rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-800"
              aria-label="Mobile store switcher"
            >
              <option value="">{t('allStores')}</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.city})
                </option>
              ))}
            </select>
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as any)}
              className="sm:hidden rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700"
              aria-label="Mobile date filter"
            >
              <option value="today">{t('dateToday')}</option>
              <option value="7d">{hi ? '7 दिन' : '7d'}</option>
              <option value="30d">{hi ? '30 दिन' : '30d'}</option>
              <option value="90d">{hi ? '90 दिन' : '90d'}</option>
            </select>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Mobile universal search"
              className="flex items-center gap-2 flex-1 min-w-[140px] rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 min-h-[34px] text-xs text-slate-500"
            >
              <Search className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
              <span className="truncate">{hi ? 'खोजें...' : 'Search anything...'}</span>
            </button>
          </div>
        </header>

        {subStatus === 'TRIAL_ACTIVE' && (org?.trialDaysRemaining ?? 10) <= 3 && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span>
              {hi ? (
                <>
                  आपका 10-दिन का मुफ्त ट्रायल <strong>{org?.trialDaysRemaining} दिन</strong> में समाप्त होगा। बिना रुकावट उपयोग के लिए ShopGen AI All Access (₹299/माह) लें।
                </>
              ) : (
                <>
                  Your 10-day free trial ends in <strong>{org?.trialDaysRemaining} day(s)</strong>. Subscribe to ShopGen AI All Access (₹299/month) to avoid interruption.
                </>
              )}
            </span>
            <Link
              href="/dashboard/subscription"
              className="rounded-lg bg-amber-900 px-3 py-1.5 text-white font-semibold shrink-0"
            >
              {hi ? '₹299/माह सब्सक्राइब करें' : 'Subscribe ₹299/mo'}
            </Link>
          </div>
        )}

        <main className="flex-1 p-3 sm:p-5 lg:p-6 pb-24 lg:pb-8">
          <div className="mx-auto w-full max-w-[1600px]">
            {isSubscriptionBlocked && !isAllowedWhenExpired ? (
              <div className="mx-auto max-w-xl mt-8 sm:mt-12 rounded-2xl border border-rose-200 bg-white p-6 sm:p-8 text-center shadow-sm">
                <div className="mx-auto h-12 w-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <h2 className="mt-4 text-xl font-bold text-slate-950">
                  {hi ? `सब्सक्रिप्शन आवश्यक है (${subStatus})` : `Subscription Required (${subStatus})`}
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  {hi
                    ? 'आपका 10-दिन का मुफ्त ट्रायल या मासिक बिलिंग अवधि समाप्त हो गई है। मुख्य बिज़नेस फीचर्स अभी सीमित हैं, लेकिन बिलिंग और सेटिंग्स खुले हैं।'
                    : 'Your 10-day free trial or monthly billing period has ended. Paid business features are temporarily restricted. Billing and account settings remain accessible.'}
                </p>
                <Link
                  href="/dashboard/subscription"
                  className="mt-6 inline-flex items-center justify-center min-h-[44px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-3 text-sm font-semibold text-white"
                >
                  {hi ? 'All Access सक्रिय करें — ₹299 / माह' : 'Activate All Access — ₹299 / month'}
                </Link>
              </div>
            ) : (
              <motion.div
                key={pathname}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease: PREMIUM_EASE }}
              >
                {children}
              </motion.div>
            )}
          </div>
        </main>

        {/* One-Handed Mobile Quick Navigation Dock */}
        <nav
          aria-label="Mobile quick actions"
          className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur-md px-1 py-1 grid grid-cols-5 shadow-[0_-6px_20px_-8px_rgba(7,20,18,0.12)]"
        >
          {[
            { href: '/dashboard', label: hi ? 'होम' : 'Home', icon: LayoutDashboard },
            { href: '/dashboard/sales', label: 'POS', icon: Receipt },
            { href: '/dashboard/workspace/products', label: hi ? 'प्रोडक्ट' : 'Stock', icon: ShoppingBag },
            ...(canRoleAccess(role, ['BUSINESS_OWNER', 'BUSINESS_ADMIN', 'STORE_MANAGER', 'ACCOUNTANT'])
              ? [{ href: '/dashboard/payment-recovery', label: hi ? 'वसूली' : 'Recovery', icon: CreditCard }]
              : [{ href: '/dashboard/customers', label: hi ? 'ग्राहक' : 'Customers', icon: Package }]),
          ].map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center min-h-[48px] rounded-xl text-[10px] font-semibold transition-colors ${
                  active ? 'text-emerald-700 bg-emerald-50/90' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className={`h-4 w-4 mb-0.5 ${active ? 'text-emerald-700' : 'text-slate-400'}`} />
                <span className="truncate max-w-full px-1">{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex flex-col items-center justify-center min-h-[48px] rounded-xl text-[10px] font-semibold text-slate-600 hover:text-emerald-700"
          >
            <Menu className="h-4 w-4 mb-0.5 text-slate-500" />
            <span>{t('moreLabel')}</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
