'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Filter,
  Link2,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  PlusCircle,
  RefreshCw,
  Send,
  Settings2,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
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
import { apiFetch, downloadAuthenticatedFile, formatInr } from '@/lib/api';

export default function PaymentRecoveryPage() {
  const { user, selectedBusinessId, selectedStoreId, businesses } = useDashboard();
  const [data, setData] = useState<any>(null);
  const [automationData, setAutomationData] = useState<any>(null);
  const [waAccountsData, setWaAccountsData] = useState<any>(null);
  const [merchantConfigs, setMerchantConfigs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [automationBusy, setAutomationBusy] = useState(false);

  // Filters
  const [filterBusinessId, setFilterBusinessId] = useState('');
  const [filterStoreId, setFilterStoreId] = useState('');
  const [filterCustomerId, setFilterCustomerId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');

  // Tabs inside setup/automation panel
  const [setupTab, setSetupTab] = useState<'automation' | 'whatsapp' | 'payments'>('automation');

  // OCR & Manual Invoice
  const [ocrDraft, setOcrDraft] = useState<any>(null);
  const [rawText, setRawText] = useState('');
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualInv, setManualInv] = useState({
    customerName: '',
    customerPhone: '',
    invoiceNumber: '',
    amount: '',
    dueDate: '',
    notes: '',
  });

  // Per-invoice inputs
  const [replyInputs, setReplyInputs] = useState<Record<string, string>>({});
  const [partialPayInputs, setPartialPayInputs] = useState<Record<string, string>>({});
  const [customFollowUpInputs, setCustomFollowUpInputs] = useState<Record<string, string>>({});

  // Multi-tenant WhatsApp Business Setup form
  const [waBizId, setWaBizId] = useState('');
  const [waForm, setWaForm] = useState({
    metaAppId: '',
    wabaId: '',
    phoneNumberId: '',
    accessToken: '',
    appSecret: '',
    webhookVerifyToken: '',
    displayPhoneNumber: '',
    defaultTemplateName: 'payment_reminder_v1',
    defaultTemplateLang: 'en_US',
    skipLiveVerify: false,
  });
  const [waTemplates, setWaTemplates] = useState<any[] | null>(null);
  const [waTestPhone, setWaTestPhone] = useState('');

  // Merchant Payment Setup form
  const [payBizId, setPayBizId] = useState('');
  const [payForm, setPayForm] = useState({
    merchantUpiId: '',
    merchantPayeeName: '',
    razorpayKeyId: '',
    razorpayKeySecret: '',
    razorpayWebhookSecret: '',
  });

  const [milestoneKey, setMilestoneKey] = useState(0);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const allStores = businesses.flatMap((b) => b.stores || []);
  const effectiveBusinessId = filterBusinessId || selectedBusinessId || businesses[0]?.id || '';
  const effectiveStoreId = filterStoreId || selectedStoreId || allStores[0]?.id || '';

  const canManageAutomation = Boolean(
    user?.globalRole === 'FOUNDER_SUPER_ADMIN' ||
      user?.memberships?.some(
        (m) => m.role === 'BUSINESS_OWNER' || m.role === 'BUSINESS_ADMIN',
      ),
  );

  useEffect(() => {
    if (!waBizId && businesses[0]?.id) setWaBizId(businesses[0].id);
    if (!payBizId && businesses[0]?.id) setPayBizId(businesses[0].id);
  }, [businesses, waBizId, payBizId]);

  async function load() {
    setErrMsg('');
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filterStoreId || selectedStoreId) qs.set('storeId', filterStoreId || selectedStoreId);
      if (filterBusinessId || selectedBusinessId) {
        qs.set('businessId', filterBusinessId || selectedBusinessId);
      }
      if (filterCustomerId) qs.set('customerId', filterCustomerId);
      if (filterStatus) qs.set('status', filterStatus);
      if (filterFrom) qs.set('from', filterFrom);
      if (filterTo) qs.set('to', filterTo);

      const queryStr = qs.toString() ? `?${qs.toString()}` : '';
      const [invRes, autoRes, waAccRes, merchRes] = await Promise.all([
        apiFetch(`/invoices${queryStr}`),
        apiFetch('/invoices/automation/status').catch(() => null),
        apiFetch('/whatsapp/accounts').catch(() => null),
        apiFetch('/invoices/merchant-payment-config').catch(() => []),
      ]);
      setData(invRes);
      setAutomationData(autoRes);
      setWaAccountsData(waAccRes);
      setMerchantConfigs(Array.isArray(merchRes) ? merchRes : []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load().catch((e: any) =>
      setErrMsg(e?.message || 'Could not load payment recovery data'),
    );
  }, [
    selectedBusinessId,
    selectedStoreId,
    filterBusinessId,
    filterStoreId,
    filterCustomerId,
    filterStatus,
    filterFrom,
    filterTo,
  ]);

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
    if (!effectiveStoreId || !ocrDraft) return;
    setErrMsg('');
    const wasFirstInvoice = (data?.invoices?.length || 0) === 0;
    try {
      await apiFetch('/invoices', {
        method: 'POST',
        body: JSON.stringify({
          storeId: effectiveStoreId,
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

  async function handleCreateManualInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveStoreId) {
      setErrMsg('Create or select a Store before creating an invoice.');
      return;
    }
    setErrMsg('');
    try {
      await apiFetch('/invoices', {
        method: 'POST',
        body: JSON.stringify({
          storeId: effectiveStoreId,
          customerName: manualInv.customerName,
          customerPhone: manualInv.customerPhone || undefined,
          invoiceNumber: manualInv.invoiceNumber,
          amount: Number(manualInv.amount),
          dueDate: manualInv.dueDate,
          notes: manualInv.notes || undefined,
          confirmedByOwner: true,
        }),
      });
      setManualInv({
        customerName: '',
        customerPhone: '',
        invoiceNumber: '',
        amount: '',
        dueDate: '',
        notes: '',
      });
      setShowManualForm(false);
      setMsg('Manual invoice created and added to Payment Recovery.');
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to create manual invoice');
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
          `WhatsApp is in configuration-pending mode (${res.reminder.status}). Connect Meta API credentials before live delivery.`,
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

  async function cancelDraftReminder(reminderId: string) {
    setErrMsg('');
    try {
      await apiFetch(`/invoices/reminders/${reminderId}/cancel`, { method: 'POST' });
      setMsg('Scheduled reminder cancelled and removed from queue.');
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to cancel reminder');
    }
  }

  async function markReplyReviewed(reminderId: string) {
    setErrMsg('');
    try {
      await apiFetch(`/invoices/reminders/${reminderId}/review`, { method: 'POST' });
      setMsg('Customer reply marked as reviewed.');
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to mark reply reviewed');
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
          : 'Customer opted out; pending automated reminders stopped immediately.',
      );
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not update opt-in status');
    }
  }

  async function toggleInvoicePaused(invoiceId: string, paused: boolean) {
    setErrMsg('');
    try {
      await apiFetch(`/invoices/${invoiceId}/reminders-pause`, {
        method: 'PATCH',
        body: JSON.stringify({ paused }),
      });
      setMsg(paused ? 'Invoice reminders paused.' : 'Invoice reminders resumed.');
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to update invoice pause state');
    }
  }

  async function cancelInvoice(invoiceId: string) {
    if (!confirm('Cancel this invoice and stop all scheduled payment reminders?')) return;
    setErrMsg('');
    try {
      await apiFetch(`/invoices/${invoiceId}/cancel`, {
        method: 'PATCH',
        body: JSON.stringify({ reason: 'Cancelled by owner' }),
      });
      setMsg('Invoice cancelled and scheduled reminders stopped.');
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not cancel invoice');
    }
  }

  async function recordPayment(invoiceId: string, amount: number) {
    if (!Number.isFinite(amount) || amount <= 0) {
      setErrMsg('Enter a valid positive payment amount.');
      return;
    }
    setErrMsg('');
    try {
      await apiFetch(`/invoices/${invoiceId}/payment`, {
        method: 'POST',
        body: JSON.stringify({ amount, method: 'UPI' }),
      });
      setPartialPayInputs((p) => ({ ...p, [invoiceId]: '' }));
      setMsg('Payment recorded and outstanding balance updated.');
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not record payment');
    }
  }

  async function generatePaymentLink(invoiceId: string) {
    setErrMsg('');
    try {
      const res = await apiFetch(`/invoices/${invoiceId}/payment-link`, {
        method: 'POST',
      });
      setMsg(
        `Customer invoice payment link created (${res.provider}): ${res.paymentLinkUrl}`,
      );
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not generate invoice payment link');
    }
  }

  async function shareInvoiceWhatsapp(invoiceId: string) {
    setErrMsg('');
    try {
      const res = await apiFetch(`/invoices/${invoiceId}/share-whatsapp`, {
        method: 'POST',
      });
      if (res.sent) {
        setMsg(`Invoice PDF shared via Meta WhatsApp Cloud API (${res.externalMessageId}).`);
      } else if (res.configurationPending && res.whatsappDirectLink) {
        setMsg('Meta Cloud API not connected for document auto-send; direct wa.me link prepared.');
        window.open(res.whatsappDirectLink, '_blank', 'noopener,noreferrer');
      } else {
        setErrMsg(res.deliveryError || 'WhatsApp document share failed.');
      }
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to share invoice via WhatsApp');
    }
  }

  async function classifyReply(reminderId: string) {
    const text = replyInputs[reminderId];
    if (!text?.trim()) return;
    setErrMsg('');
    try {
      const res = await apiFetch(`/invoices/reminders/${reminderId}/classify-reply`, {
        method: 'POST',
        body: JSON.stringify({ replyText: text }),
      });
      setMsg(
        `AI Classified (${Math.round((res.confidence || 0.8) * 100)}%): ${res.category || res.replyClass} → ${res.aiAction}`,
      );
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to classify reply');
    }
  }

  async function updatePolicy(patch: Record<string, any>, toast: string) {
    setAutomationBusy(true);
    setErrMsg('');
    try {
      await apiFetch('/invoices/automation/policy', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setMsg(toast);
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not update automation policy');
    } finally {
      setAutomationBusy(false);
    }
  }

  async function runOverdueScan() {
    setAutomationBusy(true);
    setErrMsg('');
    try {
      const res = await apiFetch('/invoices/automation/scan', { method: 'POST' });
      setMsg(
        `Recovery scan complete: ${res.scanned ?? 0} evaluated, ${res.scheduled ?? 0} scheduled/staged, ${res.skipped ?? 0} skipped.`,
      );
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not run overdue scan');
    } finally {
      setAutomationBusy(false);
    }
  }

  async function scheduleAutoReminder(invoiceId: string, customIso?: string) {
    setAutomationBusy(true);
    setErrMsg('');
    try {
      const res = await apiFetch(`/invoices/${invoiceId}/schedule-reminder`, {
        method: 'POST',
        body: JSON.stringify({
          ownerApproved: canManageAutomation,
          ...(customIso ? { scheduledAt: new Date(customIso).toISOString(), scheduleRule: 'CUSTOM' } : {}),
        }),
      });
      setMsg(
        res.deduplicated
          ? 'Reminder already queued for this cycle (idempotency deduplicated).'
          : canManageAutomation
            ? 'Payment reminder queued via BullMQ.'
            : 'Draft reminder staged — awaiting Owner/Admin approval.',
      );
      setCustomFollowUpInputs((p) => ({ ...p, [invoiceId]: '' }));
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not schedule reminder');
    } finally {
      setAutomationBusy(false);
    }
  }

  async function handleConnectWhatsapp(e: React.FormEvent) {
    e.preventDefault();
    if (!waBizId) return;
    setErrMsg('');
    try {
      const res = await apiFetch(`/whatsapp/accounts/${waBizId}/connect`, {
        method: 'POST',
        body: JSON.stringify(waForm),
      });
      setWaForm((prev) => ({ ...prev, accessToken: '', appSecret: '', webhookVerifyToken: '' }));
      if (res.connected) {
        setMsg(`WhatsApp connected (${res.displayPhoneNumber || res.verifiedName || 'Verified'}).`);
      } else {
        setErrMsg(res.lastError || 'WhatsApp credentials saved with verification error.');
      }
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to save WhatsApp account');
    }
  }

  async function handleDisconnectWhatsapp(businessId: string) {
    if (!confirm('Disconnect this business WhatsApp Cloud API account?')) return;
    setErrMsg('');
    try {
      await apiFetch(`/whatsapp/accounts/${businessId}`, { method: 'DELETE' });
      setWaTemplates(null);
      setMsg('WhatsApp Business account disconnected.');
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to disconnect WhatsApp account');
    }
  }

  async function handleFetchTemplates(businessId: string) {
    setErrMsg('');
    try {
      const res = await apiFetch(`/whatsapp/accounts/${businessId}/templates`);
      setWaTemplates(res.templates || []);
      if (!res.configured) {
        setMsg('Connect WABA ID & Access Token to fetch live Meta-approved templates.');
      } else if (res.error) {
        setErrMsg(`Template lookup error: ${res.error}`);
      } else {
        setMsg(`Loaded ${(res.templates || []).length} WhatsApp template(s).`);
      }
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to fetch WhatsApp templates');
    }
  }

  async function handleSendTestWhatsapp(businessId: string) {
    if (!waTestPhone.trim()) {
      setErrMsg('Enter an authorized test WhatsApp phone number.');
      return;
    }
    setErrMsg('');
    try {
      const res = await apiFetch(`/whatsapp/accounts/${businessId}/test-message`, {
        method: 'POST',
        body: JSON.stringify({ toPhone: waTestPhone.trim() }),
      });
      if (res.sent) {
        setMsg(`Test message sent via Meta Cloud API (${res.externalMessageId}).`);
      } else {
        setErrMsg(res.deliveryError || 'Test message could not be delivered.');
      }
    } catch (err: any) {
      setErrMsg(err?.message || 'Test message failed');
    }
  }

  async function handleSaveMerchantPayments(e: React.FormEvent) {
    e.preventDefault();
    if (!payBizId) return;
    setErrMsg('');
    try {
      await apiFetch(`/invoices/merchant-payment-config/${payBizId}`, {
        method: 'PATCH',
        body: JSON.stringify(payForm),
      });
      setPayForm((p) => ({
        ...p,
        razorpayKeyId: '',
        razorpayKeySecret: '',
        razorpayWebhookSecret: '',
      }));
      setMsg('Business merchant payment configuration saved.');
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to save merchant payment settings');
    }
  }

  const waStatus = data?.whatsappStatus;
  const uniqueCustomers = Array.from(
    new Map(
      (data?.invoices || [])
        .filter((inv: any) => inv.customer)
        .map((inv: any) => [inv.customer.id, inv.customer]),
    ).values(),
  ) as any[];

  return (
    <div className="space-y-6">
      <MilestoneCelebration triggerKey={milestoneKey} />
      <PageHeader
        title="AI Payment Recovery"
        subtitle="Multi-tenant Meta WhatsApp Cloud API, OCR invoice extraction, automated BullMQ reminders, AI reply classification & merchant payment links"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {waStatus && (
              <div
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium ${
                  waStatus.configured ||
                  waAccountsData?.accounts?.some((a: any) => a.connected)
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                {waStatus.configured ||
                waAccountsData?.accounts?.some((a: any) => a.connected) ? (
                  <>
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    <span>Meta WhatsApp Cloud API Connected</span>
                  </>
                ) : (
                  <>
                    <Clock className="h-4 w-4 text-amber-600" />
                    <span>WhatsApp: Configuration Pending (Connect Business WABA below)</span>
                  </>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowManualForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <PlusCircle className="h-3.5 w-3.5" /> New Invoice
            </button>
          </div>
        }
      />

      <SuccessToastBanner message={msg} onDismiss={() => setMsg('')} />
      {errMsg && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-900">
          {errMsg}
        </div>
      )}

      {/* Real DB Summary KPIs */}
      <StaggerGrid className="grid grid-cols-1 min-[376px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Outstanding</div>
          <div className="mt-1 text-xl font-bold text-slate-950 tabular-nums">
            <AnimatedNumber
              value={Number(data?.summary?.totalOutstanding || 0)}
              formatter={(v) => formatInr(v)}
            />
          </div>
        </StaggerCard>
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Overdue Amount</div>
          <div className="mt-1 text-xl font-bold text-rose-600 tabular-nums">
            <AnimatedNumber
              value={Number(data?.summary?.overdueAmount || 0)}
              formatter={(v) => formatInr(v)}
            />
          </div>
        </StaggerCard>
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Recovered</div>
          <div className="mt-1 text-xl font-bold text-emerald-600 tabular-nums">
            <AnimatedNumber
              value={Number(data?.summary?.totalRecovered || 0)}
              formatter={(v) => formatInr(v)}
            />
          </div>
        </StaggerCard>
        <StaggerCard className="sg-card rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Recovery Rate</div>
          <div className="mt-1 text-xl font-bold text-blue-600 tabular-nums">
            {Number(data?.summary?.recoveryRatePct || 0)}%
          </div>
        </StaggerCard>
      </StaggerGrid>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-slate-500">Pending Invoices</div>
          <div className="mt-1 font-bold text-slate-900">{data?.summary?.pendingCount ?? 0}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-slate-500">Upcoming Promises</div>
          <div className="mt-1 font-bold text-emerald-700">{data?.summary?.upcomingPromisesCount ?? 0}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-slate-500">Reminders Sent</div>
          <div className="mt-1 font-bold text-slate-900">{data?.summary?.remindersSentCount ?? 0}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-slate-500">Delivered</div>
          <div className="mt-1 font-bold text-emerald-700">{data?.summary?.remindersDeliveredCount ?? 0}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-slate-500">Failed Messages</div>
          <div className="mt-1 font-bold text-rose-600">{data?.summary?.remindersFailedCount ?? 0}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-slate-500">Disputed Invoices</div>
          <div className="mt-1 font-bold text-amber-700">{data?.summary?.disputedCount ?? 0}</div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
            <Filter className="h-3.5 w-3.5" /> Filters:
          </span>
          <select
            aria-label="Filter by Business"
            value={filterBusinessId}
            onChange={(e) => setFilterBusinessId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5"
          >
            <option value="">All Businesses</option>
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by Store"
            value={filterStoreId}
            onChange={(e) => setFilterStoreId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5"
          >
            <option value="">All Stores</option>
            {allStores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by Customer"
            value={filterCustomerId}
            onChange={(e) => setFilterCustomerId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5"
          >
            <option value="">All Customers</option>
            {uniqueCustomers.map((c: any) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by Status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5"
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="PARTIAL">Partial</option>
            <option value="OVERDUE">Overdue</option>
            <option value="PAID">Paid</option>
            <option value="DISPUTED">Disputed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <input
            type="date"
            aria-label="Filter due date from"
            value={filterFrom}
            onChange={(e) => setFilterFrom(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5"
          />
          <input
            type="date"
            aria-label="Filter due date to"
            value={filterTo}
            onChange={(e) => setFilterTo(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5"
          />
          {(filterBusinessId ||
            filterStoreId ||
            filterCustomerId ||
            filterStatus ||
            filterFrom ||
            filterTo) && (
            <button
              type="button"
              onClick={() => {
                setFilterBusinessId('');
                setFilterStoreId('');
                setFilterCustomerId('');
                setFilterStatus('');
                setFilterFrom('');
                setFilterTo('');
              }}
              className="rounded-xl border border-slate-200 px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Operations Panel: Automation / Multi-Tenant WhatsApp / Merchant Payment Links */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3">
          <button
            type="button"
            onClick={() => setSetupTab('automation')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              setupTab === 'automation'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Activity className="h-3.5 w-3.5" /> Automation & Queue (BullMQ)
          </button>
          <button
            type="button"
            onClick={() => setSetupTab('whatsapp')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              setupTab === 'whatsapp'
                ? 'bg-emerald-700 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" /> Business WhatsApp Cloud API
          </button>
          <button
            type="button"
            onClick={() => setSetupTab('payments')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              setupTab === 'payments'
                ? 'bg-blue-700 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <CreditCard className="h-3.5 w-3.5" /> Merchant Customer Payment Links
          </button>
        </div>

        {setupTab === 'automation' && automationData && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      automationData.policy?.isEnabled &&
                      !automationData.policy?.globalKillSwitchActive
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {automationData.policy?.globalKillSwitchActive
                      ? 'Global Kill Switch Active'
                      : automationData.policy?.isEnabled
                        ? 'Automation Active'
                        : 'Automation Paused'}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                    Redis: {automationData.queue?.redisConnected ? 'Connected' : 'Disconnected'}
                  </span>
                  <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                    Window: {automationData.policy?.sendingHours?.startHour ?? 9}:00–
                    {automationData.policy?.sendingHours?.endHour ?? 20}:00 IST
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Cadence: Every {automationData.policy?.intervalHours ?? 24}h • Max{' '}
                  {automationData.policy?.maxReminders ?? 5} reminders/invoice • Scheduled Queue:{' '}
                  {(automationData.queue?.counts?.scheduled || 0) +
                    (automationData.queue?.counts?.active || 0)}{' '}
                  • Paid-Cancelled: {automationData.reminderSummary?.paidCancelled || 0}
                </p>
              </div>

              {canManageAutomation && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
                    <select
                      aria-label="Reminder cadence interval"
                      disabled={automationBusy}
                      value={automationData.policy?.intervalHours ?? 24}
                      onChange={(e) =>
                        updatePolicy(
                          { intervalHours: Number(e.target.value) },
                          `Cadence updated to every ${e.target.value}h.`,
                        )
                      }
                      className="bg-transparent font-semibold text-slate-900 focus:outline-none"
                    >
                      <option value={1}>Every 1h</option>
                      <option value={12}>Every 12h</option>
                      <option value={24}>Every 24h</option>
                      <option value={48}>Every 48h</option>
                      <option value={168}>Every 7d</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={automationBusy}
                    onClick={runOverdueScan}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Run Overdue Scan
                  </button>
                  <button
                    type="button"
                    disabled={automationBusy}
                    onClick={() =>
                      updatePolicy(
                        { isEnabled: !automationData.policy?.isEnabled },
                        automationData.policy?.isEnabled
                          ? 'Automated payment recovery paused.'
                          : 'Automated payment recovery resumed.',
                      )
                    }
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${
                      automationData.policy?.isEnabled
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    {automationData.policy?.isEnabled ? (
                      <>
                        <PauseCircle className="h-3.5 w-3.5" /> Pause Automation
                      </>
                    ) : (
                      <>
                        <PlayCircle className="h-3.5 w-3.5" /> Resume Automation
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {canManageAutomation && (
              <div className="flex flex-wrap items-center gap-4 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
                <span className="font-semibold text-slate-700">Schedule Rules:</span>
                {[
                  ['before3Days', '3d Before Due'],
                  ['onDueDate', 'On Due Date'],
                  ['after3Days', '3d After Due'],
                  ['after7Days', '7d After Due'],
                ].map(([key, label]) => {
                  const checked = Boolean(automationData.policy?.schedules?.[key]);
                  return (
                    <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={automationBusy}
                        checked={checked}
                        onChange={() =>
                          updatePolicy(
                            { schedules: { [key]: !checked } },
                            `Updated ${label} rule.`,
                          )
                        }
                      />
                      <span>{label}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {automationData.queue?.jobs?.length > 0 && (
              <div className="space-y-1.5">
                {automationData.queue.jobs.slice(0, 5).map((job: any) => (
                  <div
                    key={job.jobId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        {job.invoiceNumber || job.name}
                      </span>
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                        {job.state}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Attempts: {job.attemptsMade}/{job.maxAttempts}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {job.failedReason ||
                        (job.scheduledFor
                          ? `Scheduled: ${new Date(job.scheduledFor).toLocaleString('en-IN')}`
                          : `Queued: ${new Date(job.timestamp).toLocaleString('en-IN')}`)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {setupTab === 'whatsapp' && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(waAccountsData?.accounts || []).map((acc: any) => (
                <div
                  key={acc.businessId}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{acc.businessName}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        acc.connected
                          ? 'bg-emerald-100 text-emerald-800'
                          : acc.status === 'ERROR'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {acc.status}
                    </span>
                  </div>
                  <div className="text-slate-600 space-y-0.5">
                    <div>
                      Phone: <strong>{acc.displayPhoneNumber || 'Not connected'}</strong>{' '}
                      {acc.phoneNumberIdPreview ? `(${acc.phoneNumberIdPreview})` : ''}
                    </div>
                    <div>
                      WABA: {acc.wabaIdPreview || '—'} • Template: {acc.defaultTemplateName} (
                      {acc.defaultTemplateLang})
                    </div>
                    <div>
                      Webhook Secret: {acc.hasAppSecret ? 'Encrypted & Set' : 'Pending'} • Last
                      Webhook:{' '}
                      {acc.lastWebhookAt
                        ? new Date(acc.lastWebhookAt).toLocaleString('en-IN')
                        : 'Never'}
                    </div>
                    {acc.lastError && (
                      <div className="text-rose-700 font-medium">Error: {acc.lastError}</div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleFetchTemplates(acc.businessId)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700"
                    >
                      Check Templates
                    </button>
                    {canManageAutomation && acc.status !== 'DISCONNECTED' && (
                      <button
                        type="button"
                        onClick={() => handleDisconnectWhatsapp(acc.businessId)}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 font-semibold text-rose-700"
                      >
                        Disconnect
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {canManageAutomation && (
              <form
                onSubmit={handleConnectWhatsapp}
                className="rounded-xl border border-slate-200 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    Connect Meta WhatsApp Business Cloud API (Encrypted at Rest)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Webhook Callback: <code>/api/webhooks/whatsapp</code> • Embedded Signup:{' '}
                    {waStatus?.embeddedSignupConfigured ? 'Ready' : 'Requires Meta Tech Provider App Review'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={waBizId}
                    onChange={(e) => setWaBizId(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    {businesses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    value={waForm.wabaId}
                    onChange={(e) => setWaForm({ ...waForm, wabaId: e.target.value })}
                    placeholder="WABA ID"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    required
                    value={waForm.phoneNumberId}
                    onChange={(e) => setWaForm({ ...waForm, phoneNumberId: e.target.value })}
                    placeholder="Phone Number ID"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    required
                    type="password"
                    value={waForm.accessToken}
                    onChange={(e) => setWaForm({ ...waForm, accessToken: e.target.value })}
                    placeholder="Meta Permanent System User Access Token"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    type="password"
                    value={waForm.appSecret}
                    onChange={(e) => setWaForm({ ...waForm, appSecret: e.target.value })}
                    placeholder="Meta App Secret (for webhook HMAC)"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    value={waForm.webhookVerifyToken}
                    onChange={(e) => setWaForm({ ...waForm, webhookVerifyToken: e.target.value })}
                    placeholder="Webhook Verify Token"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    value={waForm.metaAppId}
                    onChange={(e) => setWaForm({ ...waForm, metaAppId: e.target.value })}
                    placeholder="Meta App ID (Optional)"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    value={waForm.defaultTemplateName}
                    onChange={(e) => setWaForm({ ...waForm, defaultTemplateName: e.target.value })}
                    placeholder="Approved Template Name"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    value={waForm.defaultTemplateLang}
                    onChange={(e) => setWaForm({ ...waForm, defaultTemplateLang: e.target.value })}
                    placeholder="Language (en_US)"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    className="rounded-xl bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800"
                  >
                    Verify & Save WhatsApp Account
                  </button>
                  <div className="flex items-center gap-1.5">
                    <input
                      value={waTestPhone}
                      onChange={(e) => setWaTestPhone(e.target.value)}
                      placeholder="Test recipient phone (+91...)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                    <button
                      type="button"
                      onClick={() => waBizId && handleSendTestWhatsapp(waBizId)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700"
                    >
                      Send Test Message
                    </button>
                  </div>
                </div>
              </form>
            )}

            {waTemplates && (
              <div className="rounded-xl bg-slate-50 p-3 text-xs">
                <div className="font-bold text-slate-800 mb-1">Templates ({waTemplates.length})</div>
                {waTemplates.length === 0 ? (
                  <div className="text-slate-500">
                    No live templates returned yet. Configure WABA & permanent access token to inspect Meta templates.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {waTemplates.map((t: any, i: number) => (
                      <span
                        key={i}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium"
                      >
                        {t.name} ({t.status} • {t.language})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {setupTab === 'payments' && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-blue-900">
              <strong>Strict Payment Separation:</strong> Customer invoice payments route directly to
              each business’s own Merchant Razorpay account or Business UPI VPA — never to ShopGen AI’s
              ₹299 SaaS subscription gateway or founder account.
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {merchantConfigs.map((cfg) => (
                <div
                  key={cfg.businessId}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1"
                >
                  <div className="flex items-center justify-between font-bold text-slate-900">
                    <span>{cfg.businessName}</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] border border-slate-200">
                      {cfg.paymentProviderMode}
                    </span>
                  </div>
                  <div className="text-slate-600">
                    Business UPI VPA: {cfg.merchantUpiId || 'Not set'} • Payee:{' '}
                    {cfg.merchantPayeeName || cfg.businessName}
                  </div>
                  <div className="text-slate-600">
                    Merchant Razorpay: {cfg.hasRazorpayKeys ? 'Configured (Encrypted)' : 'Not set'} •
                    Webhook Secret: {cfg.hasWebhookSecret ? 'Set' : 'Not set'}
                  </div>
                </div>
              ))}
            </div>

            {canManageAutomation && (
              <form
                onSubmit={handleSaveMerchantPayments}
                className="rounded-xl border border-slate-200 p-4 space-y-3"
              >
                <div className="font-bold text-slate-900">
                  Configure Business Invoice Collection Account
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={payBizId}
                    onChange={(e) => setPayBizId(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    {businesses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <input
                    value={payForm.merchantUpiId}
                    onChange={(e) => setPayForm({ ...payForm, merchantUpiId: e.target.value })}
                    placeholder="Business UPI ID (e.g. store@okaxis)"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    value={payForm.merchantPayeeName}
                    onChange={(e) => setPayForm({ ...payForm, merchantPayeeName: e.target.value })}
                    placeholder="Merchant Payee Display Name"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    type="password"
                    value={payForm.razorpayKeyId}
                    onChange={(e) => setPayForm({ ...payForm, razorpayKeyId: e.target.value })}
                    placeholder="Business Razorpay Key ID (Optional)"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    type="password"
                    value={payForm.razorpayKeySecret}
                    onChange={(e) => setPayForm({ ...payForm, razorpayKeySecret: e.target.value })}
                    placeholder="Business Razorpay Key Secret (Optional)"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    type="password"
                    value={payForm.razorpayWebhookSecret}
                    onChange={(e) =>
                      setPayForm({ ...payForm, razorpayWebhookSecret: e.target.value })
                    }
                    placeholder="Business Webhook Secret (Optional)"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800"
                >
                  Save Merchant Payment Setup
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Manual Invoice Form */}
      {showManualForm && (
        <form
          onSubmit={handleCreateManualInvoice}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Create Invoice Manually</h2>
            <button
              type="button"
              onClick={() => setShowManualForm(false)}
              className="text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              value={manualInv.customerName}
              onChange={(e) => setManualInv({ ...manualInv, customerName: e.target.value })}
              placeholder="Customer Name"
              className="rounded-xl border border-slate-300 px-3 py-2"
            />
            <input
              value={manualInv.customerPhone}
              onChange={(e) => setManualInv({ ...manualInv, customerPhone: e.target.value })}
              placeholder="Customer WhatsApp Mobile (+91...)"
              className="rounded-xl border border-slate-300 px-3 py-2"
            />
            <input
              required
              value={manualInv.invoiceNumber}
              onChange={(e) => setManualInv({ ...manualInv, invoiceNumber: e.target.value })}
              placeholder="Invoice Number (e.g. INV-301)"
              className="rounded-xl border border-slate-300 px-3 py-2"
            />
            <input
              required
              type="number"
              step="0.01"
              value={manualInv.amount}
              onChange={(e) => setManualInv({ ...manualInv, amount: e.target.value })}
              placeholder="Total Amount (INR)"
              className="rounded-xl border border-slate-300 px-3 py-2"
            />
            <input
              required
              type="date"
              value={manualInv.dueDate}
              onChange={(e) => setManualInv({ ...manualInv, dueDate: e.target.value })}
              className="rounded-xl border border-slate-300 px-3 py-2"
            />
            <input
              value={manualInv.notes}
              onChange={(e) => setManualInv({ ...manualInv, notes: e.target.value })}
              placeholder="Notes (optional)"
              className="rounded-xl border border-slate-300 px-3 py-2"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700"
          >
            Save Invoice
          </button>
        </form>
      )}

      {/* OCR Upload / Text Extractor */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-sm font-bold text-slate-900">
          Upload Invoice (PDF / Image) or Paste Text for AI OCR
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <textarea
              rows={3}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste invoice text (e.g. Bill To: Sharma Traders, Phone: 9876543210, Invoice No: INV-204, Total: ₹18,500, Due Date: 2026-12-10)"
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
                  accept=".pdf,image/*,.txt,.csv"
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
                  <span className="font-bold text-slate-900">Review & Confirm Extracted Data</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    OCR Confidence: {ocrDraft.confidenceScore ?? 0}%
                  </span>
                </div>
                {Array.isArray(ocrDraft.validationWarnings) &&
                  ocrDraft.validationWarnings.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900 space-y-0.5">
                      {ocrDraft.validationWarnings.map((w: string, i: number) => (
                        <div key={i}>• {w}</div>
                      ))}
                    </div>
                  )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    required
                    value={ocrDraft.customerName ?? ''}
                    onChange={(e) => setOcrDraft({ ...ocrDraft, customerName: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    placeholder="Customer Name"
                  />
                  <input
                    value={ocrDraft.customerPhone ?? ''}
                    onChange={(e) => setOcrDraft({ ...ocrDraft, customerPhone: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    placeholder="WhatsApp Phone (e.g. +919876543210)"
                  />
                  <input
                    required
                    value={ocrDraft.invoiceNumber ?? ''}
                    onChange={(e) => setOcrDraft({ ...ocrDraft, invoiceNumber: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    placeholder="Invoice #"
                  />
                  <input
                    required
                    type="number"
                    step="0.01"
                    value={ocrDraft.amount ?? ''}
                    onChange={(e) => setOcrDraft({ ...ocrDraft, amount: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    placeholder="Amount"
                  />
                  <input
                    required
                    type="date"
                    value={ocrDraft.dueDate ?? ''}
                    onChange={(e) => setOcrDraft({ ...ocrDraft, dueDate: e.target.value })}
                    className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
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
        {loading && !data ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            Loading recovery ledger...
          </div>
        ) : (data?.invoices || []).length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            No invoices match your active filters. Create an invoice manually or upload a PDF/image above.
          </div>
        ) : (
          (data?.invoices || []).map((inv: any) => {
            const balance = Math.max(0, Number(inv.amount) - Number(inv.paidAmount));
            const isPaused = Boolean(inv.remindersPaused) || inv.status === 'DISPUTED';
            const isTerminal = inv.status === 'PAID' || inv.status === 'CANCELLED';
            const isOptedIn = inv.customer ? Boolean(inv.customer.whatsappOptIn) : true;
            return (
              <div key={inv.id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 text-sm">#{inv.invoiceNumber}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          inv.status === 'PAID'
                            ? 'bg-emerald-50 text-emerald-700'
                            : inv.status === 'DISPUTED' || inv.status === 'CANCELLED'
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
                      {inv.paymentLinkUrl && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                          <Link2 className="h-3 w-3" /> Payment Link Active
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
                      {inv.business?.name ? `${inv.business.name} • ` : ''}
                      Customer: {inv.customer?.name || 'Unknown'}{' '}
                      {inv.customer?.phone ? `(${inv.customer.phone})` : ''} • Due:{' '}
                      {new Date(inv.dueDate).toLocaleDateString('en-IN')} • Total:{' '}
                      {formatInr(inv.amount)} • Paid: {formatInr(inv.paidAmount)} • Balance:{' '}
                      <strong>{formatInr(balance)}</strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadAuthenticatedFile(
                          `/invoices/${inv.id}/pdf`,
                          `Invoice-${inv.invoiceNumber}.pdf`,
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3 w-3" /> Invoice PDF
                    </button>
                    {!isTerminal && (
                      <>
                        {inv.customer?.phone && isOptedIn && (
                          <button
                            type="button"
                            onClick={() => shareInvoiceWhatsapp(inv.id)}
                            className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Share2 className="h-3 w-3" /> Share Invoice WA
                          </button>
                        )}
                        {canManageAutomation && (
                          <button
                            type="button"
                            onClick={() => generatePaymentLink(inv.id)}
                            className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                          >
                            <Link2 className="h-3 w-3" /> Payment Link
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isPaused || !isOptedIn}
                          onClick={() => sendReminder(inv.id, 'WHATSAPP', true)}
                          className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                        >
                          <Send className="h-3 w-3" /> Send Reminder
                        </button>
                        <button
                          type="button"
                          disabled={isPaused || !isOptedIn || automationBusy}
                          onClick={() =>
                            scheduleAutoReminder(inv.id, customFollowUpInputs[inv.id] || undefined)
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
                        >
                          <Clock className="h-3 w-3" /> Queue Reminder
                        </button>
                        <input
                          type="datetime-local"
                          aria-label="Custom follow-up date"
                          value={customFollowUpInputs[inv.id] || ''}
                          onChange={(e) =>
                            setCustomFollowUpInputs({
                              ...customFollowUpInputs,
                              [inv.id]: e.target.value,
                            })
                          }
                          className="rounded-xl border border-slate-200 px-2 py-1 text-[11px]"
                        />
                        {canManageAutomation && (
                          <button
                            type="button"
                            onClick={() => toggleInvoicePaused(inv.id, !inv.remindersPaused)}
                            className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800"
                          >
                            {inv.remindersPaused ? 'Resume' : 'Pause'}
                          </button>
                        )}
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Partial ₹"
                            value={partialPayInputs[inv.id] || ''}
                            onChange={(e) =>
                              setPartialPayInputs({
                                ...partialPayInputs,
                                [inv.id]: e.target.value,
                              })
                            }
                            className="w-24 rounded-xl border border-slate-300 px-2 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              recordPayment(
                                inv.id,
                                Number(partialPayInputs[inv.id] || balance),
                              )
                            }
                            className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            {partialPayInputs[inv.id] ? 'Record Payment' : 'Mark Paid'}
                          </button>
                        </div>
                        {canManageAutomation && (
                          <button
                            type="button"
                            onClick={() => cancelInvoice(inv.id)}
                            className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                          >
                            <Ban className="h-3 w-3" /> Cancel
                          </button>
                        )}
                      </>
                    )}
                  </div>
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
                                    : 'text-slate-700'
                              }`}
                            >
                              {r.deliveryStatus || r.status}
                            </span>
                            {r.scheduleRule ? ` • ${r.scheduleRule}` : ''}
                            ): {r.messageBody}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            {r.replyClass && (
                              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-900">
                                AI: {r.replyClass}
                                {r.replyConfidence
                                  ? ` (${Math.round(Number(r.replyConfidence) * 100)}%)`
                                  : ''}
                              </span>
                            )}
                            {r.needsHumanReview && (
                              <button
                                type="button"
                                onClick={() => markReplyReviewed(r.id)}
                                className="rounded-lg bg-amber-600 px-2 py-1 text-[11px] font-semibold text-white"
                              >
                                Needs Review — Mark OK
                              </button>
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
                            {['SCHEDULED', 'AWAITING_OWNER_APPROVAL', 'DRAFT'].includes(r.status) &&
                              canManageAutomation && (
                                <button
                                  type="button"
                                  onClick={() => cancelDraftReminder(r.id)}
                                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                                >
                                  Cancel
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
                        {!r.replyClass && (
                          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                            <div className="flex items-center gap-2 flex-1">
                              <MessageSquare className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              <input
                                value={replyInputs[r.id] || ''}
                                onChange={(e) =>
                                  setReplyInputs({ ...replyInputs, [r.id]: e.target.value })
                                }
                                placeholder='Test customer reply (e.g. "Kal shaam tak payment kar dunga")'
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

                {inv.payments?.length > 0 && (
                  <div className="border-t border-slate-100 pt-2.5 flex flex-wrap gap-2">
                    {inv.payments.map((p: any) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          downloadAuthenticatedFile(
                            `/invoices/${inv.id}/payments/${p.id}/receipt.pdf`,
                            `Receipt-${inv.invoiceNumber}.pdf`,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Download className="h-3 w-3" /> Receipt {formatInr(p.amount)} ({p.method})
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Customer Replies & Payment History Summary */}
      {(data?.customerReplies?.length > 0 || data?.paymentHistory?.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2.5">
            <h3 className="text-sm font-bold text-slate-900">
              AI Customer Replies & Review Queue ({data?.customerReplies?.length || 0})
            </h3>
            {(data?.customerReplies || []).length === 0 ? (
              <div className="text-xs text-slate-500">No customer replies recorded yet.</div>
            ) : (
              (data?.customerReplies || []).slice(0, 6).map((cr: any) => (
                <div key={cr.reminderId} className="rounded-xl bg-slate-50 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between font-semibold text-slate-800">
                    <span>
                      {cr.customerName} (#{cr.invoiceNumber})
                    </span>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] text-emerald-800">
                      {cr.replyClass}
                    </span>
                  </div>
                  <div className="text-slate-600">“{cr.replyText}”</div>
                </div>
              ))
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2.5">
            <h3 className="text-sm font-bold text-slate-900">
              Recent Invoice Payments ({data?.paymentHistory?.length || 0})
            </h3>
            {(data?.paymentHistory || []).length === 0 ? (
              <div className="text-xs text-slate-500">No invoice payments recorded yet.</div>
            ) : (
              (data?.paymentHistory || []).slice(0, 6).map((p: any) => (
                <div
                  key={p.id}
                  className="rounded-xl bg-slate-50 p-3 text-xs flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-slate-900">
                      {p.customer?.name || 'Customer'} • #{p.invoice?.invoiceNumber}
                    </div>
                    <div className="text-slate-500">
                      {p.method} ({p.provider}) • {new Date(p.paidAt || p.createdAt).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <span className="font-bold text-emerald-700">{formatInr(p.amount)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
