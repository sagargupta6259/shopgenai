# ShopGen AI — P0 Security Fix Report

**Date:** 2026-12-09 (IST)  
**Scope:** Completion of both P0 security fixes identified in `LIVE_AUDIT_REPORT.md`:
1. Eliminate raw `resetToken` and `verificationToken` exposure in API responses and prevent email-existence enumeration in `forgot-password`.
2. Enforce end-to-end PostgreSQL tenant isolation, remove the empty `app.org_id` RLS bypass, scope all tenant operations (including intra-org Business A vs Business B boundaries), and add full regression test evidence.

---

## 1. Pre-Change Safety & Database Backup

- **Database Backup Executed Before Schema/Policy Changes:** `bash scripts/db-backup.sh`
  - **Backup Archive:** `.backups/postgres/shopgen_ai_20261208_183621.dump` (`518512 bytes`)
  - **Checksum File:** `.backups/postgres/shopgen_ai_20261208_183621.dump.sha256`
- **Database Integrity:** Zero database resets, drops, or destructive migrations were executed. Existing data remains preserved.

---

## 2. Files Changed

### Created
- `apps/api/src/prisma/tenant-context.ts`
- `apps/api/src/prisma/tenant-context.interceptor.ts`
- `apps/api/src/common/tenant-scope.util.ts`
- `apps/api/src/auth/auth.service.spec.ts`
- `SECURITY_FIX_REPORT.md`

### Modified
- `apps/api/src/auth/auth.service.ts`
- `apps/api/src/auth/guards.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/prisma/prisma.service.ts`
- `apps/api/src/common/founder-notify.util.ts`
- `apps/api/src/billing/billing.service.ts`
- `apps/api/src/invoices/invoices.service.ts`
- `apps/api/src/invoices/whatsapp.service.ts`
- `apps/api/src/businesses/businesses.service.ts`
- `apps/api/src/products/products.service.ts`
- `apps/api/src/inventory/inventory.service.ts`
- `apps/api/src/sales/sales.service.ts`
- `apps/api/src/ads/ads.service.ts`
- `apps/api/prisma/rls.sql`
- `apps/api/test/shopgen.e2e-spec.ts`
- `apps/web/src/app/forgot-password/page.tsx`
- `apps/web/src/app/register/page.tsx`

---

## 3. Security Fixes Implemented

### A. Password Reset & Verification Token Hardening
- **`apps/api/src/auth/auth.service.ts`**:
  - `register()` never returns `verificationToken` in HTTP responses, even when `EMAIL_PROVIDER_KEY` is unconfigured.
  - `forgotPassword()` never returns `resetToken` in HTTP responses under any environment (`production`, `development`, or `test`).
  - `forgotPassword()` returns the exact same payload (`{ message: 'If an account exists for that email, password reset instructions have been issued.' }`) for active, soft-deleted, and unknown email addresses, preventing account-existence enumeration and catching mail-transport errors silently.
  - Tokens remain generated via `generateSecureToken(32)` and stored exclusively as SHA-256 hashes (`sha256(rawToken)`) with expiration and single-use `usedAt` checks; `resetPassword()` preserves password hashing (`argon2id`) and revokes all prior refresh tokens.
- **`apps/web/src/app/register/page.tsx` & `apps/web/src/app/forgot-password/page.tsx`**:
  - Removed frontend test-mode raw token display and auto-verify handlers expecting API-leaked tokens while preserving `/verify-email` and `/reset-password` token submission flows.

### B. Tenant Isolation, Business A vs Business B Scoping & PostgreSQL RLS
- **`apps/api/prisma/rls.sql` (applied live to PostgreSQL)**:
  - Removed `OR coalesce(current_setting('app.org_id', true), '') = ''` across all **31** tenant-scoped tables so an unset or empty `app.org_id` returns zero rows and rejects writes.
  - Enabled `ALTER TABLE ... FORCE ROW LEVEL SECURITY` alongside `ENABLE ROW LEVEL SECURITY` on all 31 tables.
  - Enforced both `USING` and `WITH CHECK` policies requiring explicit Founder privilege (`app.is_founder = 'true'`) or a non-empty matching tenant UUID (`nullif(current_setting('app.org_id', true), '') IS NOT NULL AND "organizationId"::text = current_setting('app.org_id', true)`).
- **`apps/api/src/prisma/` (`tenant-context.ts`, `tenant-context.interceptor.ts`, `prisma.service.ts`, `app.module.ts`)**:
  - Added global `TenantContextInterceptor` (`APP_INTERCEPTOR`) binding `organizationId` and `isFounder` into `AsyncLocalStorage` across every HTTP request.
  - Extended `PrismaService` via `$extends`, context-aware `$transaction`, `withTenantContext()`, and `withFounderContext()` so all Prisma model queries and transactions execute inside PostgreSQL transactions with local `set_config('app.org_id', ..., true)` and `set_config('app.is_founder', ..., true)` applied.
- **Auth, Guard, Notification & Webhook System Context Boundaries**:
  - Updated `JwtAuthGuard` and `SubscriptionGuard` (`apps/api/src/auth/guards.ts`) to run `subscriptions`/`notifications` operations inside `withTenantContext()` and throw `403 Forbidden ('Organization context required')` whenever a non-founder user lacks an `organizationId`.
  - Updated `AuthService.verifyEmail()` and `AuthService.getMe()` to set/scope `app.org_id` explicitly.
  - Wrapped `notifyFounders()` (`founder-notify.util.ts`) in `withFounderContext()`, and wrapped post-HMAC webhook lookups/updates in `BillingService` and `WhatsappService` with explicit `withFounderContext()` / `withTenantContext()`.
- **Intra-Org Business A vs Business B Access Control (`apps/api/src/common/tenant-scope.util.ts`)**:
  - Enforced consistent `assertAssignedBusinessAccess()` / `resolveScopedBusinessId()` guards across `BusinessesService`, `ProductsService`, `InventoryService` (suppliers, purchases, stock adjustments, stock transfers), `SalesService` (sales, returns, receipts, expenses, customers), `AdsService` (ad accounts, campaigns, approvals), and `InvoicesService` (payment recording, opt-in, reminders).

---

## 4. Test Results (Executed After Final Edit)

| Verification Command | Result | Scope & Evidence |
|---|---|---|
| `npx --workspace=apps/api tsc --noEmit` | **Passed (`0` errors)** | Full NestJS API typecheck |
| `npx --workspace=apps/web tsc --noEmit` | **Passed (`0` errors)** | Full Next.js web typecheck |
| `npm --workspace=apps/api test` | **Passed (`7/7` suites, `26/26` tests)** | Includes `src/auth/auth.service.spec.ts` proving `register()` and `forgotPassword()` never return raw tokens in `NODE_ENV=production`, store 64-char SHA-256 hashes, and return identical responses for existing/deleted/missing emails |
| `npm --workspace=apps/api run test:e2e` | **Passed (`1/1` suite, `24/24` tests)** | Full `test/shopgen.e2e-spec.ts` including Tests **23** & **24**: production token non-exposure, indistinguishable forgot-password responses, no-org `403` blocking across 7 tenant APIs, intra-org Business A vs Business B `403` blocking across businesses, stores, products, reports, suppliers, customers, stock adjustments, sales, expenses, and ads, plus direct SQL verification under a `NOSUPERUSER NOBYPASSRLS` Postgres role |
| PostgreSQL `pg_class` verification | **Verified** | `31` tenant tables confirmed with `relrowsecurity = t` and `relforcerowsecurity = t` |

---

## 5. Remaining Risks

1. **PostgreSQL Superuser Role in Local `apps/api/.env`**
   - `DATABASE_URL` in `apps/api/.env` currently connects as local Homebrew PostgreSQL superuser `sagarkumargupta` (`usesuper = t`, `usebypassrls = t`). PostgreSQL superusers inherently bypass RLS policies regardless of `FORCE ROW LEVEL SECURITY`.
   - **Mitigation:** In staging/production (and if strict runtime DB enforcement is desired locally), connect the NestJS API via a dedicated PostgreSQL role created with `NOSUPERUSER NOBYPASSRLS` and reserve superuser/owner credentials solely for Prisma schema migrations.
2. **Email Provider Not Configured (`EMAIL_PROVIDER_KEY` Unset)**
   - Because raw `verificationToken` and `resetToken` values are no longer returned in API responses and `EMAIL_PROVIDER_KEY` is currently unset in `apps/api/.env`, new registrations and password-reset requests cannot deliver verification/reset links over email until a transactional email provider (SMTP/Resend/SendGrid) is configured.
3. **Existing `apps/api` Runtime Process Requires Restart to Pick Up Code Changes**
   - If an older background `npm run dev` server (started before these edits) is running without Nest `--watch` reloading cleanly or needs updated guards/interceptors, restart the API process so the live `:4000` listener runs the newly compiled code.
4. **Non-P0 Items Previously Noted in `LIVE_AUDIT_REPORT.md`**
   - Python AI service (`:8000`) startup/OCR support, Razorpay/Meta WhatsApp production keys, Redis/BullMQ background scheduling, and frontend deep-link query handling remain out of scope for this P0 security fix.
