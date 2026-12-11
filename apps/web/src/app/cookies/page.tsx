import React from 'react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { BUSINESS_INFO } from '@/lib/business-info';

export default function CookiePolicyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#f7f6f2]">
      <PublicNavbar />
      <main className="flex-1 py-14">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 space-y-5 rounded-2xl border border-stone-200 bg-white p-8 shadow-2xs">
          {!BUSINESS_INFO.policiesApprovedForPublish && (
            <div className="inline-block rounded-lg bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-800">
              DRAFT — PENDING FINAL PROPRIETOR APPROVAL BEFORE PUBLIC DEPLOYMENT
            </div>
          )}
          <h1 className="text-3xl font-extrabold text-slate-950">Cookie Policy</h1>
          <p className="text-sm text-slate-700 leading-relaxed">
            ShopGen AI uses strictly necessary <code>HttpOnly</code> authentication cookies (<code>shopgen_access_token</code>, <code>shopgen_refresh_token</code>) and local workspace preferences (selected business/store, language, sidebar state). We do not sell cookie data to third-party ad networks.
          </p>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
