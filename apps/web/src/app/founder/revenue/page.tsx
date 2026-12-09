'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { Download, Search } from 'lucide-react';
import { FounderShell } from '@/components/FounderShell';
import { DynamicOrdersFeed } from '@/components/DynamicOrdersFeed';
import { apiFetch, downloadAuthenticatedFile, formatInr } from '@/lib/api';

type RevTab = 'ALL' | 'CAPTURED' | 'PENDING' | 'FAILED' | 'REFUNDED' | 'INVOICES' | 'REPORT';

export default function FounderRevenuePage() {
  const [data, setData] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [tab, setTab] = useState<RevTab>('ALL');
  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    setErr('');
    try {
      const [rev, an] = await Promise.all([
        apiFetch('/founder/revenue'),
        apiFetch('/founder/analytics').catch(() => null),
      ]);
      setData(rev);
      setAnalytics(an);
    } catch (e: any) {
      setErr(e?.message || 'Could not load revenue & payments');
    }
  }

  useEffect(() => {
    load();
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const q = sp.get('search');
      const t = sp.get('tab');
      if (q) setSearch(q);
      if (t === 'invoices') setTab('INVOICES');
    }
  }, []);

  async function refund(paymentId: string) {
    const reason = prompt('Enter mandatory refund reason for financial audit trail:');
    if (!reason?.trim()) return;
    setErr('');
    try {
      await apiFetch(`/founder/payments/${paymentId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setMsg('Payment marked as refunded in financial audit log.');
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Refund failed');
    }
  }

  const summary = data?.summary || {};
  const payments: any[] = data?.payments || [];
  const invoices: any[] = data?.recentInvoices || [];

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (tab === 'CAPTURED' && p.status !== 'CAPTURED') return false;
      if (tab === 'PENDING' && p.status !== 'PENDING') return false;
      if (tab === 'FAILED' && p.status !== 'FAILED') return false;
      if (tab === 'REFUNDED' && p.status !== 'REFUNDED') return false;
      if (!q) return true;
      return `${p.organization?.name || ''} ${p.internalOrderId || ''} ${p.providerPaymentId || ''} ${p.providerOrderId || ''} ${p.status}`
        .toLowerCase()
        .includes(q);
    });
  }, [payments, tab, search]);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter((inv) =>
      `${inv.invoiceNumber} ${inv.organization?.name || ''} ${inv.customer?.name || ''} ${inv.status}`
        .toLowerCase()
        .includes(q),
    );
  }, [invoices, search]);

  async function exportRevenueCsv() {
    setErr('');
    try {
      await downloadAuthenticatedFile(
        '/founder/reports/export?type=payments',
        `shopgen-founder-payments-${new Date().toISOString().slice(0, 10)}.csv`,
      );
      setMsg('Revenue & payments CSV report exported (audit logged).');
    } catch (e: any) {
      setErr(e?.message || 'Export failed');
    }
  }

  return (
    <FounderShell>
      <div className="space-y-5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-950">Revenue &amp; Payments</h1>
            <p className="text-xs text-slate-500">
              Track total revenue, captured/pending/failed payments, refunds, platform invoices, and monthly reports
            </p>
          </div>
          <button
            type="button"
            onClick={exportRevenueCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50"
          >
            <Download className="h-3.5 w-3.5 text-emerald-700" />
            Export Payments CSV
          </button>
        </div>

        {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-900">{msg}</div>}
        {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-800">{err}</div>}

        {/* Financial KPIs */}
        <div className="grid grid-cols-1 min-[376px]:grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <div className="text-xs text-slate-500">Total Collected</div>
            <div className="mt-1 text-xl font-bold text-emerald-600">
              {formatInr(summary.totalCapturedInr || 0)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">{summary.capturedCount || 0} successful</div>
          </div>
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <div className="text-xs text-slate-500">Net Revenue</div>
            <div className="mt-1 text-xl font-bold text-slate-950">
              {formatInr(summary.netRevenueInr || 0)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">{summary.transactionCount || 0} total txns</div>
          </div>
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <div className="text-xs text-slate-500">Pending Payments</div>
            <div className="mt-1 text-xl font-bold text-amber-600">{formatInr(summary.pendingInr || 0)}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">{summary.pendingCount || 0} awaiting UPI/capture</div>
          </div>
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <div className="text-xs text-slate-500">Failed Payments</div>
            <div className="mt-1 text-xl font-bold text-rose-600">{summary.failedCount || 0}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">Gateway failures</div>
          </div>
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <div className="text-xs text-slate-500">Total Refunded</div>
            <div className="mt-1 text-xl font-bold text-rose-700">
              {formatInr(summary.totalRefundedInr || 0)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">{summary.refundedCount || 0} refunds issued</div>
          </div>
        </div>

        {/* Sub-view Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'ALL' as RevTab, label: 'All Transactions' },
            { id: 'CAPTURED' as RevTab, label: `Successful (${summary.capturedCount || 0})` },
            { id: 'PENDING' as RevTab, label: `Pending (${summary.pendingCount || 0})` },
            { id: 'FAILED' as RevTab, label: `Failed (${summary.failedCount || 0})` },
            { id: 'REFUNDED' as RevTab, label: `Refunds (${summary.refundedCount || 0})` },
            { id: 'INVOICES' as RevTab, label: `Invoices (${invoices.length})` },
            { id: 'REPORT' as RevTab, label: 'Revenue Reports' },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`rounded-xl px-3.5 py-2 min-h-[38px] text-xs font-semibold transition ${
                  active
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs'
                    : 'border border-stone-200 bg-white text-slate-700 hover:bg-emerald-50'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search transactions or invoices by organization, order ID, payment ID, or invoice #..."
            className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        {tab === 'REPORT' ? (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
              <h2 className="text-sm font-bold text-slate-900 mb-4">Monthly Revenue Report (INR)</h2>
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics?.monthlyRevenueSeries || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip
                      contentStyle={{ borderRadius: '12px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                    />
                    <Bar dataKey="revenue" name="Revenue (₹)" fill="#059669" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <DynamicOrdersFeed />
          </div>
        ) : tab === 'INVOICES' ? (
          <div className="rounded-2xl border border-slate-200/90 bg-white overflow-x-auto shadow-2xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Organization / Business</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Paid</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No tenant invoices recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-semibold text-slate-900">{inv.invoiceNumber}</td>
                      <td className="px-4 py-3">
                        {inv.organization?.name} • {inv.business?.name}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{inv.customer?.name || '—'}</td>
                      <td className="px-4 py-3 font-bold">{formatInr(inv.amount)}</td>
                      <td className="px-4 py-3 text-emerald-700 font-semibold">{formatInr(inv.paidAmount)}</td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-stone-100 px-2.5 py-0.5 font-semibold text-slate-700">
                          {inv.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="space-y-5">
            <DynamicOrdersFeed />
            <div className="rounded-2xl border border-slate-200/90 bg-white overflow-x-auto shadow-2xs">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Organization</th>
                    <th className="px-4 py-3">Order / Gateway Payment ID</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Refund</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPayments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No payment transactions match this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredPayments.map((p: any) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3 text-slate-500">
                          {new Date(p.createdAt).toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {p.organization?.name}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-700">
                          {p.internalOrderId || p.providerPaymentId || p.providerOrderId || '—'}
                        </td>
                        <td className="px-4 py-3 font-bold text-slate-950">{formatInr(p.amount)}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 font-semibold ${
                              p.status === 'CAPTURED'
                                ? 'bg-emerald-50 text-emerald-700'
                                : p.status === 'FAILED' || p.status === 'REFUNDED'
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {p.status === 'CAPTURED' && (
                            <button
                              type="button"
                              onClick={() => refund(p.id)}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              Issue Refund
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </FounderShell>
  );
}
