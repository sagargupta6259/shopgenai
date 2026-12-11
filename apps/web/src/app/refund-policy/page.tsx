import React from 'react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { BUSINESS_INFO } from '@/lib/business-info';

export default function RefundPolicyPage() {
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
                Refund &amp; Cancellation Policy
              </h1>
              <p className="text-xs text-slate-500">
                Last Updated: {BUSINESS_INFO.lastUpdated} • {BUSINESS_INFO.businessName} (Proprietor: {BUSINESS_INFO.proprietor})
              </p>
            </div>

            <p>
              <strong>{BUSINESS_INFO.businessName}</strong> provides a cloud-based software subscription service at{' '}
              <strong>₹{BUSINESS_INFO.monthlyPriceInr}/month (INR)</strong>, preceded by a{' '}
              <strong>{BUSINESS_INFO.freeTrialDays}-day free trial with no upfront payment</strong> so businesses can evaluate all platform features before making a payment.
            </p>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                1. Subscription Cancellation
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  Customers may cancel future subscription renewals at any time before their next billing cycle by contacting our support team at{' '}
                  <a href={`mailto:${BUSINESS_INFO.supportEmail}`} className="font-semibold text-emerald-700 underline">
                    {BUSINESS_INFO.supportEmail}
                  </a>{' '}
                  or managing their plan under <strong>Dashboard → Subscription &amp; Billing</strong>.
                </li>
                <li>
                  One-time monthly payments cover a single monthly period and do not auto-renew unless recurring billing was explicitly authorized by the account owner.
                </li>
                <li>
                  When future renewals are cancelled, your subscription will not be billed for subsequent billing periods, and paid workspace access remains active until the current paid subscription period expires (unless you explicitly trigger immediate subscription termination in the dashboard).
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                2. Refund Eligibility
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>General Policy:</strong> Because ShopGen AI provides a {BUSINESS_INFO.freeTrialDays}-day free trial with no upfront charge prior to subscription, completed <strong>₹{BUSINESS_INFO.monthlyPriceInr}</strong> monthly subscription payments are generally <strong>non-refundable</strong> once the billing cycle has commenced, subject to applicable consumer protection laws and valid refund claims below.
                </li>
                <li>
                  <strong>Duplicate Payments:</strong> If you are accidentally billed more than once for the same subscription period, the duplicate payment is eligible for a <strong>100% full refund</strong>.
                </li>
                <li>
                  <strong>Verified Erroneous Charges &amp; Failed Transactions:</strong> If an amount is debited from your account due to a technical billing error or a failed gateway transaction where subscription service was not delivered/activated (and was not automatically reversed by your bank or payment gateway), the verified erroneous charge is eligible for a <strong>100% full refund</strong>.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                3. Failed Transactions &amp; Bank Reversals
              </h2>
              <p>
                If a UPI, card, or netbanking payment fails during checkout while funds are debited from your bank account, the payment gateway or issuing bank typically reverses the amount automatically. If the reversal does not reflect in your account within your bank&apos;s standard settlement period, please contact us with your transaction reference so we can coordinate verification with the payment provider.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                4. How to Submit a Refund Request &amp; Processing Timeline
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  To request a refund for a duplicate payment or verified erroneous charge, email{' '}
                  <a href={`mailto:${BUSINESS_INFO.supportEmail}`} className="font-semibold text-emerald-700 underline">
                    {BUSINESS_INFO.supportEmail}
                  </a>{' '}
                  (or call{' '}
                  <a href={`tel:${BUSINESS_INFO.supportPhoneTel}`} className="font-semibold text-emerald-700 underline">
                    {BUSINESS_INFO.supportPhoneDisplay}
                  </a>{' '}
                  during support hours) with your registered account email, payment date, and Order / Payment Transaction ID. We encourage reporting billing issues promptly so we can investigate quickly; nothing in this policy restricts or overrides your statutory rights under applicable Indian consumer law.
                </li>
                <li>
                  <strong>Refund Processing Timeline:</strong> Once a refund claim is verified and approved, ShopGen AI initiates the refund within <strong>5–7 business days</strong> to the original payment source. The actual time for the refunded amount to reflect in your bank, card, or UPI account depends on the payment gateway provider and your issuing bank&apos;s settlement timelines.
                </li>
              </ul>
            </section>

            <section className="rounded-2xl border border-stone-200 bg-slate-50 p-5 space-y-1.5 text-xs sm:text-sm">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                5. Customer Support &amp; Merchant Contact
              </h2>
              <p><strong>Business Name:</strong> {BUSINESS_INFO.businessName} (Proprietor: {BUSINESS_INFO.proprietor})</p>
              <p><strong>Udyam Registration Number:</strong> {BUSINESS_INFO.udyamNumber}</p>
              <p><strong>Registered Address:</strong> {BUSINESS_INFO.registeredAddress}</p>
              <p>
                <strong>Support Email:</strong>{' '}
                <a href={`mailto:${BUSINESS_INFO.supportEmail}`} className="font-semibold text-emerald-700 underline">
                  {BUSINESS_INFO.supportEmail}
                </a>{' '}
                • <strong>Support Phone:</strong>{' '}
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
