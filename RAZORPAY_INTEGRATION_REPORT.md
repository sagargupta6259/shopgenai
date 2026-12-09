# ShopGen AI — Razorpay Integration Report

**Date:** 2026-12-09
**Pricing Standard:** Single Plan **ShopGen AI All Access — ₹299/month INR** (`SUBSCRIPTION_AMOUNT_PAISE = 29900`, all applicable taxes included), **10-Day Free Trial**, **Founder Super Admin permanent free access**.

---

## 1. Razorpay Architecture Overview
Integrated official `razorpay` Node SDK (`apps/api/src/billing/billing.service.ts` & `billing.controller.ts`) with strict separation between **ShopGen AI platform subscriptions** (`/api/billing/*`, `/api/webhooks/razorpay`) and **individual business customer invoice payments** (`/api/invoices/:id/payment-link`, `/api/webhooks/razorpay-invoices/:businessId`).

### Supported Payment Flows
1. **Dynamic Single-Use UPI QR & Standard Checkout (`POST /api/billing/dynamic-upi/order` & `/api/billing/verify-payment`)**
   - Server locks amount to exact `29900` paise (`₹299.00 INR`) and `15-minute` expiry (`DYNAMIC_QR_EXPIRY_SECONDS = 900`).
   - Requires explicit customer consent (`consentGiven: true`).
   - Verifies Razorpay order/payment HMAC-SHA256 signature (`razorpayOrderId|razorpayPaymentId`) plus server-side `razorpay.payments.fetch(...)` amount, currency (`INR`), `captured` status, and customer `organizationId` notes before activating.
2. **Official Razorpay Monthly Recurring Subscriptions (`POST /api/billing/recurring-subscription` & `/api/billing/verify-subscription`)**
   - Requires both `consentGiven: true` AND explicit `autoRenewConsent: true` before enabling recurring authorization.
   - Uses `RAZORPAY_PLAN_ID` if configured or creates a monthly ₹299 plan (`29900` paise) via `razorpay.plans.create(...)`, then creates a live subscription via `razorpay.subscriptions.create(...)`.
   - Verifies subscription checkout signature (`razorpayPaymentId|razorpaySubscriptionId`) via HMAC-SHA256 + gateway payment fetch.
3. **Webhook Reconciliation (`POST /api/webhooks/razorpay`)**
   - Enforces `X-Razorpay-Signature` HMAC-SHA256 using `RAZORPAY_WEBHOOK_SECRET` and persistent event-key deduplication (`BillingWebhookEvent`).
   - Handles:
     - `qr_code.credited` & `payment.captured` -> idempotent activation + period update
     - `subscription.authenticated` & `subscription.activated` -> records consent & `autoRenewEnabled: true` without unverified period extension
     - `subscription.charged` -> creates cycle payment record and invokes atomic `activateVerifiedPayment` (never double-extending on duplicate webhook events)
     - `subscription.pending` -> transitions subscription & organization to `PAST_DUE`, records `lastFailureReason`/`lastFailureAt`, alerts customer & Founder
     - `subscription.halted` -> transitions to `SUSPENDED`
     - `subscription.cancelled` -> marks `CANCELLED`, clears `autoRenewEnabled`
     - `payment.failed` -> marks `PAYMENT_FAILED`, records failure details, sends `PAYMENT_FAILED` notification
     - `refund.processed` -> marks payment `REFUNDED` (`refundedAt`, `refundReason`) & sends `PAYMENT_REFUNDED` notification
4. **Downloadable Billing Receipts (`GET /api/billing/payments/:paymentId/receipt.pdf`)**
   - Generates binary PDF receipts via `pdfkit` (`%PDF-`) containing receipt number (`SG-RCP-YYYYMM-XXXXXX`), ₹299 tax-included breakdown, internal order ID, and gateway payment ID.

---

## 2. Modified Files
- `apps/api/prisma/schema.prisma` & `apps/api/prisma/migrations/20261209112500_billing_lifecycle_razorpay_subscriptions/migration.sql`
- `apps/api/src/billing/billing.service.ts`
- `apps/api/src/billing/billing.controller.ts`
- `apps/api/src/billing/billing.module.ts`
- `apps/web/src/app/dashboard/subscription/page.tsx`

---

## 3. External API Blocker
- Local `.env` does not contain `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, or `RAZORPAY_WEBHOOK_SECRET`. All checkout/subscription/webhook flows were verified locally via official SDK test mocks, HMAC verification tests, and E2E integration suites (live Razorpay sandbox/production keys must be entered by the Founder before live charges).
