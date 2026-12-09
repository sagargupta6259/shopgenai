# Advertising Security & Compliance Report — ShopGen AI

**Report Date:** 2026-12-09  
**Scope:** Meta/Google OAuth, Credential Encryption, Tenant & Store Isolation, RBAC, Budget Protection, XSS/Prompt-Injection Defense, Cost Quotas

## 1. Security Controls Implemented & Verified
1. **Strict Tenant & Branch Isolation (PostgreSQL RLS + Service Scope)**
   - All four advertising tables (`ad_accounts`, `ad_campaigns`, `ad_creatives`, `ad_metrics`) are covered by `apps/api/prisma/rls.sql` under the `shopgen_app` (`NOSUPERUSER`, `NOBYPASSRLS`) role.
   - All queries and BullMQ scans execute inside `prisma.withTenantContext(organizationId, false, ...)`, with `resolveScopedBusinessId`, `assertAssignedBusinessAccess`, `resolveScopedStoreId`, and `assertAssignedStoreAccess`.
   - Verified in E2E Test #31 that Tenant B cannot preview, sync, update, or disconnect Tenant A campaigns/accounts (`404`).

2. **Role-Based Access Control (RBAC)**
   - `STAFF` role is blocked (`403`) across all `/api/ads/*` endpoints.
   - `MARKETING_MANAGER` / `AGENCY_STAFF` can draft creatives and campaigns, but are strictly blocked (`403`) from approving spend (`POST /api/ads/campaigns/:id/approve`) or publishing (`POST /api/ads/campaigns/:id/publish`), which require `BUSINESS_OWNER` or `BUSINESS_ADMIN`.
   - `FounderGuard` enforces Founder-only access on `/api/founder/ads-monitoring`.

3. **Encrypted OAuth Credentials & Response Redaction**
   - `encryptedToken` and `encryptedRefreshToken` on `AdAccount` are encrypted at rest with AES-256-GCM (`encryptSecret`), stripped in every API response via `sanitizeAccountView()`, and wiped on `DELETE /api/ads/accounts/:id`.
   - OAuth initiation signs `state` with HMAC-SHA256 (`15m` expiry) + timing-safe comparison to prevent CSRF and cross-org token binding.

4. **Budget Protection, Re-Approval & Duplicate Publishing Guard**
   - Enforces `dailyBudget > 0`, `totalBudget >= dailyBudget`, and `totalBudget <= spendingLimitCap`.
   - Any budget increase or major campaign change via `PATCH /api/ads/campaigns/:id` clears `authorizedDailyBudget`/`authorizedTotalBudget` and resets `status` to `PENDING_APPROVAL`.
   - Unique `publishIdempotencyKey` (`@unique`) and `publishedAt` guard block duplicate campaign creation and duplicate publishing requests.
   - Advertising spend is never charged to ShopGen AI's founder account or mixed with the ₹299/month SaaS subscription.

5. **Input, SVG/XSS & Prompt Injection Safeguards**
   - FastAPI & NestJS strip injection patterns (`sanitize_untrusted_text`), XML-escape all rendered SVG text (`html.escape`), validate `#RRGGBB` colors, and allow only `https://`, `http://`, `/uploads/`, or `data:image/` media URLs.
   - AI quotas (`AI_ADS_MONTHLY_LIMIT`, `AI_AD_IMAGE_MONTHLY_LIMIT`) meter usage per organization under the ₹299 plan.

6. **Policy Compliance & No Fabricated Results**
   - Prompt instructions forbid fake discounts, medical claims, testimonials, or discriminatory targeting.
   - Analytics explicitly flag `conversionTrackingAvailable: false` until verified external conversion metrics are synced.
