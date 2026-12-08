import React from 'react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';

export default function TermsPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white">
      <PublicNavbar />
      <main className="flex-1 py-16">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-5 text-sm text-slate-700 leading-relaxed">
          <h1 className="text-3xl font-extrabold text-slate-950">Terms & Conditions</h1>
          <h2 className="text-lg font-bold text-slate-900">1. Single Subscription Plan & Free Trial</h2>
          <p>
            ShopGen AI offers a 10-day free trial upon verified registration (one trial per account), followed by the ShopGen AI All Access subscription at ₹299/month (INR). Customers are never charged automatically without explicit consent.
          </p>
          <h2 className="text-lg font-bold text-slate-900">2. Advertising & Payments</h2>
          <p>
            Ad spend on Meta or Google is billed directly by the respective ad network to the customer&apos;s connected ad account and is separate from the ₹299/month ShopGen AI subscription. AI never spends ad budgets without owner approval.
          </p>
          <h2 className="text-lg font-bold text-slate-900">3. Financial Audit Integrity</h2>
          <p>
            Financial transactions, COGS snapshots, and billing records are preserved in audit logs to maintain accounting integrity.
          </p>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
