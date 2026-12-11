import React from 'react';
import Link from 'next/link';
import { Cloud, CheckCircle2, Mail, Phone, ShieldCheck } from 'lucide-react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { BUSINESS_INFO } from '@/lib/business-info';

export default function ShippingAndDeliveryPolicyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#f7f6f2]">
      <PublicNavbar />
      <main className="flex-1 py-14 sm:py-16">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl border border-stone-200 bg-white p-6 sm:p-10 shadow-sm space-y-6 text-sm text-slate-700 leading-relaxed">
            {!BUSINESS_INFO.policiesApprovedForPublish && (
              <div className="inline-block rounded-lg bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-800">
                DRAFT — PENDING FINAL PROPRIETOR APPROVAL BEFORE PUBLIC DEPLOYMENT
              </div>
            )}

            <div className="border-b border-stone-200 pb-5 space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-700">
                <Cloud className="h-3.5 w-3.5" />
                Digital SaaS Service Delivery
              </div>
              <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-950">
                Shipping &amp; Delivery Policy
              </h1>
              <p className="text-xs text-slate-500">
                Last Updated: {BUSINESS_INFO.lastUpdated} • {BUSINESS_INFO.businessName} ({BUSINESS_INFO.businessType})
              </p>
            </div>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                1. No Physical Shipping (100% Cloud-Based SaaS)
              </h2>
              <p>
                <strong>{BUSINESS_INFO.businessName}</strong> operates in the{' '}
                <strong>{BUSINESS_INFO.businessCategory}</strong> category and provides{' '}
                {BUSINESS_INFO.businessModel.toLowerCase()} Because ShopGen AI is a purely digital, cloud-hosted software-as-a-service (SaaS) platform,{' '}
                <strong>we do not sell, pack, dispatch, or ship any physical products or tangible goods</strong>. No courier, freight, or physical shipping charges apply to any order.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                2. Free Trial Access Delivery
              </h2>
              <p>
                New customers can register online at{' '}
                <Link href="/register" className="font-semibold text-emerald-700 underline">
                  /register
                </Link>{' '}
                to receive a <strong>{BUSINESS_INFO.freeTrialDays}-day free trial</strong> with no upfront payment required. Software access is delivered digitally through our web dashboard once account registration and required account verification steps are completed.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                3. Paid Subscription Activation &amp; Digital Delivery Timeline
              </h2>
              <ul className="space-y-2 pt-1">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>Online Software Access:</strong> Paid subscriptions (<strong>₹{BUSINESS_INFO.monthlyPriceInr}/month INR</strong>) are delivered electronically by activating your organization&apos;s cloud workspace on the ShopGen AI web application.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>Verification &amp; Activation Window:</strong> Subscription access is activated after successful payment confirmation and cryptographic server-side verification from our payment gateway partner. While gateway confirmation typically completes within a few minutes, banking or network delays may occasionally take longer.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>Digital Payment Receipts:</strong> Once a ₹{BUSINESS_INFO.monthlyPriceInr} subscription payment is captured and verified, a downloadable PDF receipt is made available inside <strong>Dashboard → Subscription &amp; Billing</strong>.
                  </span>
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                4. Delay or Non-Activation Support
              </h2>
              <p>
                If your payment has been debited from your bank/UPI/card account and your ShopGen AI subscription status does not update after gateway confirmation, please contact our customer support team with your registered email address and Order/Transaction ID so we can verify and resolve the issue promptly.
              </p>
            </section>

            <section className="rounded-2xl border border-stone-200 bg-slate-50 p-5 space-y-2 text-xs sm:text-sm">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Merchant &amp; Support Contact Details
              </div>
              <p>
                <strong>Business Name:</strong> {BUSINESS_INFO.businessName} (Proprietor: {BUSINESS_INFO.proprietor})
              </p>
              <p>
                <strong>Udyam Registration:</strong> {BUSINESS_INFO.udyamNumber}
              </p>
              <p>
                <strong>Registered Address:</strong> {BUSINESS_INFO.registeredAddress}
              </p>
              <div className="flex flex-wrap gap-4 pt-1">
                <a
                  href={`mailto:${BUSINESS_INFO.supportEmail}`}
                  className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 hover:underline"
                >
                  <Mail className="h-4 w-4" />
                  {BUSINESS_INFO.supportEmail}
                </a>
                <a
                  href={`tel:${BUSINESS_INFO.supportPhoneTel}`}
                  className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 hover:underline"
                >
                  <Phone className="h-4 w-4" />
                  {BUSINESS_INFO.supportPhoneDisplay}
                </a>
              </div>
              <p className="text-xs text-slate-500">
                Support Hours: {BUSINESS_INFO.supportHours}
              </p>
            </section>
          </div>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
