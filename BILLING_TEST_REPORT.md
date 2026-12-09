# ShopGen AI — Billing, Subscription & Founder Test Report

**Date:** 2026-12-09

---

## 1. Automated Verification Summary

| Suite / Check | Scope & Mode | Result | Evidence |
| --- | --- | --- | --- |
| **TypeScript (`apps/api`)** | `npx --workspace=apps/api tsc --noEmit` | **PASS (0 errors)** | Executed after final backend edits |
| **TypeScript (`apps/web`)** | `npx --workspace=apps/web tsc --noEmit` | **PASS (0 errors)** | Executed after final frontend & doc edits |
| **API Production Build (`build:api`)** | `npm run build:api` (`nest build`) | **PASS** | Compiled cleanly |
| **Web Production Build (`build:web`)** | `npm run build:web` (`next build`) | **PASS (42/42 routes)** | `/pricing`, `/dashboard/subscription`, `/founder/*` all built + typed + linted cleanly |
| **API Unit Tests (`jest --runInBand`)** | `13` test suites (`60` tests), including [billing.service.spec.ts](file:///Users/sagarkumargupta/Downloads/practice/website/my%20app/shopgen-ai/apps/api/src/billing/billing.service.spec.ts) | **PASS (13/13 suites, 60/60 tests)** | Mocked Razorpay SDK & Prisma verifying ₹299/29900 paise plan, tax metadata, recurring subscription consent & signature, `subscription.charged`, `subscription.pending` (`PAST_DUE`), duplicate webhook dedup, and 3d/1d/renewal notifications |
| **Python AI Service (`pytest`)** | `apps/ai-service/tests` | **PASS (14/14 tests)** | Mocked external LLM HTTP transport cleanly |
| **API E2E Suite (`jest-e2e.json`)** | Live PostgreSQL (`shopgen_app` non-superuser RLS) + Live Redis BullMQ + Live Python AI (`:8000`) | **PASS (29/29 scenarios, 15.2s)** | Scenarios 1–29 passed including Test 7 (trial expiration `402`), Test 8 (Dynamic UPI underpayment/duplicate/expiry/webhook), Test 13 & 19 (Founder control plane & guards), and **Test 29** (₹299 plan, duplicate-phone trial guard, subscription PDF receipt, signed `subscription.charged` renewal + duplicate webhook idempotency, lifecycle scan, Founder 45-day complimentary grant with `complimentaryExpiresAt`, analytics counts, sanitized CSV export, and Founder 2FA TOTP enforcement) |
| **Pricing Consistency Sweep** | `grep -rn "₹600\|60000" apps/ docs/` | **PASS** | Zero customer-facing ₹600 references remain (only `money.util.spec.ts` paise math test for `'600.00'` and `ttl: 60000`ms rate limiter config) |

---

## 2. Classification of Test Coverage
- **Local Real Integration Verified**: PostgreSQL 16 + RLS (`32` tables), Prisma non-destructive migration (`5` total applied), Redis BullMQ queues, Argon2id + TOTP 2FA (`otplib`), HMAC-SHA256 webhook signature validation, duplicate webhook `BillingWebhookEvent` rejection, duplicate `providerPaymentId` rejection, `pdfkit` PDF receipt generation, CSV formula sanitization & Founder analytics/export.
- **Mocked / Stubbed Gateway Tests**: Razorpay Orders/QR/Plans/Subscriptions API calls and `payments.fetch` responses (verified via unit test subclass override & E2E `BillingService.prototype` stub when `RAZORPAY_*` keys are absent locally).
- **Blocked Pending Live Credentials / Chrome Remote Debugging**:
  - Real **Razorpay Test/Live Sandbox API transactions** against `api.razorpay.com` require `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in `.env`.
  - Real transactional email inbox delivery requires `EMAIL_PROVIDER_KEY`.
  - Interactive live Chrome DevTools visual walkthrough remained unavailable earlier due to missing `DevToolsActivePort` (all UI changes compiled cleanly in Next.js `42/42` production build).
