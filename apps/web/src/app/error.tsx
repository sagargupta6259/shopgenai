'use client';

import React from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f7f6f2] px-4 text-slate-900">
      <div className="max-w-md w-full rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-sm space-y-4">
        <div className="mx-auto h-11 w-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h2 className="text-lg font-bold text-slate-950">Unable to load this page</h2>
        <p className="text-xs text-slate-600 leading-relaxed">
          A temporary error interrupted rendering. Click retry below or return to your home screen.
        </p>
        {error?.digest && (
          <div className="text-[11px] font-mono text-slate-400">Error ID: {error.digest}</div>
        )}
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Retry
          </button>
          <Link
            href="/"
            className="rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-stone-50 transition"
          >
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
