import React from 'react';
import Link from 'next/link';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { BUSINESS_INFO } from '@/lib/business-info';

export default function TermsPage() {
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

            <div className="border-b border-stone-200 pb-5 space-y-1.5">
              <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-950">
                Terms &amp; Conditions
              </h1>
              <p className="text-xs text-slate-500">
                Last Updated: {BUSINESS_INFO.lastUpdated} • Operated by {BUSINESS_INFO.businessName} (Proprietor: {BUSINESS_INFO.proprietor})
              </p>
            </div>

            <p>
              These Terms &amp; Conditions (&ldquo;Terms&rdquo;) govern your access to and use of the{' '}
              <strong>{BUSINESS_INFO.businessName}</strong> software-as-a-service platform, operated by{' '}
              <strong>{BUSINESS_INFO.proprietor}</strong> as a {BUSINESS_INFO.businessType} registered in India (Udyam Registration: <strong>{BUSINESS_INFO.udyamNumber}</strong>). By registering for an account or using ShopGen AI, you agree to these Terms.
            </p>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                1. Account Registration &amp; Eligibility
              </h2>
              <p>
                To use ShopGen AI, you must provide accurate business and contact details, maintain a valid email address, and create a strong password. You are responsible for safeguarding your login credentials, two-factor authentication codes, and all activity performed under your organization&apos;s workspace and staff accounts.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                2. Software Usage &amp; Permitted Purpose
              </h2>
              <p>
                ShopGen AI grants you a limited, non-exclusive, non-transferable, revocable license to use our cloud software for legitimate retail, wholesale, agency, and small-business operations (including billing, inventory, profit tracking, payment reminders, and AI business tools). You agree not to misuse the platform for unlawful activities, spam, unauthorized scraping, or attempts to bypass multi-tenant security boundaries.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                3. Free Trial ({BUSINESS_INFO.freeTrialDays} Days)
              </h2>
              <p>
                Eligible new business accounts receive a <strong>{BUSINESS_INFO.freeTrialDays}-day free trial</strong> with no upfront payment required. One free trial is permitted per business/phone identity. Customers are never charged automatically at the end of the free trial without their explicit consent.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                4. Subscription &amp; Billing (₹{BUSINESS_INFO.monthlyPriceInr}/Month)
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>Single Plan:</strong> ShopGen AI offers a single <strong>All Access</strong> plan priced at <strong>₹{BUSINESS_INFO.monthlyPriceInr}/month (INR)</strong>, inclusive of applicable taxes and with no hidden platform charges.
                </li>
                <li>
                  <strong>Founder Accounts:</strong> Authorized ShopGen AI Founder accounts receive lifetime free platform access.
                </li>
                <li>
                  <strong>Third-Party Spend Separate:</strong> External advertising budgets (such as Meta Ads or Google Ads) and third-party telecom/messaging charges are billed directly by those respective providers to your connected accounts and are separate from your ₹{BUSINESS_INFO.monthlyPriceInr}/month ShopGen AI subscription.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                5. Customer Responsibilities
              </h2>
              <p>
                You retain ownership of your business records, product catalogs, invoices, and customer data entered into ShopGen AI. You are solely responsible for verifying the accuracy of your tax/GST invoices, accounting entries, AI-generated recommendations or ad copy before publishing, and obtaining required customer consent before sending WhatsApp or email payment reminders.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                6. Account &amp; Subscription Cancellation
              </h2>
              <p>
                You may cancel future subscription renewals or request account deactivation from your dashboard settings/billing page or by contacting{' '}
                <a href={`mailto:${BUSINESS_INFO.supportEmail}`} className="font-semibold text-emerald-700 underline">
                  {BUSINESS_INFO.supportEmail}
                </a>
                . Refund eligibility and cancellation terms are governed by our{' '}
                <Link href="/refund-policy" className="font-semibold text-emerald-700 underline">
                  Refund &amp; Cancellation Policy
                </Link>
                .
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                7. Data Protection &amp; Tenant Isolation
              </h2>
              <p>
                We process business and personal data in accordance with our{' '}
                <Link href="/privacy" className="font-semibold text-emerald-700 underline">
                  Privacy Policy
                </Link>{' '}
                and applicable Indian data protection laws. Each organization&apos;s workspace is logically isolated via role-based access controls and database tenant boundaries. Authenticated owners can export their profile and billing summaries from the dashboard.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                8. Service Limitations &amp; Governing Law
              </h2>
              <p>
                ShopGen AI is provided on an &ldquo;as-is&rdquo; and &ldquo;as-available&rdquo; basis. While we strive for high availability and accurate AI insights, AI outputs are advisory and do not constitute certified legal, tax, or chartered accounting advice. Scheduled maintenance or third-party cloud/API outages may occasionally affect availability. These Terms are governed by the laws of India, with jurisdiction in Jharkhand, India, without prejudice to statutory consumer protections.
              </p>
            </section>

            <section className="rounded-2xl border border-stone-200 bg-slate-50 p-5 space-y-1.5 text-xs sm:text-sm">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                9. Business Contact Information
              </h2>
              <p><strong>Business Name:</strong> {BUSINESS_INFO.businessName}</p>
              <p><strong>Proprietor:</strong> {BUSINESS_INFO.proprietor} ({BUSINESS_INFO.businessType})</p>
              <p><strong>Udyam Registration Number:</strong> {BUSINESS_INFO.udyamNumber}</p>
              <p><strong>Registered Address:</strong> {BUSINESS_INFO.registeredAddress}</p>
              <p>
                <strong>Email:</strong>{' '}
                <a href={`mailto:${BUSINESS_INFO.supportEmail}`} className="font-semibold text-emerald-700 underline">
                  {BUSINESS_INFO.supportEmail}
                </a>{' '}
                • <strong>Phone:</strong>{' '}
                <a href={`tel:${BUSINESS_INFO.supportPhoneTel}`} className="font-semibold text-emerald-700 underline">
                  {BUSINESS_INFO.supportPhoneDisplay}
                </a>
              </p>
              <p className="text-xs text-slate-500">Support Hours: {BUSINESS_INFO.supportHours}</p>
            </section>
          </div>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
