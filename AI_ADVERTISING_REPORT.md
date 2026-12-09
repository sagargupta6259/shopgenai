# AI Advertising & Marketing Management Report — ShopGen AI

**Report Date:** 2026-12-09  
**Module:** Advanced AI Advertising & Marketing Management (`apps/ai-service`, `apps/api/src/ads`, `apps/web/src/app/dashboard/advertising`)  
**Subscription Alignment:** ₹299/month INR (`29900` paise), 10-day free trial, Founder free access — advertising expenditure is billed strictly to the business owner's connected ad accounts and never mixed with ShopGen AI's ₹299 subscription.

## 1. Completed Architecture & Capabilities
1. **Multilingual AI Advertisement Generator (`POST /api/ads/creatives/generate`, FastAPI `POST /ai/generate-ads`)**
   - Supports catalog product selection (`productId`) and manual product entry (`productName`, `sellingPrice`, `productDescription`).
   - Supports English (`en`), Hindi Devanagari (`hi`), and Hinglish (`hinglish`) copy generation across platforms (`META_ADS`, `FACEBOOK_ADS`, `INSTAGRAM_ADS`, `GOOGLE_ADS`), objectives (`SALES`, `TRAFFIC`, `LEADS`, `AWARENESS`, `LOCAL_STORE_VISITS`), festival themes, and brand colors.
   - Outputs 3 editable copy variations (`headline`, `caption`, `description`, `cta`, `hashtags`, `posterConcept`, `socialPost`, `imagePrompt`) plus `googleSearchAd` (`headlines`, `descriptions`, `keywords`).
   - Strictly grounded: never fabricates discounts, claims, or customer testimonials when omitted.

2. **Owner Approval Workflow, Budget Protection & Duplicate Prevention**
   - Extended Prisma schema via safe migration `20261209115000_advanced_advertising_management`: added `SCHEDULED`, `ACTIVE`, `PAUSED`, `COMPLETED`, `FAILED` states, budget authorization snapshot (`authorizedDailyBudget`, `authorizedTotalBudget`, `budgetAuthorizedAt`), `spendingLimitCap`, `publishIdempotencyKey` (`@unique`), `targetLocation`, `startDate`, `endDate`, `landingUrl`, `keywordsJson`.
   - `GET /api/ads/campaigns/:id/preview` renders an explicit spend authorization preview showing daily/total budget, cap, connected ad account, and billing account separation disclaimer.
   - `POST /api/ads/campaigns/:id/approve` restricts approval exclusively to `BUSINESS_OWNER` and `BUSINESS_ADMIN`.
   - `PATCH /api/ads/campaigns/:id` enforces budget cap checks and automatically resets status back to `PENDING_APPROVAL` (clearing `authorizedDailyBudget` and `authorizedTotalBudget`) whenever budget increases or major settings change after prior authorization.
   - `POST /api/ads/campaigns/:id/publish` blocks unapproved campaigns, validates `authorizedTotalBudget` snapshot, and enforces idempotent `publishIdempotencyKey` duplicate protection.

3. **Multi-Store Advertising & AI Marketing Advisor (`GET /api/ads/recommendations`)**
   - Integrates verified data from `InventoryService.getInventoryIntelligence`, `ReportsService.getProductProfitability`, store metrics, and current IST retail calendar to recommend promoting fast sellers, clearing overstock, boosting slow sellers, refreshing low-CTR campaigns, festival drafts, and filling unserved branch gaps.
   - Every recommendation sets `requiresOwnerApproval: true`, `autoExecuteDisabled: true`, and includes a non-guarantee disclaimer.

4. **Deterministic Advertising Analytics (`GET /api/ads/analytics`)**
   - Uses integer-paise arithmetic (`toPaise` / `fromPaise`) and `calcPercentage` for spend, impressions, reach, clicks, CTR %, CPC ₹, cost per conversion, attributed revenue, ROAS, platform breakdown, store breakdown, and daily time series.
   - When no external Meta Pixel or Google Ads conversion data exists, `conversionTrackingAvailable` is set to `false` with an explicit limitation note instead of fabricating conversion counts.

5. **BullMQ Automation & Founder Cost Monitoring**
   - Added `AdsAutomationService` (`ads-automation` queue) for idempotent hourly scans, 80%+ spending-cap alerts, 48-hour campaign expiry notifications, OAuth token expiry alerts, and automatic `ACTIVE` -> `COMPLETED` transitions after `endDate` (never auto-publishing or raising spend).
   - Extended `FounderService` (`GET /api/founder/ads-monitoring` and `GET /api/founder/ai-usage`) to monitor connected ad account counts, campaign counts, monthly ad copy/poster calls, ad sync errors, failed BullMQ jobs, and monthly AI quotas (`AI_ADS_MONTHLY_LIMIT`, `AI_AD_IMAGE_MONTHLY_LIMIT`, `AI_MONTHLY_TOKEN_LIMIT`).

## 2. Modified & Created Files
- `apps/ai-service/main.py`
- `apps/ai-service/tests/test_ads_generator.py`
- `apps/api/prisma/schema.prisma`
- `apps/api/prisma/migrations/20261209115000_advanced_advertising_management/migration.sql`
- `apps/api/src/ads/ads-integrations.service.ts`
- `apps/api/src/ads/ads-automation.service.ts`
- `apps/api/src/ads/ads.service.ts`
- `apps/api/src/ads/ads.controller.ts`
- `apps/api/src/ads/ads.module.ts`
- `apps/api/src/ads/ads.service.spec.ts`
- `apps/api/src/founder/founder.service.ts`
- `apps/api/src/founder/founder.controller.ts`
- `apps/api/test/shopgen.e2e-spec.ts`
- `apps/web/src/app/dashboard/advertising/page.tsx`
- `apps/web/src/app/founder/dashboard/page.tsx`
