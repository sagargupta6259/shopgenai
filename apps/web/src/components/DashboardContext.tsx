'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { apiFetch, clearClientTokens } from '@/lib/api';
import { MODULES, resolveRouteMeta } from '@/lib/navigation';

export interface StoreInfo {
  id: string;
  name: string;
  city: string;
  code?: string;
  businessId: string;
}

export interface BusinessInfo {
  id: string;
  name: string;
  category?: string;
  gstin?: string;
  stores: StoreInfo[];
}

export interface DashboardUser {
  id: string;
  email: string;
  fullName: string;
  globalRole: string;
  preferredLang: string;
  twoFactorEnabled: boolean;
  memberships: Array<{
    id: string;
    role: string;
    businessId?: string | null;
    storeId?: string | null;
  }>;
  activeOrganization: {
    id: string;
    name: string;
    subscriptionStatus: string;
    trialStartDate?: string | null;
    trialEndDate?: string | null;
    trialDaysRemaining?: number | null;
    currentPeriodStart?: string | null;
    currentPeriodEnd?: string | null;
    businesses: BusinessInfo[];
  } | null;
}

interface DashboardContextValue {
  user: DashboardUser | null;
  loading: boolean;
  businesses: BusinessInfo[];
  selectedBusinessId: string;
  setSelectedBusinessId: (id: string) => void;
  selectedStoreId: string;
  setSelectedStoreId: (id: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  dateRange: '7d' | '30d' | '90d' | 'today';
  setDateRange: (r: '7d' | '30d' | '90d' | 'today') => void;
  favorites: string[];
  toggleFavorite: (href: string) => void;
  moveFavorite: (href: string, delta: -1 | 1) => void;
  recentPages: string[];
  searchOpen: boolean;
  setSearchOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const DashboardContext = createContext<DashboardContextValue>({
  user: null,
  loading: true,
  businesses: [],
  selectedBusinessId: '',
  setSelectedBusinessId: () => {},
  selectedStoreId: '',
  setSelectedStoreId: () => {},
  searchQuery: '',
  setSearchQuery: () => {},
  dateRange: '30d',
  setDateRange: () => {},
  favorites: [],
  toggleFavorite: () => {},
  moveFavorite: () => {},
  recentPages: [],
  searchOpen: false,
  setSearchOpen: () => {},
  refreshProfile: async () => {},
  logout: async () => {},
});

const DEFAULT_FAVORITES = ['/dashboard/sales', '/dashboard/products', '/dashboard/profit'];
const FAV_STORAGE_KEY = 'shopgen_favorite_routes_v1';
const RECENT_STORAGE_KEY = 'shopgen_recent_routes_v1';

export function DashboardProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<DashboardUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedBusinessId, setSelectedBusinessId] = useState('');
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateRange, setDateRange] = useState<'7d' | '30d' | '90d' | 'today'>('30d');
  const [favorites, setFavorites] = useState<string[]>(DEFAULT_FAVORITES);
  const [recentPages, setRecentPages] = useState<string[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const savedFavs = localStorage.getItem(FAV_STORAGE_KEY);
      if (savedFavs) {
        const parsed = JSON.parse(savedFavs);
        if (Array.isArray(parsed)) setFavorites(parsed.slice(0, 12));
      }
      const savedRecent = localStorage.getItem(RECENT_STORAGE_KEY);
      if (savedRecent) {
        const parsed = JSON.parse(savedRecent);
        if (Array.isArray(parsed)) setRecentPages(parsed.slice(0, 6));
      }
    } catch {
      // ignore corrupted local storage
    }
  }, []);

  useEffect(() => {
    if (!pathname || !pathname.startsWith('/dashboard')) return;
    const meta = resolveRouteMeta(pathname);
    const trackedHref = meta.href;
    const isKnown =
      trackedHref === '/dashboard' ||
      MODULES.some((m) => m.hubHref === trackedHref || m.items.some((i) => i.href === trackedHref));
    if (!isKnown || trackedHref === '/dashboard') return;

    setRecentPages((prev) => {
      const next = [trackedHref, ...prev.filter((h) => h !== trackedHref)].slice(0, 5);
      if (typeof window !== 'undefined') {
        localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
      }
      return next;
    });
  }, [pathname]);

  const toggleFavorite = useCallback((href: string) => {
    const clean = href.split('?')[0].split('#')[0];
    setFavorites((prev) => {
      const exists = prev.includes(clean);
      const next = exists ? prev.filter((h) => h !== clean) : [...prev, clean].slice(0, 12);
      if (typeof window !== 'undefined') {
        localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(next));
      }
      return next;
    });
  }, []);

  const moveFavorite = useCallback((href: string, delta: -1 | 1) => {
    setFavorites((prev) => {
      const idx = prev.indexOf(href);
      if (idx === -1) return prev;
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      if (typeof window !== 'undefined') {
        localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(next));
      }
      return next;
    });
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const me = await apiFetch<DashboardUser>('/auth/me');
      if (me.globalRole === 'FOUNDER_SUPER_ADMIN') {
        router.replace('/founder/dashboard');
        return;
      }
      setUser(me);
      const bizList = me.activeOrganization?.businesses || [];
      const membership = me.memberships?.[0];
      if (bizList.length > 0) {
        const storedBiz =
          typeof window !== 'undefined'
            ? localStorage.getItem('shopgen_selected_business_id') || ''
            : '';
        const validBiz =
          (membership?.businessId && bizList.find((b) => b.id === membership.businessId)) ||
          bizList.find((b) => b.id === storedBiz) ||
          bizList[0];
        setSelectedBusinessId((prev) =>
          prev && bizList.some((b) => b.id === prev) ? prev : validBiz.id,
        );

        const stores = validBiz.stores || [];
        const storedStore =
          typeof window !== 'undefined'
            ? localStorage.getItem('shopgen_selected_store_id') || ''
            : '';
        if (membership?.storeId) {
          setSelectedStoreId(membership.storeId);
        } else if (stores.length > 0) {
          const validStore =
            stores.find((s) => s.id === storedStore)?.id || stores[0].id;
          setSelectedStoreId((prev) =>
            prev && stores.some((s) => s.id === prev) ? prev : validStore,
          );
        }
      }
    } catch {
      clearClientTokens();
      router.replace('/login');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    if (typeof window !== 'undefined' && selectedBusinessId) {
      localStorage.setItem('shopgen_selected_business_id', selectedBusinessId);
    }
  }, [selectedBusinessId]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('shopgen_selected_store_id', selectedStoreId);
    }
  }, [selectedStoreId]);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const logout = async () => {
    const refreshToken =
      typeof window !== 'undefined' ? localStorage.getItem('shopgen_refresh_token') : null;
    try {
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify(refreshToken ? { refreshToken } : {}),
      });
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      localStorage.removeItem('shopgen_selected_business_id');
      localStorage.removeItem('shopgen_selected_store_id');
    }
    clearClientTokens();
    router.replace('/login');
  };

  const businesses = user?.activeOrganization?.businesses || [];

  return (
    <DashboardContext.Provider
      value={{
        user,
        loading,
        businesses,
        selectedBusinessId,
        setSelectedBusinessId,
        selectedStoreId,
        setSelectedStoreId,
        searchQuery,
        setSearchQuery,
        dateRange,
        setDateRange,
        favorites,
        toggleFavorite,
        moveFavorite,
        recentPages,
        searchOpen,
        setSearchOpen,
        refreshProfile,
        logout,
      }}
    >
      {children}
    </DashboardContext.Provider>
  );
}

export function useDashboard() {
  return useContext(DashboardContext);
}
