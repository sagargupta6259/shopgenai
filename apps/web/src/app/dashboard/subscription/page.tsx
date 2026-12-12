'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  HelpCircle,
  QrCode,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import { MilestoneCelebration, SuccessToastBanner } from '@/components/MotionPrimitives';
import { apiFetch, fetchAuthenticatedBlob, formatInr } from '@/lib/api';

declare global {
  interface Window {
    Razorpay?: any;
  }
}

interface ActiveDynamicOrder {
  orderId: string;
  razorpayOrderId: string;
  qrCodeId: string | null;
  qrImageUrl: string | null;
  amountInr: number;
  expiresAt: string;
  status: 'PENDING' | 'CAPTURED' | 'EXPIRED' | 'FAILED' | 'CANCELLED';
  razorpayKeyId?: string | null;
}

export default function SubscriptionPage() {
  const { refreshProfile } = useDashboard();
  const [subData, setSubData] = useState<any>(null);
  const [consentGiven, setConsentGiven] = useState(false);
  const [activeOrder, setActiveOrder] = useState<ActiveDynamicOrder | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [autoRenewConsent, setAutoRenewConsent] = useState(false);
  const [creatingRecurring, setCreatingRecurring] = useState(false);
  const [creatingInstamojo, setCreatingInstamojo] = useState(false);
  const [verifyingInstamojo, setVerifyingInstamojo] = useState(false);
  const [mockInstamojoReq, setMockInstamojoReq] = useState<{
    orderId: string;
    paymentRequestId: string;
  } | null>(null);
  const [exportingData, setExportingData] = useState(false);
  const [milestoneKey, setMilestoneKey] = useState(0);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadSubscription = useCallback(async () => {
    const res = await apiFetch('/billing/subscription');
    setSubData(res);
    if (res?.activePendingOrder && !activeOrder) {
      setActiveOrder({
        orderId: res.activePendingOrder.internalOrderId || res.activePendingOrder.providerOrderId,
        razorpayOrderId: res.activePendingOrder.providerOrderId,
        qrCodeId: res.activePendingOrder.qrCodeId,
        qrImageUrl: res.activePendingOrder.qrImageUrl,
        amountInr: Number(res.activePendingOrder.amount || 299),
        expiresAt: res.activePendingOrder.expiresAt,
        status: res.activePendingOrder.status,
        razorpayKeyId: res.razorpayKeyId,
      });
    }
  }, [activeOrder]);

  useEffect(() => {
    loadSubscription().catch((e: any) => setErr(e?.message || 'Could not load subscription status'));
  }, []);

  // Automatically verify Instamojo callback query params on return redirect
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qs = new URLSearchParams(window.location.search);
    const paymentId = qs.get('payment_id');
    const paymentRequestId = qs.get('payment_request_id');
    const mockCheckout = qs.get('mockCheckout');
    const orderId = qs.get('orderId') || '';

    if (mockCheckout === '1' && paymentRequestId) {
      setMockInstamojoReq({ orderId, paymentRequestId });
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    if (paymentId && paymentRequestId) {
      setVerifyingInstamojo(true);
      setErr('');
      apiFetch('/billing/instamojo/verify', {
        method: 'POST',
        body: JSON.stringify({ paymentRequestId, paymentId }),
      })
        .then(async (res) => {
          setMilestoneKey((k) => k + 1);
          setMsg(
            res?.message ||
              'Instamojo payment verified! One month of ShopGen AI All Access is now active.',
          );
          await loadSubscription();
          await refreshProfile();
        })
        .catch((e: any) => {
          setErr(e?.message || 'Instamojo payment could not be verified.');
          loadSubscription().catch(() => {});
        })
        .finally(() => {
          setVerifyingInstamojo(false);
          window.history.replaceState({}, '', window.location.pathname);
        });
    }
  }, [loadSubscription, refreshProfile]);

  // Live expiry countdown
  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'PENDING' || !activeOrder.expiresAt) {
      setSecondsLeft(0);
      return;
    }

    const updateTimer = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(activeOrder.expiresAt).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(diff);
      if (diff === 0) {
        setActiveOrder((prev) => (prev ? { ...prev, status: 'EXPIRED' } : null));
      }
    };

    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [activeOrder]);

  const checkOrderStatus = useCallback(
    async (orderId: string) => {
      setCheckingStatus(true);
      try {
        const res = await apiFetch(`/billing/dynamic-upi/order/${orderId}/status`);
        if (res.status === 'CAPTURED') {
          setActiveOrder((prev) => (prev ? { ...prev, status: 'CAPTURED' } : null));
          setMilestoneKey((k) => k + 1);
          setMsg(
            'Payment verified by Razorpay! Your ₹299/month ShopGen AI All Access subscription is now active.',
          );
          await loadSubscription();
          await refreshProfile();
        } else if (res.status === 'EXPIRED' || res.status === 'FAILED') {
          setActiveOrder((prev) => (prev ? { ...prev, status: res.status } : null));
          setErr(res.message || `Payment ${res.status.toLowerCase()}. Please generate a new payment order.`);
          await loadSubscription();
        }
      } catch (e: any) {
        setErr(e.message || 'Unable to verify payment status with gateway');
      } finally {
        setCheckingStatus(false);
      }
    },
    [loadSubscription, refreshProfile],
  );

  // Automatic server-side gateway polling while Dynamic QR is pending
  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'PENDING') return;
    const poller = setInterval(() => {
      checkOrderStatus(activeOrder.orderId).catch(() => {});
    }, 5000);
    return () => clearInterval(poller);
  }, [activeOrder, checkOrderStatus]);

  async function handleGenerateDynamicOrder() {
    setErr('');
    setMsg('');
    if (!consentGiven) {
      setErr('Please check the explicit consent box before generating a ₹299 payment order.');
      return;
    }
    setCreatingOrder(true);
    try {
      const res = await apiFetch('/billing/dynamic-upi/order', {
        method: 'POST',
        body: JSON.stringify({ consentGiven: true }),
      });
      setActiveOrder({
        orderId: res.orderId,
        razorpayOrderId: res.razorpayOrderId,
        qrCodeId: res.qrCodeId,
        qrImageUrl: res.qrImageUrl,
        amountInr: res.amountInr,
        expiresAt: res.expiresAt,
        status: 'PENDING',
        razorpayKeyId: res.razorpayKeyId,
      });
      setMsg(`Unique payment order ${res.orderId} created for ₹299. Scan the Dynamic UPI QR below.`);
      await loadSubscription();
    } catch (e: any) {
      setErr(e.message || 'Could not generate Dynamic UPI QR order');
    } finally {
      setCreatingOrder(false);
    }
  }

  async function reportCheckoutOutcome(
    orderOrSubscriptionId: string,
    outcome: 'FAILED' | 'CANCELLED',
    reason?: string,
    gatewayPaymentId?: string,
  ) {
    try {
      await apiFetch('/billing/checkout-event', {
        method: 'POST',
        body: JSON.stringify({
          orderOrSubscriptionId,
          outcome,
          reason,
          gatewayPaymentId,
        }),
      });
    } catch {
      // Best-effort client telemetry; signed webhooks & server fetch remain source of truth
    }
  }

  async function openRazorpayModalForOrder() {
    const publicKeyId =
      activeOrder?.razorpayKeyId ||
      subData?.razorpayKeyId ||
      process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
      '';
    if (!activeOrder?.razorpayOrderId || !publicKeyId) return;
    if (publicKeyId.startsWith('rzp_live_')) {
      setErr('Live Razorpay keys are blocked while Test Mode is active.');
      return;
    }
    setErr('');
    try {
      await new Promise<void>((resolve, reject) => {
        if (window.Razorpay) return resolve();
        const s = document.createElement('script');
        s.src = 'https://checkout.razorpay.com/v1/checkout.js';
        s.onload = () => resolve();
        s.onerror = () => reject(new Error('Failed to load Razorpay Checkout'));
        document.body.appendChild(s);
      });

      const rzp = new window.Razorpay({
        key: publicKeyId,
        amount: 29900,
        currency: 'INR',
        name: 'ShopGen AI',
        description: `ShopGen AI All Access — ${activeOrder.orderId}`,
        order_id: activeOrder.razorpayOrderId,
        modal: {
          ondismiss: async () => {
            await reportCheckoutOutcome(
              activeOrder.razorpayOrderId,
              'CANCELLED',
              'Customer closed Razorpay Checkout modal',
            );
            setActiveOrder((prev) => (prev ? { ...prev, status: 'CANCELLED' } : null));
            setErr('Payment checkout was cancelled. No amount was charged.');
            await loadSubscription();
          },
        },
        handler: async (response: any) => {
          await apiFetch('/billing/verify-payment', {
            method: 'POST',
            body: JSON.stringify({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            }),
          });
          setActiveOrder((prev) => (prev ? { ...prev, status: 'CAPTURED' } : null));
          setMilestoneKey((k) => k + 1);
          setMsg('Payment verified! ShopGen AI All Access (₹299/month) is now active.');
          await loadSubscription();
          await refreshProfile();
        },
      });
      rzp.on('payment.failed', async (resp: any) => {
        const failDesc =
          resp?.error?.description || resp?.error?.reason || 'Payment failed in Razorpay Checkout';
        await reportCheckoutOutcome(
          activeOrder.razorpayOrderId,
          'FAILED',
          failDesc,
          resp?.error?.metadata?.payment_id,
        );
        setActiveOrder((prev) => (prev ? { ...prev, status: 'FAILED' } : null));
        setErr(`Payment failed: ${failDesc}`);
        await loadSubscription();
      });
      rzp.open();
    } catch (e: any) {
      setErr(e.message || 'Razorpay Checkout failed');
    }
  }

  async function handleCancel() {
    if (!confirm('Cancel your ShopGen AI All Access subscription?')) return;
    setErr('');
    setMsg('');
    try {
      await apiFetch('/billing/cancel', {
        method: 'POST',
        body: JSON.stringify({ reason: 'Customer cancelled from billing page' }),
      });
      setMsg('Subscription cancelled.');
      await loadSubscription();
      await refreshProfile();
    } catch (e: any) {
      setErr(e?.message || 'Could not cancel subscription');
    }
  }

  async function handleRecurringSubscription() {
    setErr('');
    setMsg('');
    if (!consentGiven || !autoRenewConsent) {
      setErr('Please check both explicit consent and auto-renewal authorization boxes first.');
      return;
    }
    setCreatingRecurring(true);
    try {
      const res = await apiFetch('/billing/recurring-subscription', {
        method: 'POST',
        body: JSON.stringify({ consentGiven: true, autoRenewConsent: true }),
      });
      const publicKeyId =
        res.razorpayKeyId ||
        subData?.razorpayKeyId ||
        process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
        '';
      if (publicKeyId && res.razorpaySubscriptionId) {
        if (publicKeyId.startsWith('rzp_live_')) {
          setErr('Live Razorpay keys are blocked while Test Mode is active.');
          return;
        }
        await new Promise<void>((resolve, reject) => {
          if (window.Razorpay) return resolve();
          const s = document.createElement('script');
          s.src = 'https://checkout.razorpay.com/v1/checkout.js';
          s.onload = () => resolve();
          s.onerror = () => reject(new Error('Failed to load Razorpay Checkout'));
          document.body.appendChild(s);
        });
        const rzp = new window.Razorpay({
          key: publicKeyId,
          subscription_id: res.razorpaySubscriptionId,
          name: 'ShopGen AI',
          description: 'ShopGen AI All Access — ₹299/month Auto-Renew',
          modal: {
            ondismiss: async () => {
              await reportCheckoutOutcome(
                res.razorpaySubscriptionId,
                'CANCELLED',
                'Customer closed recurring subscription Checkout modal',
              );
              setErr('Subscription checkout was cancelled. No mandate or payment was charged.');
              await loadSubscription();
            },
          },
          handler: async (response: any) => {
            await apiFetch('/billing/verify-subscription', {
              method: 'POST',
              body: JSON.stringify({
                razorpaySubscriptionId: response.razorpay_subscription_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              }),
            });
            setMilestoneKey((k) => k + 1);
            setMsg('Auto-renew subscription verified and activated for ₹299/month!');
            await loadSubscription();
            await refreshProfile();
          },
        });
        rzp.on('payment.failed', async (resp: any) => {
          const failDesc =
            resp?.error?.description || resp?.error?.reason || 'Subscription authorization failed';
          await reportCheckoutOutcome(
            res.razorpaySubscriptionId,
            'FAILED',
            failDesc,
            resp?.error?.metadata?.payment_id,
          );
          setErr(`Subscription payment failed: ${failDesc}`);
          await loadSubscription();
        });
        rzp.open();
      } else {
        setMsg(`Recurring subscription ${res.razorpaySubscriptionId} staged cleanly.`);
        await loadSubscription();
      }
    } catch (e: any) {
      setErr(e?.message || 'Could not initiate Razorpay recurring subscription');
    } finally {
      setCreatingRecurring(false);
    }
  }

  async function handleInstamojoCheckout() {
    setErr('');
    setMsg('');
    if (!consentGiven) {
      setErr('Please check the explicit consent box before initiating a ₹299 Instamojo payment.');
      return;
    }
    setCreatingInstamojo(true);
    try {
      const res = await apiFetch('/billing/instamojo/payment-request', {
        method: 'POST',
        body: JSON.stringify({ consentGiven: true }),
      });
      if (res.mockMode) {
        setMockInstamojoReq({
          orderId: res.orderId,
          paymentRequestId: res.paymentRequestId,
        });
        setMsg(
          `Local Instamojo Mock Order ${res.orderId} ready (₹299 / 1 month manual renewal). Use the local test simulator below.`,
        );
        await loadSubscription();
      } else if (res.checkoutUrl) {
        window.location.href = res.checkoutUrl;
      }
    } catch (e: any) {
      setErr(e?.message || 'Could not initiate Instamojo payment request');
    } finally {
      setCreatingInstamojo(false);
    }
  }

  async function handleMockInstamojoSimulate(outcome: 'Credit' | 'Failed' | 'CANCELLED') {
    if (!mockInstamojoReq) return;
    setVerifyingInstamojo(true);
    setErr('');
    setMsg('');
    try {
      if (outcome === 'CANCELLED') {
        await reportCheckoutOutcome(
          mockInstamojoReq.paymentRequestId,
          'CANCELLED',
          'Customer cancelled local mock Instamojo checkout',
        );
        setMockInstamojoReq(null);
        setErr('Instamojo mock checkout cancelled. No payment was charged.');
        await loadSubscription();
        return;
      }
      const mockPaymentId = `MOJO_MOCK_${Date.now()}`;
      const res = await apiFetch('/billing/instamojo/verify', {
        method: 'POST',
        body: JSON.stringify({
          paymentRequestId: mockInstamojoReq.paymentRequestId,
          paymentId: mockPaymentId,
          mockOutcome: outcome,
        }),
      });
      setMockInstamojoReq(null);
      setMilestoneKey((k) => k + 1);
      setMsg(res.message || 'Mock Instamojo payment verified for 1 month (₹299)!');
      await loadSubscription();
      await refreshProfile();
    } catch (e: any) {
      setMockInstamojoReq(null);
      setErr(e?.message || 'Mock Instamojo payment failed');
      await loadSubscription();
    } finally {
      setVerifyingInstamojo(false);
    }
  }

  async function downloadReceiptPdf(paymentId: string) {
    setErr('');
    try {
      const blob = await fetchAuthenticatedBlob(`/billing/payments/${paymentId}/receipt.pdf`);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 15000);
    } catch (e: any) {
      setErr(e?.message || 'Unable to download receipt PDF');
    }
  }

  async function handleExportMyData() {
    setExportingData(true);
    setErr('');
    try {
      const data = await apiFetch('/billing/export-summary');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `shopgen-billing-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMsg('Billing & subscription export downloaded.');
    } catch (e: any) {
      setErr(e?.message || 'Export failed');
    } finally {
      setExportingData(false);
    }
  }

  const plan = subData?.plan;
  const expiryDate = subData?.currentPeriodEnd || subData?.subscription?.currentPeriodEnd;
  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="space-y-6 max-w-5xl">
      <MilestoneCelebration triggerKey={milestoneKey} />
      <PageHeader
        title="Subscription & Billing"
        subtitle="ShopGen AI All Access — Everything your business needs, in one simple plan."
      />

      <SuccessToastBanner message={msg} onDismiss={() => setMsg('')} />
      {err && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-800">
          {err}
        </div>
      )}

      {/* Existing Plan & Status Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-950">ShopGen AI All Access</h2>
              <span
                className={`rounded-full px-3 py-0.5 text-xs font-bold ${
                  subData?.status === 'ACTIVE'
                    ? 'bg-emerald-50 text-emerald-700'
                    : subData?.status === 'TRIAL_ACTIVE'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-rose-50 text-rose-700'
                }`}
              >
                {subData?.status || 'LOADING'}
              </span>
            </div>

            {subData?.status === 'TRIAL_ACTIVE' && (
              <p className="mt-1 text-xs text-slate-600">
                10-Day Free Trial active •{' '}
                <strong>{subData?.trialDaysRemaining} days remaining</strong>
              </p>
            )}
            {subData?.status === 'ACTIVE' && expiryDate && (
              <p className="mt-1 text-xs text-emerald-700 font-medium">
                Active Subscription{subData?.currentPeriodStart ? ` • Started ${new Date(subData.currentPeriodStart).toLocaleDateString('en-IN', { dateStyle: 'medium' })}` : ''} • Next Billing / Expiry:{' '}
                <strong>{new Date(expiryDate).toLocaleDateString('en-IN', { dateStyle: 'medium' })}</strong>
                {subData?.autoRenewEnabled ? ' • Auto-Renew ON' : ''}
              </p>
            )}
            {subData?.status !== 'ACTIVE' && subData?.lastFailureReason && (
              <p className="mt-1 text-xs text-rose-700 font-medium">
                Last Payment Issue: {subData.lastFailureReason}
              </p>
            )}
          </div>
          <div className="text-right">
            <div className="text-3xl font-extrabold text-slate-950">
              ₹299 <span className="text-sm font-normal text-slate-500">/ month</span>
            </div>
            <div className="text-[11px] text-slate-500">{subData?.taxNote || 'INR • Taxes included'}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-700">
          {(Array.isArray(plan?.featuresJson) ? plan.featuresJson : []).map((f: string) => (
            <div key={f} className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>{f}</span>
            </div>
          ))}
        </div>

        {subData?.status === 'ACTIVE' && (
          <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <ShieldCheck className="h-4 w-4" />{' '}
              {(subData?.payments || []).find((p: any) => p.status === 'CAPTURED')?.provider ===
              'INSTAMOJO'
                ? 'Active Paid Subscription (Server-verified via Instamojo • Manual Monthly Renewal)'
                : 'Active Paid Subscription (Auto-verified via Razorpay)'}
            </span>
            <button
              type="button"
              onClick={handleCancel}
              className="text-xs font-semibold text-rose-600 hover:underline"
            >
              Cancel Subscription
            </button>
          </div>
        )}
      </div>

      {/* Dynamic UPI QR Payment Checkout */}
      {subData?.status !== 'ACTIVE' && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-3xl border border-emerald-200 bg-white p-6 sm:p-8 shadow-sm space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <BrandLogo compact href="/dashboard/subscription" />
              <div>
                <h3 className="text-lg font-bold text-slate-950 flex items-center gap-2">
                  Dynamic UPI QR Checkout
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                    Fixed ₹299
                  </span>
                </h3>
                <p className="text-xs text-slate-500">
                  Generates a unique single-use order &amp; Dynamic UPI QR verified automatically via signed Razorpay webhooks
                </p>
              </div>
            </div>
            <div className="text-right">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                <ShieldCheck className="h-4 w-4 text-emerald-600" /> Server-Verified Only
              </span>
            </div>
          </div>

          {subData && !subData.gatewayConfigured && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">
                  {subData.instamojoMode === 'LIVE_DISABLED_PENDING_APPROVAL'
                    ? 'Instamojo Credentials Loaded — Live Payments Locked Pending Approval'
                    : 'Payment Gateway Configuration Required'}
                </div>
                <p>
                  {subData.instamojoMode === 'LIVE_DISABLED_PENDING_APPROVAL' ? (
                    <>
                      Instamojo API credentials are configured on the backend, and live transactions are safely disabled (<code>INSTAMOJO_LIVE_ENABLED=false</code>) until production activation is approved. Set <code>INSTAMOJO_MOCK_MODE=true</code> locally to test mock payments without real charges.
                    </>
                  ) : (
                    <>
                      Configure Instamojo (<code>INSTAMOJO_API_KEY</code>, <code>INSTAMOJO_AUTH_TOKEN</code>, <code>INSTAMOJO_PRIVATE_SALT</code>) or Razorpay Merchant API credentials in the backend environment to enable server-verified ₹299/month checkout.
                    </>
                  )}
                </p>
              </div>
            </div>
          )}

          {verifyingInstamojo && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-semibold text-emerald-800 flex items-center gap-2">
              <RefreshCw className="h-4 w-4 animate-spin" />
              Verifying Instamojo ₹299 payment status securely with backend…
            </div>
          )}

          {mockInstamojoReq && subData?.instamojoMockMode && (
            <div className="rounded-2xl border border-emerald-300 bg-emerald-50/70 p-4 text-xs space-y-3">
              <div className="font-bold text-slate-900">
                Local Instamojo Sandbox Simulator — Order {mockInstamojoReq.orderId} (₹299.00 • Manual Monthly Renewal)
              </div>
              <p className="text-slate-600">
                Simulate an Instamojo return callback locally without initiating any real transaction:
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={verifyingInstamojo}
                  onClick={() => handleMockInstamojoSimulate('Credit')}
                  className="rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Simulate Successful ₹299 Payment (Credit)
                </button>
                <button
                  type="button"
                  disabled={verifyingInstamojo}
                  onClick={() => handleMockInstamojoSimulate('Failed')}
                  className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                >
                  Simulate Failed Payment
                </button>
                <button
                  type="button"
                  disabled={verifyingInstamojo}
                  onClick={() => handleMockInstamojoSimulate('CANCELLED')}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Simulate Cancelled Checkout
                </button>
              </div>
            </div>
          )}

          {!activeOrder ||
          activeOrder.status === 'EXPIRED' ||
          activeOrder.status === 'FAILED' ||
          activeOrder.status === 'CANCELLED' ? (
            <div className="space-y-4">
              {activeOrder &&
                (activeOrder.status === 'EXPIRED' ||
                  activeOrder.status === 'FAILED' ||
                  activeOrder.status === 'CANCELLED') && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                    Previous payment order <strong>{activeOrder.orderId}</strong> is{' '}
                    <strong>{activeOrder.status}</strong>. Generate a fresh payment order below to try again.
                  </div>
                )}

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentGiven}
                  onChange={(e) => setConsentGiven(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I explicitly consent to subscribe to <strong>ShopGen AI All Access</strong> for{' '}
                  <strong>₹299 / month (INR)</strong>. A unique single-use Dynamic UPI QR will be generated for this order.
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRenewConsent}
                  onChange={(e) => setAutoRenewConsent(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Optional: Also authorize automatic monthly ₹299 renewal via official Razorpay Subscriptions (cancel anytime).
                </span>
              </label>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={creatingInstamojo || !subData?.instamojoConfigured}
                  onClick={handleInstamojoCheckout}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-3.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50 transition"
                >
                  <CreditCard className="h-4 w-4" />
                  {creatingInstamojo
                    ? 'Creating Instamojo Order...'
                    : subData?.instamojoMockMode
                      ? 'Pay ₹299 (1 Month) via Instamojo (Mock Test)'
                      : 'Pay ₹299 (1 Month) via Instamojo'}
                </button>

                <button
                  type="button"
                  disabled={creatingOrder || !subData?.razorpayConfigured}
                  onClick={handleGenerateDynamicOrder}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-white px-5 py-3.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 transition"
                >
                  <QrCode className="h-4 w-4" />
                  {creatingOrder
                    ? 'Creating Order & Dynamic QR...'
                    : activeOrder
                      ? 'Generate New Razorpay Order (₹299)'
                      : 'Pay Once via ₹299 Dynamic UPI QR'}
                </button>

                <button
                  type="button"
                  disabled={creatingRecurring || !subData?.razorpayConfigured}
                  onClick={handleRecurringSubscription}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-white px-5 py-3.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 transition"
                >
                  <CreditCard className="h-4 w-4" />
                  {creatingRecurring ? 'Authorizing Auto-Renew...' : 'Subscribe Monthly Auto-Renew (₹299)'}
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Instamojo payments activate <strong>1 month</strong> of paid ShopGen AI All Access after server-side payment verification (manual monthly renewal — no automatic debit).
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              <div className="md:col-span-5 rounded-2xl border-2 border-emerald-200 bg-emerald-50/30 p-5 text-center space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-violet-800">ShopGen AI</span>
                  <span className="font-bold text-slate-900">Amount: ₹{activeOrder.amountInr}</span>
                </div>

                {activeOrder.qrImageUrl ? (
                  <div className="mx-auto max-w-[240px] rounded-xl bg-white p-2 border border-violet-100 shadow-xs">
                    <img
                      src={activeOrder.qrImageUrl}
                      alt={`Dynamic UPI QR for ${activeOrder.orderId}`}
                      className="w-full h-auto rounded-lg object-contain"
                    />
                  </div>
                ) : (
                  <div className="py-8 px-3 text-xs text-slate-600 space-y-2">
                    <div className="font-semibold text-slate-900">Razorpay Checkout Order Ready</div>
                    <p>Click &ldquo;Open Razorpay Checkout&rdquo; to test Card, Netbanking, or UPI (<code>success@razorpay</code> / <code>failure@razorpay</code>).</p>
                  </div>
                )}

                <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-bold text-amber-800">
                  <Clock className="h-3.5 w-3.5" />
                  Expires in {mins}:{secs}
                </div>
              </div>

              <div className="md:col-span-7 space-y-4 text-xs">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Order ID:</span>
                    <span className="font-mono font-bold text-slate-900">{activeOrder.orderId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Gateway Order:</span>
                    <span className="font-mono text-slate-700">{activeOrder.razorpayOrderId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Amount (Locked):</span>
                    <span className="font-bold text-slate-950">₹299.00 INR</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Verification Status:</span>
                    <span className="font-bold text-emerald-700">{activeOrder.status} (Auto-polling)</span>
                  </div>
                </div>

                <p className="text-slate-600 leading-relaxed">
                  Scan this single-use Dynamic UPI QR with Google Pay, PhonePe, Paytm, or BHIM. Your subscription activates automatically as soon as Razorpay confirms the exact ₹299 payment. Partial or ₹1 payments are automatically rejected.
                </p>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={checkingStatus}
                    onClick={() => checkOrderStatus(activeOrder.orderId)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2.5 font-semibold text-white hover:opacity-95 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                    {checkingStatus ? 'Checking Gateway...' : 'Check Payment Status'}
                  </button>

                  {(activeOrder.razorpayKeyId ||
                    subData?.razorpayKeyId ||
                    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID) && (
                    <button
                      type="button"
                      onClick={openRazorpayModalForOrder}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      Open Razorpay Checkout
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleGenerateDynamicOrder}
                    className="rounded-xl border border-slate-200 px-4 py-2.5 font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Regenerate Order
                  </button>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      )}

      {/* Payment History */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-bold text-slate-900">Payment History &amp; Receipts</span>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              disabled={exportingData}
              onClick={handleExportMyData}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {exportingData ? 'Exporting...' : 'Export Billing Summary'}
            </button>
            <a
              href="mailto:shopgenai31@gmail.com?subject=ShopGen%20AI%20Billing%20Support"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              Billing Support
            </a>
          </div>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Method</th>
              <th className="px-4 py-3">Order ID</th>
              <th className="px-4 py-3">Gateway Payment ID</th>
              <th className="px-4 py-3">Amount</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(subData?.payments || []).length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                  No subscription payments recorded yet.
                </td>
              </tr>
            ) : (
              subData.payments.map((p: any) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 text-slate-500">
                    {new Date(p.createdAt).toLocaleString('en-IN')}
                  </td>
                  <td className="px-4 py-3 font-medium">{p.method}</td>
                  <td className="px-4 py-3 font-mono">{p.internalOrderId || p.providerOrderId || '—'}</td>
                  <td className="px-4 py-3 font-mono">{p.providerPaymentId || '—'}</td>
                  <td className="px-4 py-3 font-bold">{formatInr(p.amount)}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        p.status === 'CAPTURED'
                          ? 'bg-emerald-50 text-emerald-700'
                          : p.status === 'PENDING'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {p.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {['CAPTURED', 'REFUNDED'].includes(p.status) ? (
                      <button
                        type="button"
                        onClick={() => downloadReceiptPdf(p.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <Download className="h-3 w-3" /> PDF
                      </button>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}

