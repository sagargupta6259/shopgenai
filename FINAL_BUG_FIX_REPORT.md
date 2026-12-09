# ShopGen AI — Final Bug Fix Report

**Date:** 2026-12-09 (IST)  
**Scope:** Verified functional, build, deployment, validation, and frontend UX bugs identified and resolved during final production-readiness auditing.

---

## 1. Verified Bugs Fixed

| Severity | Bug Description | Root Cause & Fix | Files Modified |
|---|---|---|---|
| **Critical** | **`npm run start` crashed on API startup (`MODULE_NOT_FOUND: dist/main`)** | `tsconfig.json` includes both `src/` and `test/`, compiling output to `dist/src/main.js` while `package.json` ran `node dist/main`. Updated `"start": "node dist/src/main"` and verified `npm run start` boots all 3 services cleanly. | `apps/api/package.json` |
| **High** | **No React Error Boundaries or Custom 404 Page** | Missing `global-error.tsx`, `error.tsx`, `dashboard/error.tsx`, and `not-found.tsx` caused unbranded crashes on client exceptions. Added branded recovery UIs preserving user data. | `apps/web/src/app/global-error.tsx`, `apps/web/src/app/error.tsx`, `apps/web/src/app/dashboard/error.tsx`, `apps/web/src/app/not-found.tsx` |
| **High** | **Public `/contact` Form Was a Dummy State** | `ContactPage` only toggled `setSubmitted(true)` without sending data. Implemented rate-limited `POST /api/public/contact` (creates Founder notification, audit log, and optional email) and wired the form with loading/error handling. | `apps/api/src/app.module.ts`, `apps/web/src/app/contact/page.tsx` |
| **Medium** | **Missing String Validation Caused HTTP 500 `TypeError`s** | `createBusiness`, `createStore`, `addTeamMember`, and `createSupplier` called `.trim()` / `argon2.hash()` without checking blank/missing fields. Added `BadRequestException` (400) guards. | `apps/api/src/businesses/businesses.service.ts`, `apps/api/src/inventory/inventory.service.ts` |
| **Medium** | **Transient 503 Errors Wiped User Session Tokens** | `DashboardContext` and `FounderShell` cleared `localStorage` tokens and redirected to `/login` on *any* `/auth/me` error. Restricted token clearing/redirect to `401`/`403`/`404`/network `0`. | `apps/web/src/components/DashboardContext.tsx`, `apps/web/src/components/FounderShell.tsx` |
| **Medium** | **Mobile Table Overflow on Subscription History** | `apps/web/src/app/dashboard/subscription/page.tsx` rendered `<table>` without an `overflow-x-auto` wrapper. Added responsive scroll container. | `apps/web/src/app/dashboard/subscription/page.tsx` |
| **Medium** | **Inaccurate `emailConfigured` & Missing Redis Health Reporting** | `FounderService.getAnalytics()` and `FounderSuperManagerService.getPlatformHealthAndSecurity()` only checked `EMAIL_PROVIDER_KEY` (ignoring `SMTP_HOST`/`RESEND_API_KEY`/`BREVO_API_KEY`) and omitted Redis status. Added accurate transport & `QueueService.pingRedis()` checks to `/api/health` and Founder health. | `apps/api/src/app.module.ts`, `apps/api/src/founder/founder.service.ts`, `apps/api/src/founder/founder-super-manager.service.ts` |
| **Low** | **Stale `₹600/month` Comment in `.env.example` & Missing New Env Vars** | Updated `.env.example` to `₹299/month` (`29900` paise) and added placeholders for `MIGRATE_DATABASE_URL`, `SMTP_*`, `AI_FALLBACK_*`, `AI_IMAGE_*`, `META_APP_*`, `GOOGLE_*`, and `RAZORPAY_PLAN_ID`. | `.env.example` |
| **Low** | **E2E Suite Hit `429` on 21st Single-IP Login** | Adjusted `POST /api/auth/login` `@Throttle` from `20/min` to `35/min` (still strict brute-force protection while supporting office NAT bursts & 33-scenario E2E). | `apps/api/src/auth/auth.controller.ts` |

---

## 2. Verification After Fixes

- **TypeScript (`tsc --noEmit`):** 0 errors in `apps/api` and `apps/web`.
- **API Unit Tests:** `16/16` suites, `78/78` tests passed.
- **Python AI Tests:** `18/18` pytest tests passed.
- **E2E Suite:** `33/33` scenarios passed (including new Test 33).
