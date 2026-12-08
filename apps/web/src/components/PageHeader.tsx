'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight, Star } from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { useI18n } from '@/lib/i18n';
import { resolveRouteMeta } from '@/lib/navigation';

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  const pathname = usePathname();
  const { favorites, toggleFavorite } = useDashboard();
  const { lang, t } = useI18n();
  const hi = lang === 'hi';

  const meta = resolveRouteMeta(pathname);
  const isPinned = favorites.includes(meta.href);

  return (
    <div className="flex flex-col gap-3">
      {/* Compact Breadcrumbs */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
        <Link href="/dashboard" className="hover:text-emerald-700 font-medium">
          {hi ? 'होम' : 'Home'}
        </Link>
        {meta.module.id !== 'dashboard' && (
          <>
            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
            <Link href={meta.module.hubHref} className="hover:text-emerald-700 font-medium">
              {hi ? meta.module.titleHi : meta.module.titleEn}
            </Link>
          </>
        )}
        {meta.subItem && (
          <>
            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
            <span className="font-semibold text-slate-800">
              {hi ? meta.subItem.titleHi : meta.subItem.titleEn}
            </span>
          </>
        )}
      </nav>

      {/* Consistent Heading Row + Pin Button + Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-950 truncate">{title}</h1>
            <button
              type="button"
              onClick={() => toggleFavorite(meta.href)}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold border transition ${
                isPinned
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-stone-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-800'
              }`}
              title={isPinned ? t('unpinPage') : t('pinPage')}
            >
              <Star className={`h-3 w-3 ${isPinned ? 'fill-amber-400 text-amber-500' : ''}`} />
              <span>{isPinned ? t('unpinPage') : t('pinPage')}</span>
            </button>
          </div>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </div>
    </div>
  );
}
