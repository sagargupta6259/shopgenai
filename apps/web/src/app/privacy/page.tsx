import React from 'react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';

export default function PrivacyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white">
      <PublicNavbar />
      <main className="flex-1 py-16">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-5 text-sm text-slate-700 leading-relaxed">
          <h1 className="text-3xl font-extrabold text-slate-950">Privacy Policy (DPDP & GDPR Ready)</h1>
          <p>
            ShopGen AI processes business and customer records strictly within isolated tenant boundaries enforced by backend RBAC middleware and PostgreSQL Row-Level Security.
          </p>
          <h2 className="text-lg font-bold text-slate-900">1. Data Protection & Encryption</h2>
          <p>
            Passwords are hashed using Argon2id. Third-party OAuth tokens and API secrets are encrypted at rest using AES-256-GCM.
          </p>
          <h2 className="text-lg font-bold text-slate-900">2. Your Rights (India DPDP Act / GDPR)</h2>
          <p>
            Authorized account owners can export their account data or request account deactivation directly from the Settings module.
          </p>
          <h2 className="text-lg font-bold text-slate-900">3. Messaging Compliance</h2>
          <p>
            Payment recovery reminders via WhatsApp and Email require owner approval, respect customer opt-in/opt-out preferences, and never use aggressive language.
          </p>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
