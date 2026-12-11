import React from 'react';
import { PublicFooter, PublicNavbar } from '@/components/PublicLayout';
import { BUSINESS_INFO } from '@/lib/business-info';

export default function AcceptableUsePage() {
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
          <h1 className="text-3xl font-extrabold text-slate-950">Acceptable Use Policy</h1>
          <ul className="list-disc pl-5 space-y-2 text-sm text-slate-700">
            <li>Customers must obtain valid opt-in consent before sending WhatsApp payment reminders or promotional messages.</li>
            <li>Harassing, threatening, or unsolicited bulk messaging is strictly prohibited.</li>
            <li>Attempting to bypass tenant isolation, brute-force OTPs, or inject malicious payloads is prohibited and logged.</li>
          </ul>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
