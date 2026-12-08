'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MessageSquare,
  PauseCircle,
  Send,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import {
  AnimatedNumber,
  MilestoneCelebration,
  PREMIUM_EASE,
  StaggerCard,
  StaggerGrid,
  SuccessToastBanner,
} from '@/components/MotionPrimitives';
import { apiFetch, formatInr } from '@/lib/api';

export default function PaymentRecoveryPage() {
  const { selectedStoreId, businesses } = useDashboard();
  const [data, setData] = useState<any>(null);
  const [ocrDraft, setOcrDraft] = useState<any>(null);
  const [rawText, setRawText] = useState('');
  const [replyInputs, setReplyInputs] = useState<Record<string, string>>({});
  const [milestoneKey, setMilestoneKey] = useState(0);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const allStores = businesses.flatMap((b) => b.stores || []);
  const activeStoreId = selectedStoreId || allStores[0]?.id || '';

  async function load() {
    setErrMsg('');
    const res = await apiFetch(`/invoices${activeStoreId ? `?storeId=${activeStoreId}` : ''}`);
    setData(res);
  }

  useEffect(() => {
    load().catch((e: any) => setErrMsg(e?.message || 'Could not load payment recovery invoices'));
  }, [activeStoreId]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrMsg('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (rawText) fd.append('rawText', rawText);
      const res = await apiFetch('/invoices/upload', { method: 'POST', body: fd });
      setOcrDraft({ ...res.extracted, fileUrl: res.fileUrl });
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to upload invoice file');
    } finally {
      e.target.value = '';
    }
  }

  async function handleExtractText() {
    setErrMsg('');
    try {
      const fd = new FormData();
      fd.append('rawText', rawText);
      const res = await apiFetch('/invoices/upload', { method: 'POST', body: fd });
      setOcrDraft({ ...res.extracted, fileUrl: res.fileUrl });
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to extract invoice fields');
    }
  }

  async function confirmAndSaveInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStoreId || !ocrDraft) return;
    setErrMsg('');
    const wasFirstInvoice = (data?.invoices?.length || 0) === 0;
    try {
      await apiFetch('/invoices', {
        method: 'POST',
        body: JSON.stringify({
          storeId: activeStoreId,
          customerName: ocrDraft.customerName,
          customerPhone: ocrDraft.customerPhone || undefined,
          invoiceNumber: ocrDraft.invoiceNumber,
          amount: Number(ocrDraft.amount),
          dueDate: ocrDraft.dueDate,
          ocrConfidence: ocrDraft.confidenceScore,
          fileUrl: ocrDraft.fileUrl,
          confirmedByOwner: true,
        }),
      });
      setOcrDraft(null);
      setRawText('');
      if (wasFirstInvoice) setMilestoneKey((k) => k + 1);
      setMsg(
        wasFirstInvoice
          ? 'First invoice confirmed and added to Payment Recovery!'
          : 'Invoice confirmed by owner and saved to Payment Recovery.',
      );
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not save invoice');
    }
  }

  async function sendReminder(
    invoiceId: string,
    channel: 'WHATSAPP' | 'EMAIL',
    ownerApproved: boolean,
  ) {
    if (
      ownerApproved &&
      !confirm(`Approve and dispatch polite ${channel} reminder for this invoice?`)
    ) {
      return;
    }
    setErrMsg('');
    try {
      const res = await apiFetch(`/invoices/${invoiceId}/reminders`, {
        method: 'POST',
        body: JSON.stringify({ channel, ownerApproved }),
      });
      if (res.sent) {
        setMsg(
          `${channel} reminder sent via Meta Cloud API (ID: ${res.externalMessageId || res.reminder.status}).`,
        );
      } else if (res.mode === 'live-error') {
        setErrMsg(`Delivery failed: ${res.deliveryError || 'Meta API rejected the message'}`);
      } else if (res.mode === 'awaiting-approval') {
        setMsg('Reminder draft queued. Owner approval is required before sending.');
      } else {
        setMsg(
          `WhatsApp is in configuration-pending mode (${res.reminder.status}). No live WhatsApp message was sent until Meta API credentials are configured.`,
        );
      }
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not process reminder');
    }
  }

  async function approveDraftReminder(reminderId: string) {
    if (!confirm('Approve and send this queued payment reminder now?')) return;
    setErrMsg('');
    try {
      const res = await apiFetch(`/invoices/reminders/${reminderId}/approve`, {
        method: 'POST',
      });
      if (res.sent) {
        setMsg(`Approved and sent via Meta WhatsApp Cloud API (${res.externalMessageId}).`);
      } else if (res.mode === 'live-error') {
        setErrMsg(`Delivery failed: ${res.deliveryError}`);
      } else {
        setMsg(`Approved in configuration-pending mode (${res.reminder.status}).`);
      }
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Approval failed');
    }
  }

  async function toggleOptIn(customerId: string, nextValue: boolean) {
    setErrMsg('');
    try {
      await apiFetch(`/invoices/customers/${customerId}/whatsapp-opt-in`, {
        method: 'PATCH',
        body: JSON.stringify({ whatsappOptIn: nextValue }),
      });
      setMsg(
        nextValue
          ? 'Customer opted in to WhatsApp reminders.'
          : 'Customer opted out of WhatsApp reminders.',
      );
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not update opt-in status');
    }
  }

  async function recordPayment(invoiceId: string, amount: number) {
    setErrMsg('');
    await apiFetch(`/invoices/${invoiceId}/payment`, {
      method: 'POST',
      body: JSON.stringify({ amount, method: 'UPI' }),
    });
    setMsg('Payment recorded and outstanding balance updated.');
    await load();
  }

  async function classifyReply(reminderId: string) {
    const text = replyInputs[reminderId];
    if (!text?.trim()) return;
    setErrMsg('');
    const res = await apiFetch(`/invoices/reminders/${reminderId}/classify-reply`, {
      method: 'POST',
      body: JSON.stringify({ replyText: text }),
    });
    setMsg(`AI Reply Classified: ${res.replyClass} → Action: ${res.aiAction}`);
    await load();
  }

  const waStatus = data?.whatsappStatus;

  return (
    <div className="space-y-6">
      <MilestoneCelebration triggerKey={milestoneKey} />
      <PageHeader
        title="AI Payment Recovery"
        subtitle="OCR invoice extraction, owner-approved Meta WhatsApp reminders, and AI reply classification (Promise / Claims Paid / Dispute / Need Time)"
        actions={
          waStatus ? (
            <div
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium ${
                waStatus.configured
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {waStatus.configured ? (
                <>
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <span>
                    Meta WhatsApp Cloud API Connected ({waStatus.templateName} •{' '}
                    {waStatus.webhookConfigured ? 'Webhook Verified' : 'Webhook Secret Pending'})
                  </span>
                </>
              ) : (
                <>
                  <Clock className="h-4 w-4 text-amber-600" />
                  <span>
                    Meta WhatsApp: Configuration Pending (
                    {(waStatus.missingCredentials || []).join(', ') || 'credentials missing'})
                  </span>
                </>
              )}
            </div>
          ) : undefined
        }
      />

      <SuccessToastBanner message={msg} onDismiss={() => setMsg('')} />
      {errMsg && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-900">
          {errMsg}
        </div>
      )}

      <StaggerGrid className="grid grid-cols-1 min-[376px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Outstanding</div>
          <div className="mt-1 text-xl font-bold text-slate-950 tabular-nums">
            <AnimatedNumber value={Number(data?.summary?.totalOutstanding || 0)} formatter={(v) => formatInr(v)} />
          </div>
        </StaggerCard>
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Overdue Amount</div>
          <div className="mt-1 text-xl font-bold text-rose-600 tabular-nums">
            <AnimatedNumber value={Number(data?.summary?.overdueAmount || 0)} formatter={(v) => formatInr(v)} />
          </div>
        </StaggerCard>
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Collected / Paid</div>
          <div className="mt-1 text-xl font-bold text-emerald-600 tabular-nums">
            <AnimatedNumber value={Number(data?.summary?.totalPaid || 0)} formatter={(v) => formatInr(v)} />
          </div>
        </StaggerCard>
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">30-Day Expected Cashflow</div>
          <div className="mt-1 text-xl font-bold text-blue-600 tabular-nums">
            <AnimatedNumber value={Number(data?.summary?.cashflowForecast30Days || 0)} formatter={(v) => formatInr(v)} />
          </div>
        </StaggerCard>
      </StaggerGrid>

      {/* OCR Upload / Text Extractor */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-sm font-bold text-slate-900">
          1. Upload Invoice (PDF / Image) or Paste Text for AI OCR
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <textarea
              rows={3}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste invoice text (e.g. Bill To: Sharma Traders, Invoice No: INV-204, Total: ₹18,500, Due Date: 2026-12-10)"
              className="w-full rounded-xl border border-slate-300 p-3 text-xs"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExtractText}
                className="sg-btn min-h-[40px] rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
              >
                Extract via AI OCR
              </button>
              <label className="sg-btn min-h-[40px] cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" /> Upload PDF / Image
                <input
                  type="file"
                  accept=".pdf,image/*,.txt"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <AnimatePresence>
            {ocrDraft && (
              <motion.form
                initial={{ opacity: 0, y: 8, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.99 }}
                transition={{ duration: 0.2, ease: PREMIUM_EASE }}
                onSubmit={confirmAndSaveInvoice}
                className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2.5 text-xs"
              >
              <div className="flex items-center justify-between">
                <span className="font-bold text-violet-900">Owner Confirmation Required</span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  OCR Confidence: {ocrDraft.confidenceScore}%
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  required
                  value={ocrDraft.customerName}
                  onChange={(e) => setOcrDraft({ ...ocrDraft, customerName: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  placeholder="Customer Name"
                />
                <input
                  value={ocrDraft.customerPhone || ''}
                  onChange={(e) => setOcrDraft({ ...ocrDraft, customerPhone: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  placeholder="WhatsApp Phone (e.g. 7903213470)"
                />
                <input
                  required
                  value={ocrDraft.invoiceNumber}
                  onChange={(e) => setOcrDraft({ ...ocrDraft, invoiceNumber: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  placeholder="Invoice #"
                />
                <input
                  required
                  type="number"
                  step="0.01"
                  value={ocrDraft.amount}
                  onChange={(e) => setOcrDraft({ ...ocrDraft, amount: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  placeholder="Amount"
                />
                <input
                  required
                  type="date"
                  value={ocrDraft.dueDate}
                  onChange={(e) => setOcrDraft({ ...ocrDraft, dueDate: e.target.value })}
                  className="col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <button
                type="submit"
                className="sg-btn inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 font-semibold text-white"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Confirm & Save Invoice
              </button>
              </motion.form>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Invoices & Reminders */}
      <div className="space-y-3">
        {(data?.invoices || []).map((inv: any) => {
          const balance = Math.max(0, Number(inv.amount) - Number(inv.paidAmount));
          const isPaused = Boolean(inv.remindersPaused) || inv.status === 'DISPUTED';
          const isOptedIn = inv.customer ? Boolean(inv.customer.whatsappOptIn) : true;
          return (
            <div key={inv.id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900 text-sm">#{inv.invoiceNumber}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        inv.status === 'PAID'
                          ? 'bg-emerald-50 text-emerald-700'
                          : inv.status === 'DISPUTED'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {inv.status}
                    </span>
                    {isPaused && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                        <PauseCircle className="h-3 w-3" /> Reminders Paused
                      </span>
                    )}
                    {inv.customer && (
                      <button
                        type="button"
                        onClick={() => toggleOptIn(inv.customer.id, !isOptedIn)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          isOptedIn
                            ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        WhatsApp: {isOptedIn ? 'Opted In' : 'Opted Out'}
                      </button>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Customer: {inv.customer?.name || 'Unknown'}{' '}
                    {inv.customer?.phone ? `(${inv.customer.phone})` : ''} • Due:{' '}
                    {new Date(inv.dueDate).toLocaleDateString('en-IN')} • Total:{' '}
                    {formatInr(inv.amount)} • Balance: <strong>{formatInr(balance)}</strong>
                  </div>
                </div>

                {inv.status !== 'PAID' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isPaused || !isOptedIn}
                      onClick={() => sendReminder(inv.id, 'WHATSAPP', true)}
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                    >
                      <Send className="h-3 w-3" /> Approve WhatsApp Reminder
                    </button>
                    <button
                      type="button"
                      disabled={isPaused || !isOptedIn}
                      onClick={() => sendReminder(inv.id, 'WHATSAPP', false)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
                    >
                      Queue Draft
                    </button>
                    {inv.customer?.phone && (
                      <a
                        href={`https://wa.me/${
                          inv.customer.phone.replace(/\D/g, '').length === 10
                            ? `91${inv.customer.phone.replace(/\D/g, '')}`
                            : inv.customer.phone.replace(/\D/g, '')
                        }?text=${encodeURIComponent(
                          `Namaste ${inv.customer.name}, gentle reminder for Invoice #${inv.invoiceNumber} of ₹${balance.toLocaleString('en-IN')} due on ${new Date(inv.dueDate).toISOString().slice(0, 10)}. Please share payment confirmation. Thank you!`,
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        Open in WhatsApp
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={isPaused}
                      onClick={() => sendReminder(inv.id, 'EMAIL', true)}
                      className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 disabled:opacity-50"
                    >
                      <Send className="h-3 w-3" /> Email Reminder
                    </button>
                    <button
                      type="button"
                      onClick={() => recordPayment(inv.id, balance)}
                      className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Mark Paid
                    </button>
                  </div>
                )}
              </div>

              {inv.paymentReminders?.length > 0 && (
                <div className="border-t border-slate-100 pt-3 space-y-2">
                  {inv.paymentReminders.map((r: any) => (
                    <div key={r.id} className="rounded-xl bg-slate-50 p-3 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-slate-700">
                        <span>
                          <strong>{r.channel}</strong> (
                          <span
                            className={`font-semibold ${
                              r.status === 'FAILED'
                                ? 'text-rose-600'
                                : r.status === 'DELIVERED' || r.status === 'READ'
                                  ? 'text-emerald-700'
                                  : r.status === 'CONFIGURATION_PENDING'
                                    ? 'text-amber-700'
                                    : 'text-slate-700'
                            }`}
                          >
                            {r.deliveryStatus || r.status}
                          </span>
                          ): {r.messageBody}
                        </span>
                        <div className="flex items-center gap-2">
                          {r.externalMessageId && (
                            <span className="rounded bg-white px-2 py-0.5 text-[10px] font-mono text-slate-500 border border-slate-200">
                              {r.externalMessageId}
                            </span>
                          )}
                          {r.replyClass && (
                            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-violet-800">
                              AI: {r.replyClass} ({r.aiAction})
                            </span>
                          )}
                          {r.status === 'AWAITING_OWNER_APPROVAL' && (
                            <button
                              type="button"
                              onClick={() => approveDraftReminder(r.id)}
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              Approve & Send
                            </button>
                          )}
                        </div>
                      </div>
                      {r.errorMessage && (
                        <div className="flex items-center gap-1.5 text-[11px] text-rose-700">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{r.errorMessage}</span>
                        </div>
                      )}
                      {r.replyClass === 'CLAIMS_PAID' && inv.status !== 'PAID' && (
                        <div className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                          Customer claimed payment. Invoice remains UNPAID — verify bank/UPI receipt before clicking Mark Paid.
                        </div>
                      )}
                      {!r.replyClass && (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <div className="flex items-center gap-2 flex-1">
                            <MessageSquare className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            <input
                              value={replyInputs[r.id] || ''}
                              onChange={(e) =>
                                setReplyInputs({ ...replyInputs, [r.id]: e.target.value })
                              }
                              placeholder='Simulate customer reply (e.g. "Kal shaam tak bhej dunga")'
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => classifyReply(r.id)}
                            className="sg-btn min-h-[38px] rounded-lg bg-emerald-600 px-3.5 py-1.5 font-semibold text-white shrink-0"
                          >
                            Classify Reply
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {inv.whatsappMessages?.length > 0 && (
                <div className="border-t border-slate-100 pt-2.5 space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500">
                    WhatsApp Message History
                  </div>
                  {inv.whatsappMessages.map((m: any) => (
                    <div
                      key={m.id}
                      className={`rounded-lg px-3 py-1.5 text-[11px] flex items-center justify-between gap-2 ${
                        m.direction === 'INBOUND'
                          ? 'bg-emerald-50 text-violet-900 border border-violet-100'
                          : 'bg-slate-50 text-slate-700'
                      }`}
                    >
                      <span>
                        <strong>{m.direction}</strong> ({m.status}): {m.bodyText}
                      </span>
                      <span className="shrink-0 text-[10px] text-slate-500">
                        {m.replyClass ? `${m.replyClass} • ` : ''}
                        {new Date(m.createdAt).toLocaleTimeString('en-IN')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
