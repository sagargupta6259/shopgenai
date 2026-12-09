# ShopGen AI — Test Report

**Audit Date:** 2026-12-05 (Database Reliability, Backup & Recovery Audit)
**Scope:** Strictly local execution against PostgreSQL (`shopgen_ai`), NestJS API (`127.0.0.1:4000`), Python AI Service (`127.0.0.1:8000`), and Next.js Web (`127.0.0.1:3000`). External third-party APIs (Razorpay, Meta WhatsApp, LLM provider, Email SMTP/API, S3) were mocked in automated tests or operated in unconfigured fallback mode without live credentials.

## 1. Type Checking & Production Builds (Automated)
- `npx --workspace=apps/api tsc --noEmit` → **PASSED** (`0` errors)
- `npx --workspace=apps/web tsc --noEmit` → **PASSED** (`0` errors)
- `npm run build:api` (`nest build`) → **PASSED** (`0` errors)
- `npm run build:web` (`next build` after `rm -rf apps/web/.next`) → **PASSED** (`41/41` App Router pages compiled and type-checked with `0` errors)
- `npx --workspace=apps/api prisma migrate status` → **PASSED** (`2 migrations found in prisma/migrations`, database schema up to date)
- `npm --workspace=apps/web run lint` (`next lint`) → **NOT CONFIGURED** (no standalone `.eslintrc*` file configured for non-interactive CI execution)

## 2. Backend Unit Tests (`npm --workspace=apps/api run test`) — Automated / Deterministic
- **Result:** **5 suites passed, 15/15 tests passed** (`0` failed, `0` skipped)
  - `src/common/prisma-exception.filter.spec.ts`: `PrismaClientInitializationError` & `P2024` connectivity/pool timeout handling (`503` with secret-free JSON), `P2002` (`409`), and `P2003` (`400`).
  - `src/common/money.util.spec.ts`: `toPaise` / `fromPaise`, Weighted Average Cost (WAC), gross margin %.
  - `src/invoices/whatsapp.service.spec.ts`: configuration-pending mode, E.164 normalization, `GET /api/webhooks/whatsapp`, `X-Hub-Signature-256` HMAC validation, AI 5-class reply classification.
  - `src/common/security.util.spec.ts`: `escapeCsvCell` CSV formula neutralization, AES-256-GCM secret round-trip + production `TOKEN_ENCRYPTION_KEY` enforcement, `isOriginAllowed` & `createCsrfOriginMiddleware`.
  - `src/integrations/integrations.service.spec.ts`: integration readiness status classification & masked diagnostics.

## 3. Backend End-to-End Tests (`npm --workspace=apps/api run test:e2e`) — Automated (Real Local PostgreSQL + Mocked External Gateways)
- **Result:** **1 suite passed, 17/17 E2E scenarios passed** (`0` failed, `0` skipped)
  1. Founder login on `/api/auth/founder/login` and rejection on normal `/api/auth/login` (`403`).
  2. Customer registration, email verification, 10-day free trial activation, and duplicate trial prevention (`trialUsed`).
  3. Customer account forbidden (`403`) on Founder endpoints.
  4. Product CRUD, Purchase WAC inventory update, POS Sale COGS snapshot, Expense tracking & Smart Profit Tracker math consistency.
  5. Cross-tenant isolation (`Tenant A` vs `Tenant B`) and `STAFF` RBAC purchase cost/profit field restriction.
  6. Invoice PDF/image upload, OCR extraction, Reminder owner approval, AI Reply Classification & AI Business Advisor Q&A.
  7. Trial expiration (`402 Payment Required`), missing Razorpay gateway keys (`503`), and verified ₹299/month checkout activation.
  8. Dynamic UPI QR underpayment rejection (`400`), duplicate `providerPaymentId` rejection, expiry handling, and signed ₹299 Razorpay webhook activation (mocked gateway signature/fetch).
  9. Meta WhatsApp Cloud API config-pending mode, opt-in enforcement, template send mock, webhook challenge/HMAC validation, `wamid` deduplication, and `CLAIMS_PAID` safe handling.
  10. Cross-tenant uploaded file isolation (`403`), sale `idempotencyKey` deduplication, `STAFF` catalog-price lock, order-discount-prorated partial returns & over-return blocking (`400`), zero-stock transfer blocking (`400`), and Founder refund subscription revocation.
  11. Store Manager branch isolation (`403`), CSRF `Origin` middleware (`403`), CSV formula escaping (`=CMD|`), and unreachable AI service fallback in AI Business Advisor.
  12. Full 10-step customer lifecycle (Org -> Business -> Store -> Product -> Purchase -> Customer -> POS Sale -> Expense -> Profit report -> Integrations status check -> Logout & re-login DB persistence).
  13. Centralized Founder Command Center: customer `403` denial, enhanced analytics, customer detail inspection, Razorpay webhook customer-identity check (`400`) & duplicate `x-razorpay-event-id` idempotency, AI Super Manager DB Q&A, Global Automation Kill Switch (`SKIPPED_KILL_SWITCH` -> resume `SUCCESS`), explicit Founder Approval Center (`SUBSCRIPTION_OVERRIDE`), Platform Health & Notification `read-all`.
  14. Integration readiness diagnostics across all 6 integrations, filtered & paginated immutable audit logs (`page`, `limit`, `action`, `DELETE` blocked `404`), and file delete cross-tenant isolation.
  15. Password recovery (`POST /api/auth/forgot-password` -> `POST /api/auth/reset-password`, single-use reset token invalidation, prior password `401`, new password login `200`, generic response on unknown email), duplicate SKU `409 Conflict` rejection, and `/api/auth/logout` refresh-token revocation (`POST /api/auth/refresh` returns `401`).
  16. Privilege-escalation & cross-business regression guards: `BUSINESS_ADMIN` blocked (`403`) from assigning `BUSINESS_OWNER`, `POST /api/team` store-to-business mismatch blocked (`400`) inside `$transaction` with zero orphan user creation, and scoped `BUSINESS_ADMIN` blocked (`403`) from comparing another business's stores (`GET /api/stores/compare?businessId=bizB`).
  17. Database reliability, decimal precision, rollback safety & concurrency locks: verifies `₹19.99`/`₹21.99` WAC (`₹20.99`), failed multi-item purchase rollback (zero stock change or partial purchase), `₹33.33` + 5% GST + `₹12.34` expense report parity (`revenue: 104.99, cogs: 62.97, grossProfit: 42.02, expenses: 12.34, netProfit: 29.68`), cross-store isolation (`Store B = 0`), concurrent duplicate `idempotencyKey` POS sales (`201/201` returning 1 `Sale`), concurrent return race protection (`201/400`), concurrent negative stock adjustment race protection (`201/400`), invalid inline-customer invoice rollback (zero orphan `Customer`), and concurrent invoice payment `FOR UPDATE` lock (`201/400`, single `₹1,000` payment, `outstandingBalance: 0`).

## 4. Headless Chrome Acceptance & Multi-Viewport Responsive Audit (Scripted Real Browser Engine)
Executed against live local servers (`http://127.0.0.1:3000`, `http://127.0.0.1:4000`, `http://127.0.0.1:8000`) using Chrome `158.0.8127.108` Headless CDP at 8 viewports (`320x640`, `375x812`, `430x932`, `812x375` landscape, `768x1024`, `1024x768`, `1280x800`, `1440x900`):
- **Public + Auth + Customer Dashboard (`30 routes × 8 viewports = 240 checks`):**
  - Seeded real DB customer, product, purchase, customer record, and UPI POS sale via live HTTP API before auditing authenticated UI routes, then cleaned up synthetic `@shopgenai.test` records afterward (`0` leftover test users).
  - **Result:** **240/240 PASSED** (`0` horizontal overflows, `0` mobile touch-target `<30px` issues, `0` JS/console errors).
- **Founder Control Plane (`6 routes × 8 viewports = 48 checks` + 6 interactive dashboard tabs):**
  - Verified `/founder/dashboard`, `/founder/users`, `/founder/businesses`, `/founder/subscriptions`, `/founder/revenue`, and `/founder/settings` across all 8 viewports, plus interactive clicks on all 6 Founder Command Center tabs (`AI Super Manager`, `Customers & Trials`, `AI Automations`, `Approvals`, `Health & Security`, `Notifications`).
  - **Result:** **48/48 PASSED** + **6/6 tabs clicked cleanly** (`0` horizontal overflows, `0` mobile touch-target issues, `0` JS/console errors).
- **Bilingual `EN / हिंदी` Browser Toggle Check:**
  - Verified clicking `EN / हिंदी` on `/` translates hero, navbar, and footer headings to Hindi, persists `localStorage.shopgen_lang = "hi"` across navigation to `/login`, translates `/login` headings, toggles back cleanly to English, and translates `/dashboard` H1 (`Business Overview` → `बिज़नेस ओवरव्यू`).

- **Interactive 12-Step Real Shop Owner Chrome Simulation (`shop_owner_simulation.mjs`):**
  1. Registered brand-new user via `/register` UI and clicked `Verify Email & Activate 10-Day Free Trial` (`→ /login`).
  2. Logged in via `/login` UI (`→ /dashboard`, `10 days left in Free Trial` badge visible).
  3. Created Business (`Sim Electronics Annex`) on `/dashboard/businesses` and Store (`Main Plaza Branch`, `Ranchi`) on `/dashboard/stores`.
  4. Created Product (`Sim Sugar 1kg`, ₹40 cost, ₹55 selling, 10 initial stock) via `/dashboard/products` + verified Duplicate SKU edge case rejects cleanly in UI (`"A product with SKU ... already exists in this business."`).
  5. Recorded Purchase (`10 × ₹44`, `SUP-SIM-01`) via `/dashboard/purchases` + verified Inventory Valuation `₹840` (`20 × ₹42 WAC`) on `/dashboard/inventory`.
  6. Added Customer (`Ramesh Kirana`) via `/dashboard/customers`.
  7. Verified POS insufficient stock clamp in `/dashboard/sales` UI (`"Only 20 unit(s) available in stock for Sim Sugar 1kg."`), completed 5-unit UPI sale (`₹275`, stock updated `20 → 15`), verified Receipt PDF endpoint (`/api/sales/:id/receipt.pdf` → `200`, `application/pdf`), and verified `999`-unit direct API sale rejects `400`.
  8. Added `₹25` Rent expense on `/dashboard/expenses` and verified Daily Profit (`revenue: 275, cogs: 210, grossProfit: 65, expenses: 25, netProfit: 40`) matches `/dashboard/reports`.
  9. Verified `/dashboard/subscription` shows ₹299/month plan, `TRIAL_ACTIVE`, and honest `Payment Gateway Configuration Required` notice (generate button disabled without fake checkout).
  10. Expired the synthetic test org's trial (`organization.trialEndsAt` + `subscription.trialEndDate` set to yesterday) and verified `/dashboard/products` shows `Subscription Required (TRIAL_EXPIRED)` while `/dashboard/subscription` and `/dashboard/settings` remain accessible.
  11. Verified `/founder/login` rejects customer credentials (`Invalid Founder credentials`) while synthetic Founder lands on `/founder/dashboard` (`Command Overview`), with `0` console errors and `0` leftover `@shopgenai.test` rows.

## 5. Security, Secrets & Live Health Verification
- Frontend scan across `apps/web/src/`: `0` `dangerouslySetInnerHTML`, `0` `.innerHTML`, `0` hardcoded secrets/keys exposed.
- Live health probes after final build & server start:
  - `GET http://127.0.0.1:4000/api/health` → `200` (`database: "connected"`)
  - `GET http://127.0.0.1:8000/health` → `200` (`llmConfigured: false`, `mode: "deterministic-fallback"`)
  - `GET http://127.0.0.1:3000/` → `200`

## 6. Database Backup & Disposable Restore Verification
- `npm run db:backup` → **PASSED** (`pg_dump --format=custom --no-owner --no-privileges`, saved `.backups/postgres/shopgen_ai_20261205_052426.dump` (`306,337` bytes) + SHA-256 checksum).
- `npm run db:restore:verify` → **PASSED** (verified `.sha256 OK`, created temporary isolated DB `shopgen_ai_restore_test_20261205_052436`, restored dump, applied `apps/api/prisma/rls.sql`, verified `31` RLS-enabled tables and exact source/restored row count parity `6,6,6,2,2,1323` across `users,organizations,businesses,products,sales,audit_logs`, then dropped the disposable DB). Primary `shopgen_ai` database remained untouched.
- **Not Implemented Locally:** Automated scheduled cron / off-host S3 backup uploads and streaming PITR WAL archiving.

## 6. Untested / Live Provider Limitations
- Live external deliveries (real Razorpay UPI charges/refunds, real WhatsApp Cloud API messages, real SMTP/API email sends, real OpenAI LLM calls, real S3 bucket uploads) were **not** executed because real provider credentials are not configured in local `.env`.
- Chrome DevTools UI rendering for pages with live Razorpay QR modals or file-upload dialogs was not manually interacted with beyond page render & seeded table states; those backend flows were verified by automated E2E tests.
