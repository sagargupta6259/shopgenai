# ShopGen AI — Founder Super Admin System Report

**Date:** 2026-12-09
**Scope:** Isolated Founder Control Plane (`FOUNDER_SUPER_ADMIN`), Real DB Analytics, Subscription & Account Controls, Security, Audit Trail & CSV Exports.

---

## 1. Founder Authentication & Security Isolation
- **Dedicated Login Route**: `/founder/login` calling `POST /api/auth/founder/login` (normal `/api/auth/login` explicitly blocks `FOUNDER_SUPER_ADMIN` with `403`).
- **Bootstrap Security**: Zero hardcoded Founder credentials in public source code; provisioned strictly via environment-based CLI bootstrap (`npm run bootstrap:founder`). Self-registration always forces `GlobalRole.USER`.
- **Rate Limiting & Session Hygiene**: `@Throttle` applied on login/forgot/reset endpoints; Argon2id hashing; HTTP-only `sameSite=lax` cookies + short-lived JWT access tokens + refresh token rotation; unauthorized `/founder/login` attempts logged (`SECURITY_FAILED_FOUNDER_LOGIN`) and alerted.
- **Two-Factor Authentication (TOTP 2FA)**: Configured and managed directly inside **Founder Settings (`/founder/settings`)** via `/api/auth/2fa/setup` & `/api/auth/2fa/enable` (`otplib` + AES-256-GCM encrypted `twoFactorSecret`) and enforced at `/founder/login`.
- **RBAC Guard**: Every `/api/founder/*` route enforces `JwtAuthGuard` + `FounderGuard` (`403` for tenant users). Founder Super Admin is permanently exempt from ₹299 billing and 10-day trial limits.

---

## 2. Database-Backed Founder Analytics (`/api/founder/analytics` & `/founder/dashboard`)
All metrics query real PostgreSQL records cleanly:
- Total registered users, businesses, and stores (`businesses`, `stores`, `users`)
- Active subscribers (`ACTIVE`), free trial users (`TRIAL_ACTIVE`), expired trials (`TRIAL_EXPIRED`), cancelled subscriptions (`CANCELLED`), past-due/failed (`PAST_DUE` / `PAYMENT_FAILED`), suspended (`SUSPENDED`)
- Total verified subscription revenue, MRR (`activePayingOrgs * ₹299`), today's verified revenue, failed payments, refunds count & refunded INR
- New registrations, trial-to-paid conversion rate, monthly revenue series
- AI usage (`UsageRecord` tokens/requests/estimated cost), WhatsApp messaging usage (`WhatsappMessage` outbound + inbound counts), and live platform health (`PostgreSQL`, `Razorpay`, `AI`, `Email`).

---

## 3. Account, Subscription Controls & Reporting (`/founder/*`)
- **Account Search & Filtering (`/founder/users`)**: Search by name/email/phone, filter by trial/active/expired/suspended status, suspend/reactivate accounts (with mandatory audit reason), extend free trials (`1–90` days with audit reason).
- **Subscription Overrides & Complimentary Grants (`/founder/subscriptions`)**:
  - Grant complimentary access (`POST /api/founder/subscriptions/:orgId/grant`) supporting explicit `days` (`1–3650`) or `expiresAt` timestamp + mandatory audit reason (`complimentaryExpiresAt` enforced automatically on expiry by `JwtAuthGuard` and `BillingLifecycleService`).
  - Revoke/suspend access cleanly with audit logging.
- **Revenue, Refunds & Customer Separation (`/founder/revenue`)**:
  - Tracks platform SaaS subscription payments (`subscriptionId IS NOT NULL`) separately from customer merchant invoices, supports Founder refund recording (`POST /api/founder/payments/:id/refund`) with automatic subscription cancellation check & customer notification.
- **Sanitized CSV Report Export (`GET /api/founder/reports/export?type=subscriptions|payments|businesses`)**:
  - Exports formula-safe (`escapeCsvCell`, UTF-8 BOM) CSV reports excluding passwords, hashes, and tokens; every export writes an immutable `FOUNDER_REPORT_EXPORTED` audit log entry.
- **Immutable Audit Logs (`/founder/audit-logs`)**: Paginated searchable viewer across tenant and Founder administrative actions.
