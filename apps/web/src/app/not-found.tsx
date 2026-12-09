import React from 'react';
import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f7f6f2] px-4 text-slate-900">
      <div className="max-w-md w-full rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm space-y-4">
        <div className="text-xs font-bold uppercase tracking-widest text-emerald-700">404 • ShopGen AI</div>
        <h1 className="text-2xl font-extrabold text-slate-950">Page Not Found</h1>
        <p className="text-sm text-slate-600">
          The page or workspace route you requested does not exist or has been moved.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <Link
            href="/dashboard"
            className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 transition"
          >
            Go to Dashboard
          </Link>
          <Link
            href="/"
            className="rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-stone-50 transition"
          >
            Public Home
          </Link>
        </div>
      </div>
    </div>
  );
}
