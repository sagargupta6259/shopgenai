# ShopGen AI — Billing, Trial & Founder Security Report

**Date:** 2026-12-09

---

## 1. Financial Integrity & Fraud Prevention
1. **Strict ₹299 Server-Side Pricing**: Payment orders (`29900` paise) and Razorpay subscription plans are always computed server-side in `BillingService`; client-supplied amounts are never accepted.
2. **Signature & Gateway Verification**:
   - Order payments require `HMAC_SHA256(razorpayOrderId|razorpayPaymentId)` verification AND live `razorpay.payments.fetch(...)` verification (`amount === 29900`, `currency === 'INR'`, `status === 'captured'`).
   - Subscription payments require `HMAC_SHA256(razorpayPaymentId|razorpaySubscriptionId)` + gateway fetch.
   - Webhooks require timing-safe `HMAC_SHA256` signature verification (`X-Razorpay-Signature`) against raw request body bytes.
3. **Customer Identity Binding**: `activateVerifiedPayment` rejects mismatched `notes.organizationId` (`INVALID_CUSTOMER_IDENTITY_REJECTED`, `400 Bad Request`).
4. **Duplicate Payment & Webhook Idempotency**:
   - `Payment.providerPaymentId` unique index + atomic `updateMany({ where: { id, status: { not: 'CAPTURED' } } })` + `BillingWebhookEvent.eventKey` prevent concurrent webhook/poll races or replay attacks from double-activating or double-extending periods (`409 Conflict` / `{ duplicate: true }`).
   - Verified lookup ordering prevents a replayed `providerPaymentId` inside a new order payload from masquerading as an idempotent replay on the old payment row.
5. **Explicit Customer Consent**: Both one-time ₹299 orders (`consentGiven`) and recurring subscriptions (`consentGiven && autoRenewConsent`) enforce explicit opt-in checkboxes/DTO validation server-side.
6. **Strict SaaS vs Merchant Separation**:
   - Platform billing uses `RAZORPAY_*` keys and writes `Payment` rows with `subscriptionId`.
   - Customer invoice payment links (`InvoicesService`) use each business's own encrypted merchant Razorpay keys or Merchant UPI VPA (`BUSINESS_RAZORPAY_LINK` / `BUSINESS_UPI_INTENT`) with isolated `/api/webhooks/razorpay-invoices/:businessId`.

---

## 2. Database & Runtime Isolation Verification
- Applied non-destructive schema migration (`20261209112500_billing_lifecycle_razorpay_subscriptions`) after taking full PostgreSQL backup (`.backups/postgres/shopgen_ai_20261209_112351.dump`).
- API continues operating under dedicated runtime PostgreSQL role `shopgen_app` (`NOSUPERUSER`, `NOBYPASSRLS`) with `32` RLS-forced tenant tables (`apps/api/prisma/rls.sql`).
- Cross-tenant `Payment`, `Subscription`, `Invoice`, `WhatsappAccount`, and Founder admin boundaries enforced cleanly across unit and E2E tests.
- All sensitive exports (`/billing/export-summary`, `/founder/reports/export`) exclude passwords, private keys, and encrypted credential fields, and escape spreadsheet formulas (`escapeCsvCell`).
