# ShopGen AI — Redis + BullMQ & Automated Payment Recovery Report

## 1. Executive Summary
Redis (`8.12.2`) and BullMQ (`^5.45.2`) have been integrated into the existing **ShopGen AI** NestJS backend (`apps/api`) and surfaced in the Payment Recovery dashboard (`apps/web`), with full PostgreSQL tenant isolation (`shopgen_app` non-superuser runtime role + Row-Level Security via `prisma.withTenantContext(...)`) and zero external WhatsApp messages sent during testing.

All automated checks passed after the final code changes:
- **TypeScript (`apps/api` & `apps/web`)**: 0 errors (`tsc --noEmit`)
- **API Unit Tests (`jest --runInBand`)**: 10 test suites passed, 45 tests passed
- **API E2E Tests (`jest --config ./test/jest-e2e.json --runInBand`)**: 26 / 26 E2E tests passed
- **Live Services Verified**: PostgreSQL (`:5432`), Redis (`:6379` `PONG`), Python AI OCR (`:8000/health`), NestJS API (`:4000/api/health`)

---

## 2. Architecture & Implemented Capabilities

### Phase 2 — Reusable Redis + BullMQ Infrastructure (`apps/api/src/queue`)
- **`QueueModule` & `QueueService`** (`@Global()` module registered in `AppModule`):
  - **Connection Management**: Single shared `ioredis` connection configured via `REDIS_URL` with `maxRetriesPerRequest: null`, `enableReadyCheck: true`, reconnect backoff, and `pingRedis()` health check.
  - **Exponential Backoff Retries**: Default queue options set `attempts: 4` with `{ type: 'exponential', delay: 2000 }` (2s, 4s, 8s, 16s).
  - **Idempotency-Key Deduplication**: `enqueueIdempotent(...)` sanitizes idempotency keys (`sanitizeJobId`, removing BullMQ v5 disallowed `:` characters) and prevents duplicate waiting, delayed, or active jobs while cleanly replacing previously failed jobs on manual re-queue.
  - **Structured JSON Logging**: Worker `completed`, `failed`, and `error` events emit structured JSON logs including `queue`, `jobId`, `name`, `attemptsMade`, `maxAttempts`, `organizationId`, and truncated `error`.
  - **Tenant-Filtered Snapshot**: `getTenantQueueSnapshot(queueName, organizationId)` strictly filters BullMQ jobs by `job.data.organizationId === organizationId` so tenants can never inspect another organization's jobs or failure reasons.
  - **Graceful Shutdown**: `OnModuleDestroy` closes all registered BullMQ `Worker` instances, closes `Queue` instances, and quits the `ioredis` connection cleanly.

### Phase 3 — Automated Payment Recovery (`apps/api/src/invoices/payment-recovery-queue.service.ts`)
- **Per-Tenant Automation Policy (`AutomationRule`)**:
  - Uses existing `automation_rules` table (`triggerType: 'OVERDUE_PAYMENT_RECOVERY'`) with configurable `intervalHours` (1–720h, default `24`), `maxReminders` (1–20, default `5`), `requiresApproval` (default `true`), `simulationMode`, and `isEnabled` pause/resume flag.
  - No destructive database changes or Prisma migrations were needed; existing RLS policies on `automation_rules` (`relrowsecurity=t, relforcerowsecurity=t`) remain intact.
- **Overdue Scanner & Manual/Delayed Scheduling**:
  - Registers BullMQ worker for queue `payment-recovery` (`concurrency: 3`) and a repeatable scan job (`scan-overdue-invoices`, interval configurable via `PAYMENT_RECOVERY_SCAN_INTERVAL_MS`, minimum `30000`, default `300000` ms).
  - Cross-organization discovery (`scanAllEnabledOrganizations`) reads only enabled rule `organizationId` keys via `prisma.withFounderContext(...)` and executes each organization's scan and job dispatch strictly inside `prisma.withTenantContext(organizationId, false, ...)`.
- **Safety Gates & Lifecycle Handling**:
  - **Opt-In Enforcement**: Blocks scheduling and cancels any queued job (`OPTED_OUT_CANCELLED` / `OPTED_OUT`) if `customer.whatsappOptIn` is `false`.
  - **Owner Approval Gate**: Only `BUSINESS_OWNER`, `BUSINESS_ADMIN`, or `FOUNDER_SUPER_ADMIN` may set `ownerApproved: true`. Unapproved schedules are staged as `AWAITING_OWNER_APPROVAL` and are never enqueued for dispatch until approved.
  - **Safe Simulation Mode**: When Meta Cloud API credentials (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_NAME`) are absent — or when `simulationMode` is enabled — executed jobs record `PaymentReminder` (`status: 'SIMULATED'`, `deliveryStatus: 'SIMULATED'`, `externalMessageId: 'sim_wa_...'`) and a corresponding `WhatsappMessage` audit row without sending any real external WhatsApp message.
  - **Immediate Paid Cancellation**: `InvoicesService.recordInvoicePayment` immediately marks pending `SCHEDULED` / `AWAITING_OWNER_APPROVAL` / `DRAFT` reminders as `CANCELLED` (`deliveryStatus: 'PAID_CANCELLED'`) and removes pending/delayed BullMQ jobs via `QueueService.removePendingJobsWhere(...)`. Additionally, `processReminderJob` re-checks live balance inside `withTenantContext` before dispatching.
  - **Pause & Global Kill Switch**: `InvoicesService.setInvoiceRemindersPaused` removes pending invoice jobs; organization-level `isEnabled = false` and Founder `AUTOMATION_GLOBAL_KILL_SWITCH` halt scans and cancel pending jobs (`PAUSED_CANCELLED`).
  - **Live Dispatch Retries**: When Meta Cloud API is configured and a send fails, the reminder is updated to `FAILED` (`attempt X/Y`) and the worker throws so BullMQ executes exponential backoff retries.

### Phase 4 — API Endpoints & Dashboard UI
- **New Backend Endpoints (`apps/api/src/invoices/invoices.controller.ts`)**:
  - `GET /api/invoices/automation/status` — `BUSINESS_OWNER`, `BUSINESS_ADMIN`, `STORE_MANAGER`, `ACCOUNTANT`
  - `PATCH /api/invoices/automation/policy` — `BUSINESS_OWNER`, `BUSINESS_ADMIN` only
  - `POST /api/invoices/automation/scan` — `BUSINESS_OWNER`, `BUSINESS_ADMIN` only
  - `POST /api/invoices/:id/schedule-reminder` — `BUSINESS_OWNER`, `BUSINESS_ADMIN`, `ACCOUNTANT` (`ownerApproved: true` restricted to Owner/Admin)
- **Payment Recovery Dashboard (`apps/web/src/app/dashboard/payment-recovery/page.tsx`)**:
  - Displays **Automated Payment Recovery Queue (Redis + BullMQ)** panel with:
    - Live `Automation Active` / `Automation Paused` / `Global Kill Switch Active` badge and `Safe Simulation Mode` vs `Live Meta Cloud API` badge
    - Redis connection status and configured cadence/max reminders
    - Counters for `Scheduled / Active`, `Sent / Delivered`, `Simulated`, `Failed / Retried`, and `Paid-Cancelled`
    - Owner/Admin RBAC controls: cadence selector (`1h`, `12h`, `24h`, `48h`, `7d`), **Run Overdue Scan**, and **Pause / Resume Automation**
    - Tenant-isolated **Recent Queue Jobs** list with job state, attempt counts (`attemptsMade/maxAttempts`), scheduled timestamp, and error details
    - Per-invoice **Schedule Auto-Reminder** action button respecting pause and customer opt-in state.

---

## 3. Setup Instructions

1. **Install and start Redis locally (macOS Homebrew)**:
   ```bash
   brew install redis
   brew services start redis
   redis-cli ping   # Expected: PONG
   ```
2. **Configure `apps/api/.env`**:
   - Ensure `REDIS_URL` is set (for example pointing to local Redis on `127.0.0.1:6379`).
3. **Run the full stack**:
   ```bash
   node scripts/run-all.mjs
   ```
   Or start API and Web individually:
   ```bash
   npm --workspace=apps/api run start:dev
   npm --workspace=apps/web run dev
   ```

---

## 4. Required & Optional Environment Variables (Names Only)

- `REDIS_URL` — Redis connection string used by `ioredis` and BullMQ queues/workers.
- `PAYMENT_RECOVERY_SCAN_INTERVAL_MS` — Optional scan cadence in milliseconds (minimum `30000`, defaults to `300000`).
- `WHATSAPP_ACCESS_TOKEN` — Optional Meta Cloud API token (when omitted, automated recovery operates in Safe Simulation Mode).
- `WHATSAPP_PHONE_NUMBER_ID` — Optional Meta Cloud API phone number ID.
- `WHATSAPP_BUSINESS_ACCOUNT_ID` — Optional Meta WhatsApp Business Account ID.
- `WHATSAPP_WEBHOOK_VERIFY_TOKEN` — Optional Meta webhook verification token.
- `WHATSAPP_APP_SECRET` — Optional Meta app secret for webhook signature verification.
- `WHATSAPP_TEMPLATE_NAME` — Optional approved WhatsApp message template name.
- `WHATSAPP_TEMPLATE_LANG` — Optional WhatsApp template language code.
- `DATABASE_URL` — PostgreSQL runtime connection string (`shopgen_app` non-superuser role with RLS enforced).

*(No secrets, tokens, or connection credentials are printed or committed.)*

---

## 5. Verification & Test Results

| Check | Command | Result |
| --- | --- | --- |
| API TypeScript | `npx --workspace=apps/api tsc --noEmit` | **Passed** (0 errors) |
| Web TypeScript | `npx --workspace=apps/web tsc --noEmit` | **Passed** (0 errors) |
| API Unit Suite | `npm --workspace=apps/api test` | **Passed** — 10 suites, 45 tests (`queue.service.spec.ts`, `payment-recovery-queue.service.spec.ts`, etc.) |
| API Full E2E Suite | `npm --workspace=apps/api run test:e2e` | **Passed** — 26 / 26 scenarios, including Scenario 26 (live Redis + BullMQ scheduling, idempotency deduplication, opt-out block, unapproved staging, Safe Simulation Mode, Paid cancellation, RBAC `403`, and Tenant A/B isolation) |
| Service Health | `redis-cli ping`, `http://127.0.0.1:4000/api/health`, `http://127.0.0.1:8000/health` | **All healthy** (`PONG`, API `database: connected`, Python AI `ocrReady: true`) |

---

## 6. Limitations & Operational Notes
- **Live Meta Cloud API Delivery**: Real WhatsApp messages are intentionally never sent while `WHATSAPP_*` credentials are absent; jobs execute in Safe Simulation Mode (`SIMULATED`) until valid Meta credentials are configured and an authorized owner approves dispatch.
- **Per-Environment Redis Dependency**: If `REDIS_URL` is unset or Redis is stopped, API startup succeeds without crashing and queue status reports `redisConnected: false`, pausing background BullMQ scheduling until Redis is available.
- **Jest E2E Shutdown Message**: The E2E suite completed all 26 assertions and exited cleanly with code `0`, though Jest logged a 1-second open-handle notice during `app.close()` teardown with live Redis sockets.

---

## 7. Changed & Added Files
- Added: `apps/api/src/queue/queue.service.ts`
- Added: `apps/api/src/queue/queue.module.ts`
- Added: `apps/api/src/queue/queue.service.spec.ts`
- Added: `apps/api/src/invoices/payment-recovery-queue.service.ts`
- Added: `apps/api/src/invoices/payment-recovery-queue.service.spec.ts`
- Modified: `apps/api/src/app.module.ts`
- Modified: `apps/api/src/invoices/invoices.module.ts`
- Modified: `apps/api/src/invoices/invoices.service.ts`
- Modified: `apps/api/src/invoices/invoices.controller.ts`
- Modified: `apps/api/test/shopgen.e2e-spec.ts`
- Modified: `apps/web/src/app/dashboard/payment-recovery/page.tsx`
- Added: `REDIS_BULLMQ_REPORT.md`
