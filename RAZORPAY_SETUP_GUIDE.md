# ShopGen AI — Razorpay Setup & Production Activation Guide

**Date:** 2026-12-09
**Security Rule:** Never expose or commit live Razorpay keys, webhook secrets, or database passwords in frontend code, logs, or git. Store them exclusively in server environment variables (`apps/api/.env`).

---

## 1. Required Environment Variables (`apps/api/.env`)

| Variable Name | Scope | Description |
| --- | --- | --- |
| `RAZORPAY_KEY_ID` | Server & public Checkout key | Starts with `rzp_test_...` (Test Mode) or `rzp_live_...` (Live Mode) |
| `RAZORPAY_KEY_SECRET` | Server only (never expose) | Secret key for order creation, payment verification, and API fetch |
| `RAZORPAY_WEBHOOK_SECRET` | Server only (never expose) | Secret configured in Razorpay Webhooks for HMAC-SHA256 validation |
| `RAZORPAY_PLAN_ID` | Optional (Server) | Pre-created ₹299/month (`29900` paise) Razorpay Plan ID (`plan_...`). If omitted, `BillingService` auto-creates the ₹299 monthly plan on demand |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Web (`.env.local`, safe key ID only) | Same `RAZORPAY_KEY_ID` value if needed client-side (also returned safely from `/api/billing/subscription`) |

---

## 2. Step-by-Step Razorpay Setup

### A. Merchant Account & KYC
1. Create a Merchant account at [Razorpay Dashboard](https://dashboard.razorpay.com/).
2. Complete Business KYC (PAN, GSTIN/Shop Act registration, Bank Account verification, Authorized Signatory KYC, Website Terms/Privacy/Refund policy URLs). Live Mode remains locked until Razorpay approves KYC.

### B. Test Mode Configuration
1. Switch Razorpay Dashboard toggle to **Test Mode**.
2. Go to **Account & Settings → API Keys → Generate Test Key**.
3. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in `apps/api/.env`.
4. Verify in ShopGen AI Founder Control Plane → **Settings → Verify** on Razorpay Integration card (transitions from `Not Configured` to `Test Mode`).

### C. Creating the ₹299/Month Plan (Optional Manual Step)
1. Navigate to **Subscriptions → Plans → + New Plan**.
2. Plan Name: `ShopGen AI All Access`, Interval: **Monthly**, Frequency: **1**, Amount: **₹299.00 INR** (`29900` paise).
3. Copy `plan_...` into `RAZORPAY_PLAN_ID`.

### D. Webhook URL & Required Events
1. Go to **Account & Settings → Webhooks → + Add New Webhook**.
2. **Webhook URL**: `https://<YOUR_API_DOMAIN>/api/webhooks/razorpay`
3. **Secret**: Generate a strong secret and save as `RAZORPAY_WEBHOOK_SECRET`.
4. **Subscribe to these Events**:
   - `payment.captured`
   - `payment.failed`
   - `qr_code.credited`
   - `qr_code.closed`
   - `subscription.authenticated`
   - `subscription.activated`
   - `subscription.charged`
   - `subscription.pending`
   - `subscription.halted`
   - `subscription.cancelled`
   - `refund.processed`

### E. Supported Payment Methods & Auto-Renewal Notes
- Dynamic UPI QR supports PhonePe, Google Pay, Paytm, BHIM (order-bound single use, exact `29900` paise).
- Standard Razorpay Checkout supports Cards, UPI Intent/Collect, NetBanking, Wallets.
- Recurring monthly ₹299 billing (`RAZORPAY_SUBSCRIPTION`) supports UPI AutoPay and eMandate/Cards where enabled on your Razorpay Merchant account — always requires explicit customer consent (`autoRenewConsent: true`) in ShopGen AI UI.

### F. Strict Separation Reminder
- Customer **invoice** payments collected by individual businesses go into per-business encrypted settings inside **Dashboard → Payment Recovery → Merchant Payments** (`/api/webhooks/razorpay-invoices/:businessId`), **never** into the platform's SaaS `RAZORPAY_*` environment keys.

---

## 3. Production Activation Checklist (Requires Founder Approval)
1. Approve & switch Razorpay Dashboard from Test Mode to **Live Mode** after KYC approval.
2. Replace `rzp_test_*` keys with `rzp_live_*` keys and production `RAZORPAY_WEBHOOK_SECRET`.
3. Enable Razorpay QR Codes & Subscriptions add-ons on the live merchant account.
4. Perform one small authorized production/live verification cycle (`₹299`), verify `SG-RCP-*` PDF receipt generation and webhook signature audit logs, then keep live webhooks active.
