# Meta Facebook & Instagram Marketing API Integration Report

**Report Date:** 2026-12-09  
**Service:** `apps/api/src/ads/ads-integrations.service.ts`  
**Target Graph API Version:** `v21.0` (configurable via `META_GRAPH_API_VERSION`)

## 1. Implemented Integration Flows
- **Readiness Check (`GET /api/ads/readiness`)**: Reports `meta.configured`, missing env vars (`META_APP_ID`, `META_APP_SECRET`), required permissions (`ads_management`, `ads_read`, `pages_show_list`, `pages_read_engagement`, `instagram_basic`, `business_management`), and configured OAuth redirect URI.
- **CSRF-Protected OAuth Initiation (`POST /api/ads/oauth/initiate`)**: Validates tenant organization and `assignedBusinessId`, generates an HMAC-SHA256 signed `state` token (15-minute expiry, timing-safe signature check), and builds the official `facebook.com/v21.0/dialog/oauth` URL when credentials are present; otherwise returns `MANUAL_CONFIGURATION_REQUIRED` honestly.
- **OAuth Callback & Asset Discovery (`POST /api/ads/oauth/callback`)**: Exchanges authorization code at `graph.facebook.com/v21.0/oauth/access_token`, inspects granted scopes via `/me/permissions`, discovers Facebook Pages & linked Instagram Business Accounts via `/me/accounts`, discovers Ad Accounts via `/me/adaccounts`, encrypts token with AES-256-GCM (`encryptSecret`), stores `tokenExpiresAt`, and audits `AD_ACCOUNT_OAUTH_CONNECTED`.
- **Account Sync (`POST /api/ads/accounts/:id/sync`) & Disconnect (`DELETE /api/ads/accounts/:id`)**: Refreshes Pages, Instagram accounts, Ad Accounts, and permission status (`APPROVED` vs `PENDING_APP_REVIEW`), detects expired tokens (`TOKEN_EXPIRED`), and revokes/wipes stored encrypted tokens on disconnect (`DISCONNECTED`).
- **Safe Remote Draft Push (`POST /api/ads/campaigns/:id/publish`)**: Creates remote campaign drafts in `PAUSED` status only when OAuth mode + `ads_management` permission + `externalAccountId` are verified. Without Meta App Review or credentials, never simulates remote publishing — marks `externalStatus` honestly (`LOCAL_EXPORT_REQUIRED` / `PENDING_META_APP_REVIEW`) and provides the Manual Export Pack.

## 2. Current Verification Status & External Blockers
- **Code, OAuth State Cryptography, Cross-Tenant Isolation & Local Mocked Publish**: Verified in unit tests (`ads.service.spec.ts`) and E2E test #31 (`shopgen.e2e-spec.ts`).
- **Live Meta API Blocker**: `META_APP_ID` and `META_APP_SECRET` are unset in local `.env`, and production live publishing requires Meta Business Verification and Meta App Review approval for `ads_management` and `ads_read`.
