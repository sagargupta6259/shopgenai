'use client';

import React, { useEffect, useState } from 'react';
import { QrCode } from 'lucide-react';
import { apiFetch, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export function DynamicOrdersFeed() {
  const { L } = useI18n();
  const [orders, setOrders] = useState<any[]>([]);
  const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'CAPTURED' | 'EXPIRED' | 'FAILED'>('ALL');

  useEffect(() => {
    const qs = filter === 'ALL' ? '' : `?status=${filter}`;
    apiFetch(`/founder/dynamic-orders${qs}`)
      .then((res) => setOrders(res || []))
      .catch(() => {});
  }, [filter]);

  return (
    <div className="min-w-0 max-w-full rounded-2xl border border-emerald-950/10 bg-white p-4 sm:p-5 space-y-4 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
            <QrCode className="h-4 w-4 text-emerald-600" />
            {L('Dynamic UPI Payment Orders (Gateway-Verified)', 'डायनामिक UPI पेमेंट ऑर्डर (गेटवे-सत्यापित)')}
          </h2>
          <p className="text-xs text-slate-500">
            {L(
              'Order-bound ₹299 payments verified automatically via Razorpay signed webhooks & server status checks',
              'Razorpay हस्ताक्षरित वेबहुक और सर्वर स्थिति जांच से स्वचालित रूप से सत्यापित ₹299 ऑर्डर-बाउंड भुगतान',
            )}
          </p>
        </div>

        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value as any)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800"
        >
          <option value="ALL">{L('All Orders', 'सभी ऑर्डर')}</option>
          <option value="CAPTURED">{L('Captured (Verified)', 'कैप्चर्ड (सत्यापित)')}</option>
          <option value="PENDING">{L('Pending', 'लंबित')}</option>
          <option value="EXPIRED">{L('Expired', 'समाप्त')}</option>
          <option value="FAILED">{L('Failed / Rejected', 'असफल / अस्वीकृत')}</option>
        </select>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr>
              <th className="px-3 py-2.5">{L('Organization / Shop', 'संगठन / दुकान')}</th>
              <th className="px-3 py-2.5">{L('Order ID', 'ऑर्डर ID')}</th>
              <th className="px-3 py-2.5">{L('Gateway Payment ID', 'गेटवे पेमेंट ID')}</th>
              <th className="px-3 py-2.5">{L('Amount', 'राशि')}</th>
              <th className="px-3 py-2.5">{L('Status', 'स्थिति')}</th>
              <th className="px-3 py-2.5">{L('Created', 'बनाया गया')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {orders.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                  {L('No subscription payment orders yet.', 'अभी तक कोई सब्सक्रिप्शन पेमेंट ऑर्डर नहीं है।')}
                </td>
              </tr>
            ) : (
              orders.map((o) => (
                <tr key={o.id}>
                  <td className="px-3 py-3 font-semibold text-slate-900">
                    {o.organization?.businesses?.[0]?.name || o.organization?.name || '—'}
                  </td>
                  <td className="px-3 py-3 font-mono text-slate-800">{o.internalOrderId || o.providerOrderId || '—'}</td>
                  <td className="px-3 py-3 font-mono text-slate-500">{o.providerPaymentId || '—'}</td>
                  <td className="px-3 py-3 font-bold text-slate-950">{formatInr(o.amount)}</td>
                  <td className="px-3 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        o.status === 'CAPTURED'
                          ? 'bg-emerald-50 text-emerald-700'
                          : o.status === 'PENDING'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {o.status}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-slate-500">
                    {new Date(o.createdAt).toLocaleString('en-IN')}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
