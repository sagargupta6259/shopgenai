'use client';

import React from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen flex items-center justify-center bg-[#f7f6f2] px-4 text-slate-900">
        <div className="max-w-md w-full rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-sm space-y-4">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center text-xl font-bold">
            !
          </div>
          <h1 className="text-xl font-bold text-slate-950">Something went wrong</h1>
          <p className="text-sm text-slate-600">
            ShopGen AI encountered an unexpected display error. Your business records remain safe.
          </p>
          {error?.digest && (
            <p className="text-[11px] font-mono text-slate-400">Ref: {error.digest}</p>
          )}
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => reset()}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition"
            >
              Try Again
            </button>
            <a
              href="/"
              className="rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-stone-50 transition"
            >
              Back Home
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
