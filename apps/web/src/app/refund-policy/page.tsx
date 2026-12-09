import React from 'react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';

export default function RefundPolicyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#f7f6f2]">
      <PublicNavbar />
      <main className="flex-1 py-14">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 space-y-6 rounded-2xl border border-stone-200 bg-white p-8 shadow-2xs">
          <div className="inline-block rounded-lg bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-800">
            DRAFT — PENDING FOUNDER &amp; QUALIFIED LEGAL REVIEW
          </div>
          <h1 className="text-3xl font-extrabold text-slate-950">Refund &amp; Cancellation Policy</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            ShopGen AI offers a single <strong>All Access</strong> subscription plan at <strong>₹299/month (INR)</strong>, preceded by an automatic <strong>10-day free trial</strong> upon email verification. No payment details are required to start the trial.
          </p>
          <section className="space-y-2 text-sm text-slate-700">
            <h2 className="text-base font-bold text-slate-900">1. Cancellation</h2>
            <p>
              Business owners may cancel their ₹299/month subscription at any time from <strong>Dashboard → Subscription &amp; Billing</strong>. Cancellation stops future renewals while preserving your business data for export.
            </p>
          </section>
          <section className="space-y-2 text-sm text-slate-700">
            <h2 className="text-base font-bold text-slate-900">2. Refunds</h2>
            <p>
              If you were charged in error or experienced a verified billing failure, contact <strong>shopgenai31@gmail.com</strong> within 7 days of the transaction with your Order ID. Approved refunds are processed back to the original Razorpay payment method within 5–7 business days.
            </p>
          </section>
          <p className="text-xs text-slate-500 pt-4 border-t border-stone-200">
            Legal Entity: [FOUNDER_LEGAL_ENTITY_NAME] • Registered Address: [REGISTERED_ADDRESS_PLACEHOLDER] • GSTIN: [GSTIN_IF_APPLICABLE]
          </p>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
