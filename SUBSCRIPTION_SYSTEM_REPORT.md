# ShopGen AI — Subscription Lifecycle & Pricing System Report

**Date:** 2026-12-09
**Plan Configuration:** Single Plan — **ShopGen AI All Access (₹299/month INR, taxes included)**, **10-Day Free Trial**, **Founder Super Admin free lifetime access**.

---

## 1. Standardized ₹299 Single-Plan Pricing
- Backend (`apps/api/src/billing/billing.service.ts`, `apps/api/src/auth/auth.service.ts`, `apps/api/src/founder/founder.service.ts`): Locked strictly to `priceInr: 299.0` (`29900` paise), `trialDays: 10`, `singlePlanOnly: true`, `taxIncluded: true`.
- Frontend (`/pricing`, `/dashboard/subscription`, `DashboardShell`, `/dashboard/payment-recovery`, `/founder/dashboard`, `/founder/subscriptions`, `/founder/settings`, `/docs/FOUNDER_SETUP.md`): Zero customer-facing `₹600`, Starter, Growth, or Business Pro tiers remain anywhere in `apps/` or `docs/`.
- Historical payment records and existing customer data remain 100% intact.

---

## 2. 10-Day Free Trial & Anti-Abuse Safeguards
- **Automatic Activation (`AuthService.verifyEmail`)**: Verifying an owner email creates the tenant organization, primary business, default store, membership, and `Subscription` (`TRIAL_ACTIVE`, 10-day window) without requiring payment details.
- **Duplicate Trial Abuse Prevention**:
  - `user.trialUsed` + `organization.hasUsedTrial` block repeated trials on the same account.
  - When a registration supplies a mobile number (`phone`) already used by another verified trial account (`trialUsed: true`), the new account is created cleanly in `TRIAL_EXPIRED` state (`TRIAL_ALREADY_CLAIMED` notice) without blocking signup or harming unique businesses without shared phones.
- **Backend Trial Enforcement (`JwtAuthGuard` & `SubscriptionGuard`)**:
  - Server transitions expired `TRIAL_ACTIVE` -> `TRIAL_EXPIRED` and enforces `402 SUBSCRIPTION_REQUIRED` on gated workspace endpoints while leaving `/auth/*`, `/billing/*`, `/businesses`, and `/auth/privacy/export` accessible for checkout, support, and data export.

---

## 3. Complete Subscription Lifecycle States & Notifications
Supported `SubscriptionStatus` enum states (`apps/api/prisma/schema.prisma`):
- `TRIAL_ACTIVE`
- `TRIAL_EXPIRED`
- `ACTIVE`
- `PAYMENT_PENDING`
- `PAYMENT_FAILED`
- `PAST_DUE`
- `CANCELLED`
- `EXPIRED`
- `SUSPENDED`

### BullMQ Background Lifecycle Scanner (`apps/api/src/billing/billing-lifecycle.service.ts`)
- Runs on Redis/BullMQ repeatable queue (`billing-lifecycle`, every 6 hours) and exposes `processLifecycleNotifications()`:
  - **3 Days Before Trial Expiry** (`TRIAL_REMINDER_3D`)
  - **1 Day Before Trial Expiry** (`TRIAL_REMINDER_1D`)
  - **Trial Expiry Day** (`TRIAL_EXPIRED` + transition + Founder notification)
  - **Upcoming Monthly Renewal (3 Days Before `currentPeriodEnd`)** (`RENEWAL_UPCOMING_3D`)
  - **Complimentary Access Expiry** (`complimentaryExpiresAt <= now` -> `EXPIRED`)
- Notifications use idempotent type + billing/trial window checks so duplicates are prevented, and email dispatches occur strictly via `IntegrationDiagnosticsService.sendTransactionalEmailIfReady` only when `EMAIL_PROVIDER_KEY` is configured.

---

## 4. Customer Billing Dashboard (`apps/web/src/app/dashboard/subscription/page.tsx`)
Displays live DB status, trial countdown, start & next billing date, tax-included ₹299 rate, payment failure notice (`lastFailureReason`), Dynamic UPI QR + Standard Checkout + Optional Auto-Renew Monthly Subscription, Cancel Subscription, Payment History with PDF receipt download, Billing Support link, and JSON Billing Export (`/billing/export-summary`).
