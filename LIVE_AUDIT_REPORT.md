# ShopGen AI — Live Read-Only Audit Report

**Audit Date:** 2026-12-09 (IST)  
**Workspace:** `/Users/sagarkumargupta/Downloads/practice/website/my app/shopgen-ai`  
**Audit Scope:** Strict read-only codebase, runtime port, API, database, test suite, and integration audit across all 10 requested functional areas. Zero existing files were modified or deleted.

---

## 1. Live Runtime & Test Snapshot

| Check | Result | Observed Evidence |
|---|---|---|
| **Next.js Frontend (`:3000`)** | Running (PID `7921`) | **40 / 40** `page.tsx` routes returned HTTP `200` on `http://127.0.0.1:3000` |
| **NestJS API (`:4000`)** | Running (PID `7943`) | `GET /api/health` returned `{"status":"ok","service":"shopgen-ai-api","database":"connected"}`; protected endpoints return `401 Unauthorized` without JWT |
| **PostgreSQL (`:5432`)** | Running (PID `841`) | `prisma migrate status`: `3 migrations found`, `Database schema is up to date!`; **47** public tables, **31** tables with RLS enabled (`31` policies) |
| **Python AI Microservice (`:8000`)** | **Not Running** | No process listening on `:8000`; `scripts/run-all.mjs` starts only `apps/api` and `apps/web` |
| **Redis (`:6379`)** | **Not Running** | No process listening on `:6379`; no Redis/BullMQ imports found in `apps/api/src` |
| **TypeScript (`tsc --noEmit`)** | Passed (`0` errors) | Both `apps/api` and `apps/web` compiled cleanly |
| **Backend Unit Tests** | Passed (`24 / 24`) | `6` Jest suites (`products`, `whatsapp`, `integrations`, `security.util`, `prisma-exception.filter`, `money.util`) |
| **Backend E2E Tests** | Passed (`22 / 22`) | `apps/api/test/shopgen.e2e-spec.ts` passed all 22 end-to-end test scenarios |

---

## 2. Ten-Area Audit Summary

| # | Audit Area | Status | Key Observation |
|---|---|---|---|
| 1 | **Frontend pages & navigation** | Partially Working | All 40 Next.js routes return HTTP `200`, sidebar/hub/search (`⌘K`) work, RBAC visibility is enforced in `navigation.ts`. However, **21 deep-link URLs** (`?action=`, `?tab=`, `?focus=`, `#returns`) in `apps/web/src/lib/navigation.ts` are ignored by target pages, and invalid workspace slugs return HTTP `200`. |
| 2 | **Backend APIs** | Mostly Working | **15 `@Controller()` modules** (`Auth`, `Founder`, `Businesses`, `Products`, `Inventory`, `Sales`, `Reports`, `Invoices`, `WhatsAppWebhook`, `Ads`, `Ai`, `Billing`, `Search`, `Files`, `Health`) pass unit & E2E suites. External provider endpoints return structured `503` / fallback responses due to missing keys. |
| 3 | **Database connection** | Working (with RLS gap) | Live PostgreSQL `shopgen_ai` connected cleanly with seeded/test records (`17` users, `11` orgs, `12` businesses, `14` stores, `37` products, `15` sales, `6` purchases, `1` invoice, `12` AI conversations). `rls.sql` is applied on 31 tables, but `withTenantContext()` is invoked in only 1 service (`BusinessesService`). |
| 4 | **Login & registration** | Partially Working | Argon2id password hashing, JWT + 2FA TOTP, role-separated `/auth/login` vs `/auth/founder/login`, email verification, and 10-day trial creation work end-to-end. However, `EMAIL_PROVIDER_KEY` is unconfigured, causing `register()` and `forgotPassword()` to return raw `verificationToken` / `resetToken` in API responses and UI. |
| 5 | **Dashboard** | Working | `DashboardOverviewPage` (`apps/web/src/app/dashboard/page.tsx`) fetches `/reports/dashboard` with business/store/date filters, renders KPI cards, quick links, loading skeletons, and error banners. |
| 6 | **Products & inventory** | Working (scanner/import tested) | Product CRUD, edit modal, CSV import/export, barcode lookup/dedup/open-catalog enrichment, camera scanner (`zxing-wasm` / `@zxing/library`), stock adjustment, inter-store transfers, low-stock alerts, and WAC calculation work and are E2E-tested. |
| 7 | **Purchase & sales** | Working | Purchase recording updates inventory batches and WAC; POS checkout handles multi-item billing, optional walk-in vs `+91` customer mobile, idempotency keys, COGS snapshots, partial returns with discount accounting, PDF receipts, and `wa.me` bill share links. |
| 8 | **Profit tracker** | Working | `ReportsService` and `SalesService.recalculateDailySummary()` compute revenue, COGS, returns, discounts, expenses, gross profit, and net profit in paise (`money.util`), with daily/monthly breakdowns, top/loss-making product profitability, store comparison, and CSV export. |
| 9 | **Payment recovery** | Partially Working | Invoice staging, customer credit tracking, owner approval gates, and opt-in enforcement work; Meta WhatsApp Cloud API delivery is blocked in `CONFIGURATION_PENDING` mode because all 6 `WHATSAPP_*` env credentials are empty (`apps/api/.env`), and background cron/queue scheduling is absent. |
| 10 | **AI features** | Partially Working | Rule/intent routing with grounded database metrics (`AiService`), deterministic ad variation drafts, and deterministic regex invoice text parsing work. However, Python FastAPI service (`:8000`) is down, `AI_API_KEY` is unset (no live LLM completions), image invoice uploads lack real OCR, and external Ad publishing is disabled. |

---

## 3. Fully Working Features

1. **Multi-Tenant Core & Auth Guards (`apps/api/src/auth`, `apps/api/src/common`)**
   - Separate Founder login (`/auth/founder/login`) vs Tenant login (`/auth/login`) with Argon2id hashing, refresh token rotation, optional TOTP 2FA (`setupTwoFactor` / `enableTwoFactor`), CSRF origin checks (`createCsrfOriginMiddleware()`), Helmet headers, and NestJS throttler rate limiting (`120 req / 60s`).
   - Role-based access control (`BUSINESS_OWNER`, `BUSINESS_ADMIN`, `STORE_MANAGER`, `ACCOUNTANT`, `STAFF`, `MARKETING_MANAGER`, `AGENCY_*`) including hiding COGS/gross profit/purchase costs from `STAFF` (`SalesService`, `ModuleWorkspaceHub`, `ProductsPage`).
   - DPDP data export (`/auth/privacy/export`) and account deletion request (`/auth/privacy/delete-account`).

2. **Database Schema, Migrations & Core Business Data (`apps/api/prisma`)**
   - PostgreSQL `shopgen_ai` connection healthy, all 3 Prisma migrations up to date, `47` tables present.
   - Multi-business and multi-store creation, branch switching via `DashboardContext`, store archiving (`DELETE /api/stores/:id`), and cross-store comparison (`/stores/compare`).

3. **Catalog, Barcode System & Inventory Operations (`apps/api/src/products`, `apps/api/src/inventory`)**
   - Product creation/editing (`/dashboard/products`), category mapping, leading-zero barcode validation & uniqueness checks, Open Food/Beauty catalog lookup (`/products/barcode-enrich`), and camera/photo/manual barcode scanner (`BarcodeScannerModal.tsx` with `zxing-wasm` and `@zxing/library`).
   - Bulk CSV import with UTF-8 BOM/quoted-comma handling and CSV export with formula-injection protection.
   - Stock adjustments (`/inventory/adjust`), inter-store transfers (`/inventory/transfer`), inventory valuation (WAC), and low-stock/dead-stock intelligence (`/inventory/intelligence`).

4. **Purchases, POS Sales & Returns (`apps/api/src/inventory`, `apps/api/src/sales`)**
   - Supplier directory and purchase bill recording (`/purchases`) with batch tracking and weighted average cost updates.
   - POS billing counter (`/dashboard/sales`) with barcode cart scanning, discount input, walk-in or customer checkout, idempotency protection (`x-idempotency-key`), PDF receipt generation (`/sales/:id/receipt.pdf`), `wa.me` direct bill share link fallback, and partial sales returns (`/sales/:id/return`) updating inventory and profit summaries.

5. **Expenses & Smart Profit Tracker (`apps/api/src/reports`, `apps/web/src/app/dashboard/profit`, `expenses`, `reports`)**
   - Expense recording (`/expenses`) across categories (Rent, Staff Salary, Electricity & Internet, Logistics & Packaging, Marketing, Other) immediately reflected in net profit.
   - Exact integer paise arithmetic (`toPaise` / `fromPaise`) across `/reports/dashboard`, `/reports/profit/daily`, `/reports/profit/monthly`, `/reports/products/top`, and CSV profit export (`/reports/profit/export`).

6. **Founder Control Plane & Audit Logging (`apps/api/src/founder`, `apps/web/src/app/founder`)**
   - Protected `/founder/*` analytics, tenant inspector, search modal, automation rules/kill switches, founder approvals, system health/integrations summary, notifications, and paginated audit logs.

---

## 4. Partially Working Features

1. **Frontend Workspace & Deep-Link Navigation (`apps/web/src/lib/navigation.ts`)**
   - Top-level navigation, collapsible sidebar, favorites/recent history, universal search (`⌘K`), and bilingual (`EN / हिंदी`) UI switcher work.
   - However, **21 deep-link query/hash URLs** in `MODULES.tools` and `QUICK_ACTIONS` (e.g., `/dashboard/inventory?tab=adjust|transfer|alerts`, `/dashboard/purchases?action=new`, `/dashboard/products?action=add|focus=pricing|focus=barcode`, `/dashboard/sales?tab=pos|history|history#returns|focus=discount`, `/dashboard/suppliers?action=add`, `/dashboard/expenses?action=add`, `/dashboard/payment-recovery?action=upload`, `/dashboard/customers?action=add|focus=segments`) do not activate the advertised tab/form/scroll target because those pages never read `?tab=`, `?action=`, `?focus=`, or `#returns`.

2. **User Registration & Password Recovery (`apps/api/src/auth/auth.service.ts`)**
   - Account creation, 10-day free trial provisioning (`TRIAL_ACTIVE`), duplicate trial prevention, and password reset work against the DB, but because `EMAIL_PROVIDER_KEY` is unconfigured, real verification/reset emails are never sent.

3. **AI Business Advisor (`apps/api/src/ai/ai.service.ts`, `apps/web/src/app/dashboard/advisor/page.tsx`)**
   - Works end-to-end for grounded intent detection (Today's Profit, Yesterday's Revenue, Top Profit Products, Best Store, Pending Payments, Low Stock, Loss/Waste, Monthly Expenses) returning verified DB numbers in EN/HI and persisting `AiConversation` + `UsageRecord` rows.
   - Free-form LLM explanation (`explain-advisor`) is skipped because `:8000` is unreachable and `AI_API_KEY` is unset; responses fall back to static deterministic templates.

4. **AI Invoice OCR & Payment Recovery (`apps/api/src/invoices`, `apps/web/src/app/dashboard/payment-recovery/page.tsx`)**
   - Works for **pasted raw text** or plain `.txt/.csv` invoice extraction, owner-approved reminder staging, customer reply classification (`DISPUTE`, `CLAIMS_PAID`, `PROMISE_TO_PAY`, `NEED_TIME`), and manual `wa.me` direct-chat links.
   - Fails to perform real image OCR on scanned PNG/JPG invoices (see Broken/Missing sections) and cannot send automated WhatsApp Cloud API template messages without `WHATSAPP_*` env credentials.

5. **AI Advertising Manager (`apps/api/src/ads/ads.service.ts`, `apps/web/src/app/dashboard/advertising/page.tsx`)**
   - Generates template-based EN/HI ad copy variations, saves `AdCampaign` drafts, tracks metrics, and records approval state internally.
   - External publishing to Meta Ads / Google Ads is intentionally disabled (`status: 'PENDING_API_APPROVAL'`, `publishingEnabled: false`).

6. **Subscription Billing (`apps/api/src/billing/billing.service.ts`, `apps/web/src/app/dashboard/subscription/page.tsx`)**
   - Trial status display, 10-day countdown, webhook idempotency logic, signature verification, and cancellation flow are implemented and E2E-tested with mocks.
   - Live checkout and Dynamic UPI QR creation fail with `503 GATEWAY_NOT_CONFIGURED` in the current runtime because `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are missing.

---

## 5. Broken Features (Non-Functional in Current Setup)

1. **Python AI Microservice Runtime (`http://localhost:8000`)**
   - `apps/api/.env` configures `AI_SERVICE_URL="http://localhost:8000"`, while `scripts/run-all.mjs` only spawns `apps/api` (`:4000`) and `apps/web` (`:3000`). Nothing runs on port `8000`, so every API call to `/ocr/extract-invoice`, `/ai/explain-advisor`, `/ai/generate-ads`, and `/ai/classify-reply` fails with connection refused and silently degrades to NestJS fallbacks.

2. **Image / Photo Invoice Extraction (`POST /api/invoices/upload` & `POST /ocr/extract-invoice`)**
   - When uploading a JPEG/PNG invoice photo without manual `raw_text`, `apps/api` falls back to `file.buffer.toString('utf8')` when `:8000` is offline (`invoices.service.ts:96`), and even `apps/ai-service/main.py:88` only scans binary bytes via `re.findall(r"[A-Za-z0-9₹.,:/\-\s]{4,}", content.decode("latin-1"))` (no Tesseract/Vision OCR library is used despite `pillow` being in `requirements.txt`). Binary image uploads produce `Unknown Customer` and `amount: 0`.

3. **Live ₹299 Subscription Checkout & Dynamic UPI QR Generation**
   - `POST /api/billing/dynamic-upi/order` immediately fails with HTTP `503` (`GATEWAY_NOT_CONFIGURED`) because `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are absent from `apps/api/.env`.

4. **Automated Outbound Emails & Meta WhatsApp Cloud API Messaging**
   - `EMAIL_PROVIDER_KEY` is unset and all 6 WhatsApp credentials (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_TEMPLATE_NAME`) are empty strings (`""`) in `apps/api/.env`. Automated reminder delivery remains stuck in `CONFIGURATION_PENDING`.

5. **Targeted Sidebar Tool / Quick-Action Deep Links**
   - Clicking 21 specific sidebar sub-tools or dashboard quick actions (e.g., `Adjust Stock`, `Transfer Stock`, `Sales History & Returns`, `Create Purchase`) navigates to the parent page but drops the user on the default view instead of focusing/opening the intended tab or modal.

---

## 6. Missing Features

- **Real Image OCR Engine**: No Tesseract (`pytesseract`), PaddleOCR, or Vision LLM integration exists in `apps/ai-service/main.py` for photographed paper invoices/receipts.
- **Background Job Queue & Scheduler**: No Redis/BullMQ queue or cron scheduler exists in `apps/api/src` for recurring scheduled WhatsApp payment reminders, daily digest generation, or retry queues.
- **Live LLM Narrative Synthesis**: `AI_API_KEY` is absent; `AiService` and `apps/ai-service` do not currently invoke an active LLM API.
- **Configured Email Delivery (SMTP / Resend / SendGrid)**: No outbound email provider credentials exist.
- **Live Ad Platform OAuth Publishing**: Meta Marketing API and Google Ads API OAuth publishing flows remain stubs/integration-ready placeholders (`PENDING_API_APPROVAL`).
- **Root / Web Env Separation**: Root `.env` and `apps/web/.env*` files are absent; `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_DEMO_MODE` currently reside only inside `apps/api/.env`.
- **Full DB-Layer RLS Session Binding**: `PrismaService.withTenantContext()` is defined in `apps/api/src/prisma/prisma.service.ts` but unused everywhere except `BusinessesService.listBusinesses()`.

---

## 7. Errors and Bugs Observed

1. **Security Risk — Unauthenticated Password Reset Token Exposure (`apps/api/src/auth/auth.service.ts:486-489` & `apps/web/src/app/forgot-password/page.tsx:60-64`)**
   - Whenever `process.env.EMAIL_PROVIDER_KEY` is unset, `POST /api/auth/forgot-password` returns `resetToken: rawToken` directly in the HTTP response body (without restricting to `NODE_ENV !== 'production'`), allowing any unauthenticated caller who knows an account email to complete `/auth/reset-password` and take over the account. Similarly, `register()` exposes `verificationToken` in the API response when email is unconfigured.

2. **Database RLS Bypass Fallback (`apps/api/prisma/rls.sql:47` + unused `withTenantContext`)**
   - While RLS is enabled on 31 tables in PostgreSQL, the policy condition includes `OR coalesce(current_setting('app.org_id', true), '') = ''`. Because 14 of 15 modules call `this.prisma.*` directly without `withTenantContext()`, `app.org_id` defaults to `''` and PostgreSQL lets queries pass unconditionally—meaning tenant isolation currently depends solely on application-level Prisma `where` clauses.

3. **AI Service Startup & Fallback Desync (`scripts/run-all.mjs`, `apps/api/.env`)**
   - `npm run dev` boots only `apps/api` and `apps/web`, leaving `AI_SERVICE_URL="http://localhost:8000"` pointing to a dead port on every AI/OCR request (note: `apps/ai-service/.venv` has all `requirements.txt` packages installed and working, it simply isn't started).

4. **Env Location & Empty Integration Vars (`apps/api/.env`, missing `apps/web/.env*`)**
   - Next.js frontend env vars (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_DEMO_MODE`) are placed in `apps/api/.env` rather than root `.env` or `apps/web/.env.local`. Next.js falls back to defaults in code rather than reading `apps/api/.env`.
   - `WHATSAPP_*` variables are blank `""` quotes, and `RAZORPAY_*`, `AI_API_KEY`, `EMAIL_PROVIDER_KEY` are missing.

5. **Silent Early Return on Stores Page (`apps/web/src/app/dashboard/stores/page.tsx:20-21`)**
   - `if (!selectedBusinessId) return;` exits without clearing/displaying guidance if an organization has no business selected or zero businesses.

6. **Invalid Dynamic Workspace Route Returns HTTP `200` (`apps/web/src/app/dashboard/workspace/[module]/page.tsx`)**
   - Requesting `/dashboard/workspace/invalid` serves HTTP `200` with a client-side `"Workspace module not found."` card instead of triggering Next.js `notFound()` (`404`).

---

## 8. Next Recommended Tasks (Prioritized)

### P0 — Critical Blockers & Security
1. **Lock down `resetToken` / `verificationToken` API exposure**: Remove `resetToken` and `verificationToken` from HTTP JSON responses when `NODE_ENV === 'production'` (or always on `/forgot-password`), and configure a real transactional email provider (`EMAIL_PROVIDER_KEY` / SMTP).
2. **Enforce `withTenantContext()` across tenant-scoped Prisma services & remove empty-`org_id` RLS bypass** (test carefully with Founder/non-org queries using explicit `isFounder=true` or non-RLS auth tables).

### P1 — Restore Advertised Core Features
3. **Wire `apps/ai-service` into `scripts/run-all.mjs`** (or document/add an optional `dev:ai` runner) so `:8000` runs alongside `:3000` and `:4000`, and configure `AI_API_KEY` if live LLM explanations are desired.
4. **Add real OCR support for image invoices** (e.g., `pytesseract` / `paddleocr` or multimodal Vision LLM call inside `apps/ai-service/main.py` for `.png`/`.jpg`/`.webp` uploads) instead of Latin-1 byte regex scanning.
5. **Handle query/hash deep links in dashboard pages** (`inventory`, `purchases`, `products`, `sales`, `suppliers`, `expenses`, `payment-recovery`, `customers`) so all 21 links in `navigation.ts` work as labeled.

### P2 — Production Readiness & Integrations
6. **Configure `apps/web/.env.local` and sandbox/production secrets**: Add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and Meta `WHATSAPP_*` credentials in `apps/api/.env` to enable live ₹299 Dynamic UPI QR billing and WhatsApp template delivery.
7. **Add background job scheduling (BullMQ + Redis)** if automated scheduled overdue invoice reminders and webhook retry workers are required in production.
8. **Return proper `notFound()` for unknown `/dashboard/workspace/[module]` slugs** and handle empty business states cleanly on `/dashboard/stores`.
