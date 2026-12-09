# ShopGen AI — Final Security Audit Report

**Date:** 2026-12-09 (IST)  
**Scope:** Full-stack OWASP Top 10, multi-tenant isolation, PostgreSQL Row-Level Security (RLS), authentication/JWT/CSRF, file uploads, webhooks, AI prompt injection, and dependency vulnerability audit.

---

## 1. Executive Summary

ShopGen AI enforces strong defense-in-depth across authentication (`argon2id`, 6-digit hashed OTPs with 5-attempt lockout, 60s resend cooldown, `passwordChangedAt` JWT revocation), PostgreSQL RLS (`shopgen_app` least-privilege `NOSUPERUSER NOBYPASSRLS` role across `32` RLS-forced tables), HMAC-verified webhooks (Razorpay, Meta WhatsApp, Email), AES-256-GCM encrypted merchant/provider tokens, and role-based access control (`BUSINESS_OWNER`, `BUSINESS_ADMIN`, `STORE_MANAGER`, `ACCOUNTANT`, `MARKETING_MANAGER`, `STAFF`, `FOUNDER_SUPER_ADMIN`).

During this final audit, **7 security gaps** were identified and resolved, and **2 non-breaking dependency advisories** remain documented for scheduled maintenance.

---

## 2. Security Vulnerabilities Found & Resolved

| Severity | Finding | Location | Resolution Implemented |
|---|---|---|---|
| **High** | **Unverified Email Webhook Bounce Poisoning (DoS/Lockout):** `processWebhook()` skipped HMAC verification whenever `EMAIL_WEBHOOK_SECRET` / `RESEND_WEBHOOK_SECRET` was unset, allowing forged bounce events to suppress OTP/reset emails in production. | `apps/api/src/email/email.service.ts` | Enforced `ForbiddenException` in `NODE_ENV=production` when webhook signing secret is missing. |
| **High** | **Hardcoded JWT & OAuth State Secret Fallbacks:** `AuthModule` (`'shopgen-dev-secret'`) and `AdsIntegrationsService` (`'shopgen-ads-oauth-dev-secret'`) could fall back to static strings if env vars were omitted. | `apps/api/src/common/secret-redact.util.ts`, `apps/api/src/auth/auth.module.ts`, `apps/api/src/auth/auth.service.ts`, `apps/api/src/auth/guards.ts`, `apps/api/src/ads/ads-integrations.service.ts` | Added `resolveJwtSecret()` and `resolveOAuthStateSecret()` which throw hard errors in `NODE_ENV=production` if secrets are missing. |
| **High** | **File Upload Extension Spoofing:** `StorageService.saveFile()` checked extensions and 10MB size, but did not inspect file magic bytes, allowing `.pdf` or `.png` uploads containing HTML/script payloads. | `apps/api/src/storage/storage.module.ts` | Added `validateFileSignature()` verifying `%PDF-`, PNG, JPEG, WebP magic headers and rejecting null bytes in `.txt`/`.csv`. |
| **Medium** | **Missing Global Catch-All Exception Filter & Secret Redaction:** Unhandled non-Prisma runtime errors lacked a uniform redacting filter. | `apps/api/src/common/global-exception.filter.ts`, `apps/api/src/common/secret-redact.util.ts`, `apps/api/src/main.ts` | Added `GlobalExceptionFilter` + `redactSensitiveText()` / `redactSensitiveObject()` masking DB URIs, Bearer tokens, API keys, and passwords from logs and 500 responses while preserving intentional `HttpException` envelopes. |
| **Medium** | **Cross-Business Product/Supplier Mixing:** Multi-business organizations could reference a Product or Supplier from Business B inside a Sale or Purchase for Business A's store. | `apps/api/src/sales/sales.service.ts`, `apps/api/src/inventory/inventory.service.ts` | Enforced `product.businessId === store.businessId` and `supplier.businessId === store.businessId`. |
| **Medium** | **Missing `@Roles` on Reply Classification & Missing File Size Limit on AI OCR:** `POST /api/invoices/reminders/:reminderId/classify-reply` lacked `@Roles`, and `POST /api/ai/extract-invoice` lacked explicit 10MB `FileInterceptor` limits. | `apps/api/src/invoices/invoices.controller.ts`, `apps/api/src/ai/ai.controller.ts` | Added `@Roles(BUSINESS_OWNER, BUSINESS_ADMIN, STORE_MANAGER, ACCOUNTANT)` and `limits: { fileSize: 10 * 1024 * 1024 }`. |
| **Low** | **Missing Security Headers on Next.js Web App:** Next.js responses lacked `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`. | `apps/web/next.config.ts` | Added `headers()` configuration on `/(.*)`. |

---

## 3. Dependency Vulnerability Scan (`npm audit --omit=dev`)

- **API (`apps/api`):** `5` advisories (`1 moderate`, `4 high`)
  - `csv-parse <7.0.2` (moderate): prototype replacement via `columns` path (`columns` in `ProductsService` is hardcoded/controlled, not user-supplied). Fix requires breaking `csv-parse@7.0.3`.
  - `deepmerge-ts <8.0.0` & `effect <=3.22.0` (high): transitive CLI dependencies under `prisma` / `@prisma/config`.
- **Web (`apps/web`):** `2` advisories (`1 moderate`, `1 high`)
  - `postcss <=8.5.22` (high/moderate): bundled inside `next@15.5.29`; `npm audit fix --force` requires major upgrade to `next@16.5.1` (deferred to avoid breaking changes).

---

## 4. Remaining Security Risks

1. **External Secrets Unconfigured Locally:** `JWT_SECRET` (production random 64-char), `RAZORPAY_*`, `WHATSAPP_*`, `EMAIL_*`, `AI_API_KEY`, `META_APP_*`, and `GOOGLE_*` are placeholders in local `.env` and must be provisioned via secret manager before production launch.
2. **HTTPS Enforcement:** `COOKIE_SECURE="true"` and TLS termination (reverse proxy / load balancer) are required in staging/production.
3. **Dependency Upgrades:** Schedule planned minor/major upgrades for `csv-parse@7.x` and `next@16.x` in a dedicated release cycle.
