import React from 'react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { BUSINESS_INFO } from '@/lib/business-info';

export default function PrivacyPage() {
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
                Privacy Policy
              </h1>
              <p className="text-xs text-slate-500">
                Last Updated: {BUSINESS_INFO.lastUpdated} • India Digital Personal Data Protection (DPDP) Act &amp; IT Act Compliant
              </p>
            </div>

            <p>
              <strong>{BUSINESS_INFO.businessName}</strong> (operated by Proprietor <strong>{BUSINESS_INFO.proprietor}</strong>, Udyam Registration: <strong>{BUSINESS_INFO.udyamNumber}</strong>) respects your privacy and is committed to protecting the personal and business information you entrust to our platform.
            </p>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                1. Information We Collect
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>Account &amp; Business Profile Data:</strong> Full name, email address, optional phone number, business/store names, GSTIN (if entered), and language/theme preferences.
                </li>
                <li>
                  <strong>Operational &amp; Accounting Data:</strong> Products, inventory batches, sales invoices, expenses, supplier records, and customer billing ledgers entered by your organization.
                </li>
                <li>
                  <strong>Payment &amp; Billing Metadata:</strong> Subscription order IDs, payment status, gateway transaction references, and tax receipts. <strong>ShopGen AI does not store your raw credit/debit card numbers, CVV, netbanking passwords, or UPI PINs</strong>; payments are processed directly by regulated payment gateway partners.
                </li>
                <li>
                  <strong>Technical &amp; Security Logs:</strong> IP address, browser user-agent, session refresh token hashes, and audit trail records required to prevent fraud and unauthorized access.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                2. How We Use Your Information
              </h2>
              <p>
                We use collected data strictly to operate your multi-store workspace, authenticate users, verify ₹{BUSINESS_INFO.monthlyPriceInr}/month subscription payments, generate business analytics and AI recommendations requested by you, send transactional security/billing notifications, and comply with applicable Indian legal and tax obligations. We never sell your personal or business records to third-party data brokers.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                3. Security, Encryption &amp; Multi-Tenant Isolation
              </h2>
              <p>
                Account passwords are hashed using <strong>Argon2id</strong>. Third-party integration secrets and two-factor authentication keys are encrypted at rest using <strong>AES-256-GCM</strong>. Customer workspaces are isolated using backend role-based access control (RBAC) and PostgreSQL Row-Level Security (RLS) policies.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                4. Cookies &amp; Third-Party Service Providers
              </h2>
              <p>
                ShopGen AI uses strictly necessary <code>HttpOnly</code> authentication cookies and local workspace preferences (such as selected store, language, and theme). When you use payment checkout, AI advisor features, transactional email, or optional WhatsApp/ad integrations, only the minimum data necessary to fulfill that request is transmitted over HTTPS to the respective service provider.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                5. Data Export, Retention &amp; Account Deletion Rights
              </h2>
              <p>
                In line with the Digital Personal Data Protection Act (India), authenticated account owners may export their account profile data from <strong>Dashboard → Settings</strong> and billing summaries from <strong>Dashboard → Subscription &amp; Billing</strong>, or request account deactivation/deletion via Settings or by emailing{' '}
                <a href={`mailto:${BUSINESS_INFO.supportEmail}`} className="font-semibold text-emerald-700 underline">
                  {BUSINESS_INFO.supportEmail}
                </a>
                . Statutory financial and security audit records are retained only to the extent required by applicable law.
              </p>
            </section>

            <section className="rounded-2xl border border-stone-200 bg-slate-50 p-5 space-y-1.5 text-xs sm:text-sm">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                6. Grievance Officer &amp; Privacy Contact
              </h2>
              <p><strong>Grievance Officer / Proprietor:</strong> {BUSINESS_INFO.proprietor}</p>
              <p><strong>Business Name:</strong> {BUSINESS_INFO.businessName} ({BUSINESS_INFO.businessType})</p>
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
