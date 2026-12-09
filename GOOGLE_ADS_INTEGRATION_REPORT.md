# Google Ads API Integration Report

**Report Date:** 2026-12-09  
**Service:** `apps/api/src/ads/ads-integrations.service.ts`  
**Target API Version:** Google Ads REST API `v18` (configurable via `GOOGLE_ADS_API_VERSION`)

## 1. Implemented Integration Flows
- **Readiness Reporting (`GET /api/ads/readiness`)**: Tracks OAuth readiness (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) separately from live API readiness (`GOOGLE_ADS_DEVELOPER_TOKEN`).
- **OAuth Initiation & Offline Token Exchange (`POST /api/ads/oauth/initiate`, `POST /api/ads/oauth/callback`)**: Requests `https://www.googleapis.com/auth/adwords` with `access_type=offline&prompt=consent` and HMAC-SHA256 signed `state` verification. Exchanges code at `oauth2.googleapis.com/token` and encrypts both `access_token` (`encryptedToken`) and `refresh_token` (`encryptedRefreshToken`) via AES-256-GCM.
- **Accessible Customer Discovery & Sync (`POST /api/ads/accounts/:id/sync`)**: Calls `https://googleads.googleapis.com/v18/customers:listAccessibleCustomers` when `GOOGLE_ADS_DEVELOPER_TOKEN` is configured, storing discovered customer IDs cleanly and flagging `PENDING_DEVELOPER_TOKEN` when unconfigured.
- **Google Search Ad Copy & Keyword Generation (`POST /api/ads/creatives/generate`)**: Generates policy-safe Search Ad headlines (`<=30` chars), descriptions (`<=90` chars), and localized keywords for campaign drafts and manual export.
- **Manual Export Pack Fallback (`GET /api/ads/campaigns/:id/export`)**: Outputs campaign budgets, location targeting, keywords, ad copy, and direct Google Ads Manager deep link (`https://ads.google.com/aw/campaigns`).

## 2. Current Verification Status & External Blockers
- **Verified**: OAuth readiness detection, HMAC state signing/rejection, encryption, Search Ad generation, campaign draft storage, and Manual Export Pack via Jest & E2E Test #31.
- **External Blockers**: Requires Google Cloud OAuth consent verification and an approved Google Ads Developer Token (`Basic` or `Standard` access level for production customer accounts; `Test Account` token for sandbox).
