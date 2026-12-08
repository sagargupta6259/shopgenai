'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, RefreshCw } from 'lucide-react';

export const PREMIUM_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Counts smoothly to `value` via requestAnimationFrame and always settles on the exact backend value.
 * Re-animates smoothly only when the numeric value changes.
 */
export function AnimatedNumber({
  value,
  formatter,
  durationMs = 420,
}: {
  value: number;
  formatter?: (val: number) => string;
  durationMs?: number;
}) {
  const prefersReduced = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [displayValue, setDisplayValue] = useState(safeTarget);
  const prevTargetRef = useRef<number>(safeTarget);

  useEffect(() => {
    const startVal = prevTargetRef.current;
    if (prefersReduced || startVal === safeTarget) {
      prevTargetRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    let frameId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic-out easing for responsive SaaS feel
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startVal + (safeTarget - startVal) * eased;
      setDisplayValue(current);

      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        prevTargetRef.current = safeTarget;
        setDisplayValue(safeTarget);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frameId);
      prevTargetRef.current = safeTarget;
    };
  }, [safeTarget, durationMs, prefersReduced]);

  if (formatter) {
    return <>{formatter(displayValue)}</>;
  }
  return <>{Math.round(displayValue).toLocaleString('en-IN')}</>;
}

/**
 * Coordinated container for staggered KPI cards or feature grids.
 */
export function StaggerGrid({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.035,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerCard({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 10 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.24, ease: PREMIUM_EASE },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Animated confirmation alert shown only after real backend confirmation.
 */
export function SuccessToastBanner({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss?: () => void;
}) {
  return (
    <AnimatePresence>
      {message && (
        <motion.div
          key={message}
          initial={{ opacity: 0, y: -8, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.99 }}
          transition={{ duration: 0.2, ease: PREMIUM_EASE }}
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/95 px-4 py-2.5 text-xs font-medium text-emerald-900 shadow-xs"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center gap-2.5">
            <motion.span
              initial={{ scale: 0.5, rotate: -12 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 460, damping: 24 }}
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white"
            >
              <Check className="h-3.5 w-3.5 stroke-[2.6]" />
            </motion.span>
            <span>{message}</span>
          </div>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-950"
            >
              Dismiss
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const CONFETTI_PARTICLES = [
  { x: -120, y: -55, rotate: -45, color: '#7c3aed' },
  { x: -85, y: -80, rotate: 30, color: '#10b981' },
  { x: -50, y: -95, rotate: -20, color: '#4f46e5' },
  { x: -20, y: -70, rotate: 55, color: '#f59e0b' },
  { x: 18, y: -90, rotate: -35, color: '#6d28d9' },
  { x: 52, y: -82, rotate: 42, color: '#10b981' },
  { x: 88, y: -68, rotate: -50, color: '#ec4899' },
  { x: 122, y: -48, rotate: 28, color: '#4f46e5' },
  { x: -100, y: -32, rotate: 65, color: '#f59e0b' },
  { x: 105, y: -28, rotate: -60, color: '#7c3aed' },
  { x: -34, y: -110, rotate: 18, color: '#3b82f6' },
  { x: 36, y: -108, rotate: -18, color: '#10b981' },
];

/**
 * Restrained celebratory burst used strictly once for real business milestones
 * (e.g., first sale, first product, first invoice, new business setup).
 */
export function MilestoneCelebration({ triggerKey }: { triggerKey: number }) {
  const prefersReduced = useReducedMotion();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!triggerKey || prefersReduced) return;
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), 1050);
    return () => clearTimeout(timer);
  }, [triggerKey, prefersReduced]);

  if (!visible || prefersReduced) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-24 z-50 flex justify-center overflow-visible"
    >
      <div className="relative h-0 w-0">
        {CONFETTI_PARTICLES.map((p, idx) => (
          <motion.span
            key={`${triggerKey}-${idx}`}
            initial={{ opacity: 1, x: 0, y: 0, scale: 0.7, rotate: 0 }}
            animate={{
              opacity: [1, 1, 0],
              x: p.x,
              y: [0, p.y, p.y + 42],
              scale: [0.7, 1.05, 0.85],
              rotate: p.rotate,
            }}
            transition={{ duration: 0.95, ease: PREMIUM_EASE }}
            style={{ backgroundColor: p.color }}
            className="absolute h-2 w-2 rounded-[2px] shadow-xs"
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Layout-accurate shimmer skeleton for dashboard overview.
 */
export function DashboardOverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-48 rounded-lg sg-skeleton" />
          <div className="h-3.5 w-80 max-w-full rounded-md sg-skeleton" />
        </div>
        <div className="flex gap-2">
          <div className="h-9 w-32 rounded-xl sg-skeleton" />
          <div className="h-9 w-36 rounded-xl sg-skeleton" />
        </div>
      </div>
      <div className="h-20 rounded-2xl border border-indigo-100/70 bg-white p-4 flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl sg-skeleton shrink-0" />
        <div className="space-y-2 flex-1">
          <div className="h-3 w-36 rounded sg-skeleton" />
          <div className="h-4 w-3/4 rounded sg-skeleton" />
        </div>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[...Array(8)].map((_, i) => (
          <div key={i} className="rounded-2xl border border-indigo-100/80 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-24 rounded sg-skeleton" />
              <div className="h-8 w-8 rounded-lg sg-skeleton" />
            </div>
            <div className="h-6 w-28 rounded-md sg-skeleton" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 h-80 rounded-2xl border border-indigo-100/80 bg-white p-5 space-y-4">
          <div className="h-4 w-48 rounded sg-skeleton" />
          <div className="h-64 w-full rounded-xl sg-skeleton" />
        </div>
        <div className="h-80 rounded-2xl border border-indigo-100/80 bg-white p-5 space-y-4">
          <div className="h-4 w-40 rounded sg-skeleton" />
          <div className="h-64 w-full rounded-xl sg-skeleton" />
        </div>
      </div>
    </div>
  );
}

/**
 * Reusable shimmer table rows when fetching lists.
 */
export function TableRowsSkeleton({ cols = 6, rows = 4 }: { cols?: number; rows?: number }) {
  return (
    <>
      {[...Array(rows)].map((_, r) => (
        <tr key={r}>
          {[...Array(cols)].map((__, c) => (
            <td key={c} className="px-4 py-3.5">
              <div className={`h-3.5 rounded sg-skeleton ${c === 0 ? 'w-32' : 'w-20'}`} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/**
 * Refined empty or error state panel with optional CTA / retry action.
 */
export function EmptyStatePanel({
  icon,
  title,
  description,
  action,
  onRetry,
  dark = false,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  onRetry?: () => void;
  dark?: boolean;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: PREMIUM_EASE }}
      className={`flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-8 text-center ${
        dark
          ? 'border-zinc-800 bg-[#11161D] text-slate-200'
          : 'border-emerald-200/80 bg-gradient-to-b from-emerald-50/40 to-white'
      }`}
    >
      <div
        className={`mb-3 flex h-11 w-11 items-center justify-center rounded-2xl shadow-xs ${
          dark ? 'bg-amber-500/15 text-amber-400' : 'bg-emerald-100/80 text-emerald-700'
        }`}
      >
        {icon}
      </div>
      <div className={`text-sm font-bold ${dark ? 'text-white' : 'text-slate-900'}`}>{title}</div>
      <p className={`mt-1 max-w-sm text-xs leading-relaxed ${dark ? 'text-slate-400' : 'text-slate-500'}`}>{description}</p>
      {(action || onRetry) && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {action}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className={`sg-btn inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                dark
                  ? 'border-zinc-700 bg-[#090C10] text-slate-200 hover:bg-zinc-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
}
