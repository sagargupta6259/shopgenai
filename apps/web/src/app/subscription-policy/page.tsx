import React from 'react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { BUSINESS_INFO } from '@/lib/business-info';

export default function SubscriptionPolicyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#f7f6f2]">
      <PublicNavbar />
      <main className="flex-1 py-14">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 space-y-6 rounded-2xl border border-stone-200 bg-white p-8 shadow-2xs">
          {!BUSINESS_INFO.policiesApprovedForPublish && (
            <div className="inline-block rounded-lg bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-800">
              DRAFT — PENDING FINAL PROPRIETOR APPROVAL BEFORE PUBLIC DEPLOYMENT
            </div>
          )}
          <h1 className="text-3xl font-extrabold text-slate-950">Subscription Policy</h1>
          <ul className="list-disc pl-5 space-y-2.5 text-sm text-slate-700">
            <li><strong>Single Plan:</strong> ShopGen AI All Access costs <strong>₹299/month INR</strong> (29,900 paise). There are no hidden tiers.</li>
            <li><strong>10-Day Free Trial:</strong> New verified accounts receive 10 days of full access. Auto-renewal is never enabled without explicit owner consent.</li>
            <li><strong>Third-Party Spend Separate:</strong> Meta/Google advertising spend and WhatsApp/SMS carrier fees are billed directly by those platforms and are separate from your ₹299 ShopGen AI subscription.</li>
            <li><strong>Expiry &amp; Data Preservation:</strong> If a trial or subscription expires, premium operations pause while billing, settings, and data export remain accessible.</li>
          </ul>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
