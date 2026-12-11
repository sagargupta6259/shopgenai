import React from 'react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { BUSINESS_INFO } from '@/lib/business-info';

export default function DataDeletionPage() {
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
          <h1 className="text-3xl font-extrabold text-slate-950">Data Deletion Policy</h1>
          <p className="text-sm text-slate-700 leading-relaxed">
            You may export your personal and business data or request account deletion anytime from <strong>Dashboard → Settings</strong> or by emailing <strong>shopgenai31@gmail.com</strong>. Upon verified deletion, personal identifiers are anonymized and active sessions are revoked while retaining statutory financial/audit records only as required by applicable law.
          </p>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
