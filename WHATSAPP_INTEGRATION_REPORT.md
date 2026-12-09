# ShopGen AI — WhatsApp Cloud API Integration Report

**Date:** 2026-12-09
**Module Scope:** Multi-Tenant Meta WhatsApp Cloud API (`v21.0`) Integration, Encrypted Credential Storage, Webhooks, Rate-Limit Retries, Templates & Invoice PDF Sharing.

---

## 1. Summary of Implementation
Completed production-grade multi-tenant Meta WhatsApp Business Cloud API support on top of the existing ShopGen AI NestJS backend (`apps/api/src/invoices/whatsapp.service.ts`) and dashboard UI (`apps/web/src/app/dashboard/payment-recovery/page.tsx`) without altering unrelated modules or weakening PostgreSQL RLS / tenant security.

---

## 2. Database Changes
Added via non-destructive Prisma migration `20261209105622_production_whatsapp_payment_recovery` (`apps/api/prisma/schema.prisma`, `apps/api/prisma/rls.sql`, `apps/api/prisma/runtime-role.sql`):
- New table `whatsapp_accounts` (`WhatsappAccount` model) mapped per `Business` with strict PostgreSQL RLS (`32` RLS-forced tables total) and `shopgen_app` (`NOSUPERUSER`, `NOBYPASSRLS`) permissions:
  - `connectionMode` (`MANUAL` | `EMBEDDED_SIGNUP`)
  - `status` (`CONNECTED`, `PENDING_VERIFICATION`, `DISCONNECTED`, `ERROR`, etc.)
  - `metaAppId`, `wabaId`, `phoneNumberId`, `displayPhoneNumber`, `verifiedName`
  - AES-256-GCM encrypted credential columns: `encryptedAccessToken`, `encryptedAppSecret`, `encryptedWebhookVerifyToken`
  - Template defaults (`defaultTemplateName`, `defaultTemplateLang`) and health diagnostics (`lastVerifiedAt`, `lastError`)
- Added `whatsappOptOutAt` on `Customer` (`customers`) to record exact opt-out timestamps.

---

## 3. Core Backend Capabilities (`apps/api/src/invoices/`)

### Multi-Tenant Connection & Credential Management (`whatsapp-accounts.controller.ts` & `whatsapp.service.ts`)
- `GET /api/whatsapp/accounts` — Lists business-scoped WhatsApp connection status, connected phone number, template config, and environment fallback readiness (`CONFIGURATION_PENDING` when unconfigured). Raw tokens/secrets are never returned.
- `POST /api/whatsapp/accounts/:businessId/connect` — Validates access (`BUSINESS_OWNER` / `BUSINESS_ADMIN`, `assertAssignedBusinessAccess`), encrypts Meta Access Token, App Secret, and Webhook Verify Token via AES-256-GCM (`encryptSecret`), optionally verifies against Meta Graph API `v21.0`, and persists cleanly.
- `POST /api/whatsapp/accounts/:businessId/embedded-signup` — Implements Meta Embedded Signup OAuth code exchange via `WHATSAPP_META_APP_ID` / `WHATSAPP_META_APP_SECRET`, persisting encrypted credentials when approved app credentials are configured.
- `GET /api/whatsapp/accounts/:businessId/templates` — Fetches approved WhatsApp message templates for that business's WABA from Meta Graph API (`v21.0`).
- `POST /api/whatsapp/accounts/:businessId/test-message` — Dispatches a real test WhatsApp template/text message to an authorized test recipient using the business's encrypted credentials.
- `DELETE /api/whatsapp/accounts/:businessId` — Disconnects the account cleanly and clears encrypted tokens/secrets while retaining historical message audit logs.

### Cloud API Reliability & Honest Delivery Tracking (`whatsapp.service.ts`)
- `fetchMetaWithRetry`: Implements Meta Graph API `v21.0` calls with `429` / `5xx` exponential backoff retries (`Retry-After` / backoff handling).
- **Failure Honesty**: Never marks failed or unconfigured API calls as `SENT`; persists real error reasons on `PaymentReminder` / `WhatsappMessage` / `WhatsappAccount.lastError` and surfaces `CONFIGURATION_PENDING` + `wa.me` direct-share link when credentials are absent.
- Supports both templated payment recovery messages and PDF document upload (`/media` + `/messages` document send) via `sendInvoiceDocument`.

### Webhook Security, Multi-Tenant Routing & Idempotency (`whatsapp-webhook.controller.ts` & `whatsapp.service.ts`)
- `GET /api/webhooks/whatsapp` — Async challenge verification matching either business-scoped `WhatsappAccount.encryptedWebhookVerifyToken` or fallback env `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.
- `POST /api/webhooks/whatsapp` — Verifies `X-Hub-Signature-256` HMAC-SHA256 against the matched tenant business's `encryptedAppSecret` (or fallback env `WHATSAPP_APP_SECRET`), deduplicates repeated webhook `wamid` events, updates delivery/read/failed statuses (`SENT` -> `DELIVERED` -> `READ` / `FAILED`), routes inbound customer messages to the owning tenant, triggers AI reply classification, and enforces immediate `OPT_OUT`, `DISPUTE` pause, `CLAIMS_PAID` verification hold, and `PROMISE_TO_PAY` follow-up staging.

---

## 4. Modified / Added Files
- `apps/api/prisma/schema.prisma`, `apps/api/prisma/rls.sql`, `apps/api/prisma/runtime-role.sql`, `apps/api/prisma/migrations/20261209105622_production_whatsapp_payment_recovery/migration.sql`
- `apps/api/src/invoices/whatsapp.service.ts`
- `apps/api/src/invoices/whatsapp-accounts.controller.ts` (new)
- `apps/api/src/invoices/whatsapp-webhook.controller.ts`
- `apps/api/src/invoices/invoices.module.ts`
- `apps/api/src/invoices/whatsapp-multitenant.spec.ts` (new unit spec)
- `apps/api/src/invoices/whatsapp.service.spec.ts` (updated async webhook challenge expectations)
- `apps/web/src/app/dashboard/payment-recovery/page.tsx`

---

## 5. External Verification & Approval Requirements Remaining
- **Live Meta Graph API Calls**: Local `.env` does not contain live Meta App / System User permanent tokens or an approved Meta Business verification (`WABA` / `Phone Number ID`), so live Meta Cloud API sends, Embedded Signup OAuth exchange against Meta servers, and live template approvals are **blocked pending user credentials and Meta App Review**. All HMAC signatures, multi-tenant routing, credential encryption, backoff behavior (via local mocks), and webhook deduplication passed locally.
