# ShopGen AI — Complete Final Project Audit (`FINAL_PROJECT_AUDIT.md`)

**Audit Date:** 2026-12-09 (IST)  
**Workspace:** `/Users/sagarkumargupta/Downloads/practice/website/my app/shopgen-ai`  
**Audit Mode:** Strictly read-only inspection of source code, database state, environment key presence (no secrets exposed), test evidence, and prior project reports (`PROJECT_STATUS.md`, `BUG_REPORT.md`, `TEST_REPORT.md`, `LIVE_AUDIT_REPORT.md`, `SECURITY_FIX_REPORT.md`, `DB_RUNTIME_SECURITY_REPORT.md`, `AI_OCR_SETUP_REPORT.md`, `REDIS_BULLMQ_REPORT.md`, `REAL_AI_ADVISOR_REPORT.md`, `SECURITY_AUDIT.md`, `DEPLOYMENT.md`). No source files, UI components, or database records were modified during this audit.

---

## Executive Summary & Verdict

ShopGen AI is **architecturally complete and locally verified** across its core SaaS operating system (multi-tenant backend, database-enforced PostgreSQL Row-Level Security, least-privilege runtime DB role, inventory/POS/profit accounting, offline RapidOCR invoice extraction, Redis + BullMQ automated recovery queues, multi-provider AI Business Advisor with deterministic fallback, Founder Control Plane, and responsive Next.js dashboard).

However, **it is NOT ready for live public production traffic yet** due to one major business-logic pricing discrepancy, unconfigured external SaaS integrations, and a few unresolved UX/ops gaps:

1. **Critical Pricing Mismatch (`₹299` in code vs `₹600` in blueprint/reports)**: Live backend billing (`SUBSCRIPTION_AMOUNT_PAISE = 29900`) and frontend UI (`₹299/month`) diverge from the `₹600/month` specification in the blueprint, `.env.example`, `PROJECT_STATUS.md`, `TEST_REPORT.md`, and `SECURITY_AUDIT.md`.
2. **External SaaS APIs Unconfigured Locally**: Razorpay (`RAZORPAY_*`), Meta WhatsApp Cloud API (`WHATSAPP_*`), Transactional Email (`EMAIL_PROVIDER_KEY` / `EMAIL_FROM`), External LLM (`AI_API_KEY`), and S3 Object Storage (`STORAGE_*` / `@aws-sdk/client-s3`) remain unconfigured or local-fallback only.
3. **Frontend & Ops Polishing Gaps**: 21 sidebar/quick-action deep links (`?action=`, `?tab=`, `?focus=`) are still unhandled by target dashboard pages, invalid workspace slugs return HTTP `200`, `apps/web` lacks a standalone `.eslintrc*`, and only manual backup scripts (not scheduled off-host backups) exist locally.

---

## Evidence Classification Legend

- **[Code Inspection]**: Directly observed in source files, schema, migrations, SQL scripts, and `.env` key names during this audit.
- **[Local Testing]**: Observed from automated Jest unit tests, Python pytest, NestJS E2E suite, TypeScript checks, Next.js production build, and live local PostgreSQL / Redis / Python AI probes executed against the current codebase.
- **[Live External API]**: Executed against real third-party SaaS servers (Razorpay, Meta Graph API, OpenAI/Gemini/Anthropic, Resend/SMTP, S3, Meta/Google Ads).

---

## Baseline Automated Test & Runtime Evidence (Observed on Current Codebase)

| Verification Layer | Command / Source | Result | Scope & Conditions |
|---|---|---|---|
| **API & Web TypeScript** | `npx --workspace=apps/api tsc --noEmit` & `npx --workspace=apps/web tsc --noEmit` | **Passed (0 errors)** | Local type checking |
| **Next.js Production Build** | `npm --workspace=apps/web run build` | **Passed (42/42 routes)** | Compiled, linted (`next build`), static-generated 40 app pages |
| **NestJS Unit Suite** | `npm --workspace=apps/api test` | **Passed (11 suites, 51 tests)** | Includes auth token non-exposure, money/WAC math, security utils, Prisma filter, WhatsApp webhooks/HMAC, Integration diagnostics, Invoice OCR bridge, QueueService, PaymentRecoveryQueueService, AiService RBAC/LLM bridge (mocked external providers) |
| **Python AI Pytest** | `npm run test:ai` (`pytest apps/ai-service/tests -v`) | **Passed (11 / 11 tests)** | Real offline RapidOCR/pypdfium2 PNG & PDF OCR + Advisor LLM mocked OpenAI/Gemini/timeout/no-key tests |
| **NestJS E2E Suite** | `npm --workspace=apps/api run test:e2e` | **Passed (27 / 27 scenarios)** | Real local PostgreSQL (`shopgen_app` RLS role) + Real local Redis (`:6379`) + Real Python AI (`:8000`) + Mocked external gateways (Razorpay, Meta WhatsApp, local mock LLM server) |
| **PostgreSQL Schema & RLS** | `prisma:status` & live `psql` queries | **Verified** | `3` migrations up to date; `47` public tables; `31` RLS-enabled & `31` RLS-forced tables; `shopgen_app` role (`usesuper=f, usebypassrls=f`); seeded/persisted rows (`17` users, `5` active Founders, `11` orgs, `12` businesses, `14` stores, `37` products, `15` sales, `1` invoice, `4,390` audit logs) |
| **Runtime Daemons (at audit time)** | `lsof` listening ports | **Partial** | PostgreSQL (`5432`), Redis (`6379`), and Python AI (`8000`) active; NestJS (`4000`) & Next.js (`3000`) stopped after server restart (`npm run dev` not currently started) |
| **Live Browser E2E (Historical)** | `TEST_REPORT.md` (2026-12-05 prior to latest Queue/AI Advisor additions) | **288/288 checks passed previously** | Headless Chrome audit ran before recent P0 RLS/OCR/BullMQ/AI Advisor additions; UI interactions for newer BullMQ & AI Advisor cards have compile + backend E2E verification, awaiting fresh browser click-through |

---

## Audit Across the 12 Required Areas

### 1. Fully Implemented and Tested Features `[Code Inspection + Local Testing]`
- **Authentication, Session Security & DPDP Privacy (`apps/api/src/auth/`)**: Registration, Argon2id hashing, email verification tokens (`sha256` hashed in DB; zero raw token leaks in HTTP responses after P0 security fix), password recovery (`forgotPassword` returns indistinguishable response; single-use `resetPassword` revokes prior refresh tokens), JWT + HTTP-only refresh rotation, optional TOTP 2FA (`otplib` + AES-256-GCM secret encryption), CSRF Origin guard (`createCsrfOriginMiddleware`), Helmet security headers, `@Throttle` auth limits, and DPDP data export / deletion requests.
- **Multi-Tenant Organization, Business, Store & Team RBAC (`apps/api/src/businesses/`)**: Organizations → Businesses → Stores hierarchy, store archiving (`DELETE /api/stores/:id`), `compareStores`, transactional team provisioning (`$transaction`), `BUSINESS_ADMIN` escalation blocking (`403`), store-to-business mismatch rejection (`400`), and branch isolation across all services (`tenant-scope.util.ts`).
- **Catalog, Barcode System & Inventory (`apps/api/src/products/`, `apps/api/src/inventory/`)**: Product CRUD with `409 Conflict` duplicate-SKU handling, leading-zero barcode preservation/lookup + camera/file scanner (`BarcodeScannerModal.tsx` with `zxing-wasm`/`@zxing/library`) + Open Food/Beauty enrichment, CSV import/export (formula-injection escaped via `escapeCsvCell`), Weighted Average Cost (`WAC`) purchase batches, atomic conditional stock adjustments, inter-store transfers, expiry/dead-stock/low-stock intelligence.
- **POS Sales, Returns & Profit Tracker (`apps/api/src/sales/`, `apps/api/src/reports/`)**: Multi-item POS billing, `x-idempotency-key` deduplication with `P2002` race recovery, `STAFF` catalog-price enforcement, generated PDF receipts (`pdfkit`), `wa.me` direct bill-share links, order-discount-prorated partial returns with batch/store restocking, expenses, integer-paise (`toPaise`/`fromPaise`) `DailySummary` calculations, daily/monthly P&L reports, top/loss product profitability, and sanitized CSV export.
- **Offline Invoice OCR Microservice Pipeline (`apps/ai-service/`, `apps/api/src/invoices/`)**: `RapidOCR` + `pypdf` + `pypdfium2` image & scanned-PDF extraction (`<= 5` pages), line-item/subtotal/tax cross-validation without fabricating missing values, `10MB` + MIME/extension upload limits, `UploadedFile` tenant isolation (`403` across orgs), and safe fallback when Python AI is offline or times out.
- **Redis + BullMQ Background Jobs (`apps/api/src/queue/`, `apps/api/src/invoices/payment-recovery-queue.service.ts`)**: Global `QueueService`, exponential backoff retries (`4` attempts, `2s` base), idempotency-key deduplication, structured JSON logging, graceful shutdown (`OnModuleDestroy`), tenant-filtered queue snapshots, automatic immediate `PAID_CANCELLED` / `OPTED_OUT` / `PAUSED_CANCELLED` cancellation, and Payment Recovery dashboard controls.
- **AI Business Advisor (`apps/api/src/ai/`, `apps/ai-service/main.py`, `apps/web/src/app/dashboard/advisor/page.tsx`)**: Read-only verified BI analytics across 9 domains (sales/revenue, gross/net profit, top & slow-moving products, low stock, pending receivables, payment recovery metrics, store comparison, purchase/expense trends, ad campaigns), prompt-injection filtering, strict RBAC (`STAFF` `403`, `STORE_MANAGER` store-locked, `MARKETING_MANAGER`/`AGENCY_MANAGER` profit/cost-redacted), multi-provider LLM client (OpenAI, Gemini, Anthropic, OpenAI-compatible) + deterministic fallback, date ranges, freshness timestamps, and clickable follow-ups.
- **Centralized Founder Control Plane (`apps/api/src/founder/`, `apps/web/src/app/founder/*`)**: Founder Super Admin dashboard, user/business inspector, manual subscription overrides, refund cancellation sync, AI Super Manager diagnostics/actions, Automation Center + Global Kill Switch, Approval Center, platform health/notifications, integration readiness checks, and append-only immutable `audit_logs`.
- **Database Backup & Disposable Restore Tooling (`scripts/db-backup.sh`, `scripts/db-restore-verify.sh`)**: Compressed custom-format `pg_dump` backups with SHA-256 checksums + isolated restore & RLS/row-count parity verification.

---

### 2. Partially Implemented Features `[Code Inspection + Local Testing]`
1. **Frontend Deep-Link Navigation & Workspace Routing**:
   - **Code Evidence**: `apps/web/src/lib/navigation.ts` defines 21 query/hash deep links (e.g., `/dashboard/inventory?tab=adjust|transfer|alerts`, `/dashboard/purchases?action=new`, `/dashboard/sales?tab=pos|history#returns`), yet `grep` across `apps/web/src/app/dashboard` confirms **zero `useSearchParams` hooks**. Users land on the default page state instead of the targeted tab/modal.
   - `/dashboard/workspace/[module]/page.tsx` (`ModuleWorkspaceHub.tsx:145-151`) returns HTTP `200` with an inline message on unknown slugs rather than calling Next.js `notFound()`.
   - `/dashboard/stores/page.tsx:21` performs `if (!selectedBusinessId) return;` without rendering empty-state guidance if an organization has zero businesses.
2. **Subscription Billing (`₹299` vs `₹600`) & Live Gateway Activation**:
   - Signature verification, Dynamic UPI QR lifecycle, webhook idempotency, and concurrent activation locks are **fully tested locally with mocks**, **but** live checkout returns `503 GATEWAY_NOT_CONFIGURED` locally (missing `RAZORPAY_*` env keys) and pricing diverges from the ₹600 blueprint (see Item 10).
3. **Automated Payment Recovery & Meta WhatsApp Cloud API**:
   - BullMQ scheduling, opt-in checks, owner approval, and Safe Simulation Mode (`SIMULATED`) work locally, **but** real template sends remain untested in `configuration-pending` mode (all 6 `WHATSAPP_*` credentials are empty).
4. **Transactional Email Delivery**:
   - Only Resend (`EMAIL_PROVIDER_KEY` starting with `re_`) is coded in `integrations.service.ts:722`. Generic SMTP (`nodemailer`) is not implemented, and `EMAIL_PROVIDER_KEY` / `EMAIL_FROM` are absent from `apps/api/.env`.
5. **AI Advertising Manager (`apps/api/src/ads/ads.service.ts`)**:
   - Internal bilingual creative generation, budget persistence, and owner approval work cleanly locally; external OAuth connection tokens (`AdAccount`) are saved as `PENDING_API_APPROVAL`, while Meta Ads / Google Ads live publishing and telemetry sync remain disabled stubs (`publishingEnabled: false`).
6. **File Storage (`apps/api/src/storage/storage.module.ts`)**:
   - Enforces org-level file ACLs, `10MB` limit, extension allowlist, and DB tracking (`UploadedFile`), **but** only writes to local disk (`apps/api/uploads`); S3 client SDK upload/download (`@aws-sdk/client-s3`) is not yet wired when `STORAGE_*` vars are present.
7. **Live LLM Mode vs Deterministic Fallback**:
   - Multi-provider OpenAI / Gemini / Anthropic / OpenAI-compatible routing is implemented and verified with mocked HTTP tests (`test_advisor_llm.py`, E2E Test 27), **but** `AI_API_KEY` is currently unset locally so runtime `/health` operates in `deterministic-fallback`.

---

### 3. Missing Features `[Code Inspection]`
- **Actual `@aws-sdk/client-s3` Transport**: `StorageService` checks `isS3Configured()`, yet has no S3 upload/get/delete SDK integration (`apps/api/uploads` only — blocks horizontal multi-instance API scaling without shared NFS/volume).
- **Live Meta Ads & Google Ads OAuth Publishing / ROAS Sync**: No live ad-platform API dispatcher or campaign metrics pull job exists (`AdMetrics` / `AdAccount` stay at approval-pending/manual).
- **Generic SMTP Email Transport**: Missing fallback for non-Resend SMTP servers.
- **21 Frontend Query/Hash Deep-Link Handlers + `notFound()` (`404`) Workspace Handling**.
- **Standalone ESLint Config in `apps/web`**: Missing `.eslintrc*` so `npm --workspace=apps/web run lint` prompts interactively in clean CI (though `next build` runs Next's internal lint pass cleanly).
- **Automated Off-Host Backup Cron / WAL Archiving & Production App Containerfiles / CI Workflows**: `docker-compose.yml` covers `postgres`, `redis`, `minio`, and `ai-service`, while production `Dockerfile`s for `apps/api` / `apps/web` and automated GitHub Actions / cron backup scripts are absent.

---

### 4. Mock APIs and Dummy Data `[Code Inspection + Local Testing]`
- **Production UI / API Paths**: Verified **zero hardcoded fake sales, fake profit dashboards, or silent dummy success data** across `apps/web/src` and `apps/api/src`. All fallback paths are explicit and honest:
  - Missing `RAZORPAY_*` -> HTTP `503 GATEWAY_NOT_CONFIGURED` (`BillingService`).
  - Missing `WHATSAPP_*` -> `CONFIGURATION_PENDING` on synchronous send / explicit `SIMULATED` (`sim_wa_*`) on BullMQ automated recovery (`WhatsappService`, `PaymentRecoveryQueueService`).
  - Missing `AI_API_KEY` -> explicit `deterministic-fallback` (`AiService`, `apps/ai-service/main.py`).
  - Missing `EMAIL_PROVIDER_KEY` -> `{ sent: false, provider: 'preview-fallback' }` (`IntegrationDiagnosticsService`), with **zero** raw token leakage in HTTP responses.
- **Automated Test Mocks**: External HTTP calls to Razorpay, Meta Graph API, and OpenAI/Gemini are intentionally mocked inside `*.spec.ts`, `test_advisor_llm.py`, and E2E tests `7`, `8`, `9`, `13`, `27`.

---

### 5. External APIs Requiring Configuration `[Code Inspection]`
Observed in `apps/api/.env` (key presence only; values never read/printed) and `apps/api/src/integrations/integrations.service.ts`:

| Integration | Status in `apps/api/.env` | Required Variable Names |
|---|---|---|
| **Razorpay Gateway & Webhooks** | **Not Configured** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `NEXT_PUBLIC_RAZORPAY_KEY_ID` |
| **Meta WhatsApp Cloud API** | **Empty Strings** (except lang) | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG` |
| **LLM AI API (OpenAI / Gemini / Anthropic)** | **Not Set** | `AI_API_KEY`, `AI_MODEL`, optional `AI_PROVIDER`, `AI_API_BASE_URL` |
| **Transactional Email (Resend)** | **Not Set** | `EMAIL_PROVIDER_KEY` (`re_*`), `EMAIL_FROM` |
| **S3-Compatible Object Storage** | **Not Set** (+ SDK pending) | `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` |
| **Meta / Google Ads APIs** | **Unimplemented** | Platform OAuth app client ID/secret + publishing SDK |

---

### 6. Frontend and Backend Connectivity `[Code Inspection + Local Testing]`
- **API Proxy & Auth Client**: `apps/web/next.config.ts` rewrites `/api/:path*` to `${BACKEND_INTERNAL_URL || 'http://127.0.0.1:4000'}/api/:path*`. `apps/web/src/lib/api.ts` forwards Bearer tokens, `x-organization-id`, cookies (`credentials: 'include'`), and automatically retries once on `401` via `POST /api/auth/refresh`, with `downloadAuthenticatedFile` supporting JWT-authenticated PDF/CSV exports.
- **Env Placement Note**: `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_DEMO_MODE` are stored in `apps/api/.env` while no root `.env` or `apps/web/.env*` exists. Frontend code uses relative `/api` rewrites cleanly, so Next.js does not fail locally, though explicit web build-time envs (`NEXT_PUBLIC_RAZORPAY_KEY_ID`, `BACKEND_INTERNAL_URL`) must be provided on the Next.js host in production.
- **Live Server State**: `apps/web` built cleanly (`42/42` routes). At the moment of this audit, ports `3000` (Next.js) and `4000` (NestJS) were down following the prior server restart; running `npm run dev` (`scripts/run-all.mjs`) starts Python (`:8000`), NestJS (`:4000`), and Next.js (`:3000`) together (provided `:8000` is stopped first or allowed cleanly).

---

### 7. Database Persistence and Security `[Code Inspection + Local Testing]`
- **Persistence & Concurrency**: `PostgreSQL` (`shopgen_ai`) is healthy with `3` applied Prisma migrations (`20261204000000_init`, `20261204130000_founder_command_center`, plus the third applied migration in `prisma/migrations`), `Decimal(14,2)` financial precision + integer-paise arithmetic, `SELECT ... FOR UPDATE` row locks on invoice payment & sale return paths, atomic conditional stock decrements, and `PrismaExceptionFilter` mapping connection/pool failures cleanly to `503`.
- **Least-Privilege Runtime Role**: API runtime `DATABASE_URL` connects as `shopgen_app` (`NOSUPERUSER`, `NOBYPASSRLS`, `USAGE` only on `public`, DML only on operational tables, append-only `audit_logs`, `_prisma_migrations` revoked). Schema migrations use separated credentials (`apps/api/.env.migrate.local`).
- **Tenant Isolation & RLS**: `apps/api/prisma/rls.sql` is applied across **`31 / 31`** tenant tables with `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`, with no empty-`app.org_id` bypass. `TenantContextInterceptor` (`APP_INTERCEPTOR`) + `PrismaService` bind `app.org_id` / `app.is_founder` transaction-locally per request and worker job. Zero `$queryRawUnsafe` / `$executeRawUnsafe` calls exist.
- **Backups**: 4 verified custom-format backups (`~300K–587K`) with SHA-256 checksums exist in `.backups/postgres/`. Automated scheduled/off-host backups are not active locally.

---

### 8. WhatsApp Cloud API Integration `[Code Inspection + Local Testing]`
- **Implemented (`WhatsappService`, `WhatsappWebhookController`, `PaymentRecoveryQueueService`)**:
  - Live `v21.0` Meta Graph API client (`https://graph.facebook.com/v21.0/{phoneNumberId}/messages` template send & `/media` PDF invoice upload in `whatsapp.service.ts`), E.164 `+91` phone normalization, customer `whatsappOptIn` enforcement, explicit owner approval (`BUSINESS_OWNER`/`BUSINESS_ADMIN`/`FOUNDER_SUPER_ADMIN`), `GET /api/webhooks/whatsapp` challenge verification, `POST` raw-body `X-Hub-Signature-256` HMAC validation, `WhatsappWebhookEvent` `wamid` deduplication, 5-class reply classification, and automatic `DISPUTE` pause + `CLAIMS_PAID` safe handling (never marks invoice `PAID` from unverified customer claim).
- **Verified**: Unit & E2E tests (`9` & `26`) validate webhook HMACs, deduplication, opt-out rejection, owner approval gate, paid cancellation, and `SIMULATED` BullMQ execution.
- **Untested Externally**: Zero live Meta Cloud API messages sent because all 6 `WHATSAPP_*` keys are empty in `apps/api/.env`.

---

### 9. Razorpay Payment Integration `[Code Inspection + Local Testing]`
- **Implemented (`BillingService`, `BillingController`)**:
  - Dynamic UPI QR creation (`razorpay.orders.create` + single-use 15-minute `razorpay.qrCode.create`), superseding prior pending QR orders, explicit consent enforcement, `verifyRazorpayPayment` (HMAC signature + gateway payment verification), `checkDynamicUpiOrderStatus`, `POST /api/webhooks/razorpay` (HMAC `X-Razorpay-Signature`, customer-identity validation against `payment.notes.organizationId`, `BillingWebhookEvent` `x-razorpay-event-id` idempotency), atomic conditional `updateMany` subscription activation, ₹1 underpayment rejection, duplicate `providerPaymentId` blocking, and Founder refund sync.
- **Verified**: E2E Tests `7`, `8` & `13` validate checkout, underpayments, expiry, webhooks, and missing-key `503` behavior.
- **Untested Externally**: Zero live Razorpay sandbox or production API transactions executed (`RAZORPAY_*` keys are unset).

---

### 10. ₹600 Monthly Subscription and 10-Day Free Trial `[Code Inspection + Local Testing — CRITICAL DISCREPANCY]`
- **10-Day Free Trial — Working**: `AuthService.verifyEmail` provisions a `10`-day `TRIAL_ACTIVE` period and prevents repeat free trials (`trialUsed`). `SubscriptionGuard` blocks expired workspaces with `402 Payment Required` while preserving access to `/auth/*`, `/billing/*`, and `/businesses*`.
- **Subscription Price — CRITICAL MISMATCH (`₹299` vs `₹600`)**:
  - While the user blueprint, `.env.example` comment, `PROJECT_STATUS.md`, `TEST_REPORT.md`, and `SECURITY_AUDIT.md` cite **₹600/month**, **actual runtime code and UI hardcode ₹299/month (`29900` paise)**:
    - `apps/api/src/billing/billing.service.ts` (`Line 19`: `SUBSCRIPTION_AMOUNT_PAISE = 29900`, `priceInr: 299.0`, upsert overwriting existing `ALL_ACCESS` plan to `299.0`)
    - `apps/api/src/auth/auth.service.ts` (`Lines 41, 46`: `priceInr: 299.0`)
    - `apps/api/src/auth/guards.ts` (`Lines 122, 247`: `₹299/month`)
    - `apps/api/src/founder/founder.service.ts` (`Line 153`: `toPaise(299)`) & `founder-super-manager.service.ts` (`₹299` MRR/alerts)
    - `apps/api/src/scripts/bootstrap-founder.ts` & `apps/api/src/integrations/integrations.service.ts`
    - `apps/web/src/app/pricing/page.tsx` (`Line 68`: `₹299`), `apps/web/src/app/dashboard/subscription/page.tsx`, `navigation.ts`, and `i18n.tsx`.
  - **Impact**: Customers verifying checkout or reading public `/pricing` would currently be billed **₹299** instead of **₹600** (and prior reports claiming `SUBSCRIPTION_AMOUNT_PAISE = 60000` are inaccurate against the current codebase).

---

### 11. Founder Super Admin Authentication `[Code Inspection + Local Testing]`
- **Implemented & Verified**: Dedicated `/founder/login` + `POST /api/auth/founder/login`, blocked from standard `/auth/login` (`403`), customer accounts blocked from `/api/founder/*` via `FounderGuard` (`403`), zero public Founder registration, explicit CLI bootstrap (`npm run bootstrap:founder` requiring `FOUNDER_EMAIL` & `FOUNDER_PASSWORD`), Argon2id hashing + optional TOTP 2FA, permanent exemption from trials/billing, security alert + audit logging on failed founder login attempts.
- **DB Hygiene Observation**: Live `shopgen_ai` database currently contains **5** active (`deletedAt IS NULL`) `FOUNDER_SUPER_ADMIN` user accounts; verify and deactivate any residual test/temporary Founder accounts before production launch.

---

### 12. Production Deployment Readiness `[Code Inspection + Local Testing]`
- **Strong Readiness**: Security hardening (`shopgen_app` non-superuser RLS role, `FORCE ROW LEVEL SECURITY` on 31 tables, no token leaks, hashed tokens, CSRF Origin middleware, `TOKEN_ENCRYPTION_KEY` enforcement in `NODE_ENV=production`, CSV/SQLi/prompt-injection guards, `FOR UPDATE` locks, BullMQ retries, offline OCR).
- **Not Yet Ready For Live Cutover Until**:
  - `₹299` vs `₹600` pricing mismatch is resolved cleanly.
  - Real `RAZORPAY_*`, `WHATSAPP_*`, `EMAIL_PROVIDER_KEY`/`EMAIL_FROM`, `AI_API_KEY`, strong production `JWT_SECRET`/`JWT_REFRESH_SECRET`/`TOKEN_ENCRYPTION_KEY`, `COOKIE_SECURE="true"`, and production `CORS_ORIGIN` are configured.
  - Shared/cloud S3 file storage (`@aws-sdk/client-s3`) is wired if scaling horizontally.
  - Automated scheduled off-host DB + `uploads/` backups are configured.

---

## Consolidated Open Bugs & Discrepancies Log

| Priority | ID | Issue | Location |
|---|---|---|---|
| **P0** | **AUD-01** | Subscription price in code/UI is hardcoded to **₹299 (`29900` paise)** rather than **₹600 (`60000` paise)** stated in blueprint & prior reports | `billing.service.ts:19`, `auth.service.ts:41`, `guards.ts:122`, `founder.service.ts:153`, `pricing/page.tsx:68`, `i18n.tsx`, `navigation.ts` |
| **P0** | **AUD-02** | External SaaS credentials unset/empty (`RAZORPAY_*`, `WHATSAPP_*`, `EMAIL_PROVIDER_KEY`, `AI_API_KEY`, `STORAGE_*`), leaving live checkout (`503`), live email, live WhatsApp, and live LLM inactive | `apps/api/.env` |
| **P0** | **AUD-03** | `5` active `FOUNDER_SUPER_ADMIN` users present in local `shopgen_ai` DB (audit & prune non-production accounts before launch) | PostgreSQL `users` table |
| **P1** | **AUD-04** | `21` deep-link query/hash URLs (`?tab=`, `?action=`, `?focus=`) in `navigation.ts` are ignored by target dashboard pages (`0` `useSearchParams` usages in `apps/web/src/app/dashboard`) | `apps/web/src/lib/navigation.ts` vs `apps/web/src/app/dashboard/*` |
| **P1** | **AUD-05** | `StorageService` only persists to local filesystem (`apps/api/uploads`); `@aws-sdk/client-s3` transport not implemented even when `STORAGE_*` vars are set | `apps/api/src/storage/storage.module.ts` |
| **P1** | **AUD-06** | Transactional email transport supports only Resend (`re_*`), lacking generic SMTP/Nodemailer support | `apps/api/src/integrations/integrations.service.ts:722` |
| **P2** | **AUD-07** | Unknown `/dashboard/workspace/[module]` slugs serve HTTP `200` instead of `notFound()` (`404`); `/dashboard/stores` returns early without empty-business guidance | `ModuleWorkspaceHub.tsx:145`, `stores/page.tsx:21` |
| **P2** | **AUD-08** | Missing standalone `apps/web/.eslintrc*` for non-interactive `npm --workspace=apps/web run lint` | `apps/web/` |
| **P2** | **AUD-09** | E2E Test 26 runs with live Redis and logs a Jest open-handle notice during `app.close()` teardown despite exiting `0` (`--detectOpenHandles` check optional); API (`:4000`) & Web (`:3000`) daemons require startup after restart | `apps/api/test/shopgen.e2e-spec.ts` |

---

## Priority-Wise Development Roadmap

### Phase P0 — Pre-Launch Blockers (Must Fix Before Production)
1. **Align Subscription Pricing (`₹600` vs `₹299`)**: Confirm target launch price; if ₹600/month per blueprint, update `SUBSCRIPTION_AMOUNT_PAISE = 60000`, `priceInr: 600.0`, `FounderService`, `FounderSuperManagerService`, `Guards`, `bootstrap-founder.ts`, Web `pricing`/`subscription`/`i18n`/`navigation`, plus unit & E2E tests.
2. **Configure Production Secrets & Verify Live Sandbox/Prod Calls**: Set `RAZORPAY_*`, `WHATSAPP_*`, `EMAIL_PROVIDER_KEY` (`re_*`) + `EMAIL_FROM`, `AI_API_KEY`, unique 64-char `JWT_*`/`TOKEN_ENCRYPTION_KEY`, `COOKIE_SECURE="true"`, and `CORS_ORIGIN`; verify 1 live test email, 1 test Razorpay UPI order + webhook, 1 test Meta WhatsApp template message + webhook, and 1 live LLM Advisor call.
3. **Prune Test/Duplicate Founder Records & Start Services Cleanly**: Verify Founder accounts in DB and add dedicated production environment files cleanly per deployment host.

### Phase P1 — Functional Completeness & Scalability
4. **Wire S3 Object Storage SDK (`@aws-sdk/client-s3`)**: Add real S3/R2/MinIO `PutObject`, `GetObject`, `DeleteObject` support inside `StorageService` when `isS3Configured()` is true, keeping local fallback cleanly for dev.
5. **Implement Deep-Link Query/Hash Handling (`useSearchParams`)**: Read `?tab=`, `?action=`, `?focus=`, `#returns` inside `/dashboard/inventory`, `purchases`, `products`, `sales`, `suppliers`, `expenses`, `payment-recovery`, and `customers`.
6. **Optional Generic SMTP Fallback**: Support standard SMTP credentials (`nodemailer`) alongside Resend HTTP API in `IntegrationDiagnosticsService.sendTransactionalEmailIfReady`.

### Phase P2 — Operational & UX Polish
7. **Fix Route/Empty-State Polish & ESLint Config**: Call `notFound()` for unknown `/dashboard/workspace/[module]` slugs, show helpful business-creation CTA when `selectedBusinessId` is empty on `/dashboard/stores`, and add non-interactive `.eslintrc*` in `apps/web`.
8. **Automated Off-Host Backups & CI/CD**: Add production Dockerfiles (`apps/api`, `apps/web`), CI pipeline running `tsc --noEmit` + `test:ai` + `test:api` + `test:e2e` + `build:web`, scheduled daily encrypted `pg_dump` + S3 upload, and fresh headless Chrome UI tests covering the new Payment Recovery Queue & AI Advisor controls.

---

*End of Read-Only Audit. No files were altered outside creating `FINAL_PROJECT_AUDIT.md`. Awaiting user approval before implementing any fixes.*
