# External Advertising & Creative AI API Setup Guide

**Last Updated:** 2026-12-09  
*(Variable names only — never commit secrets or tokens to source control.)*

## 1. Meta Marketing API (Facebook & Instagram Ads)
### Prerequisites
1. Create an app in Meta for Developers (`developers.facebook.com`) with **Business** app type and add the **Marketing API** product.
2. Complete **Meta Business Verification** inside Meta Business Portfolio.
3. Submit App Review for the required permissions:
   - `ads_management`
   - `ads_read`
   - `pages_show_list`
   - `pages_read_engagement`
   - `instagram_basic`
   - `business_management`
4. Configure Facebook Login OAuth Redirect URI:
   - Local: `http://localhost:4000/api/ads/oauth/meta/callback`
   - Production: `https://<your-api-domain>/api/ads/oauth/meta/callback`

### Required Environment Variables (`apps/api/.env`)
- `META_APP_ID`
- `META_APP_SECRET`
- `META_GRAPH_API_VERSION` (optional, defaults to `v21.0`)
- `API_PUBLIC_URL` (e.g. `https://<your-api-domain>`)
- `OAUTH_STATE_SECRET` (recommended separate random secret from `JWT_SECRET`)

---

## 2. Google Ads API
### Prerequisites
1. Create a Google Cloud Project (`console.cloud.google.com`) and enable the **Google Ads API**.
2. Configure OAuth Consent Screen and create an **OAuth 2.0 Web Client ID** requesting scope `https://www.googleapis.com/auth/adwords`.
3. Add Authorized Redirect URI:
   - Local: `http://localhost:4000/api/ads/oauth/google/callback`
   - Production: `https://<your-api-domain>/api/ads/oauth/google/callback`
4. Apply for a **Google Ads Developer Token** inside your Google Ads Manager Account (`Tools & Settings -> API Center`).
   - Use **Test Account** access during sandbox verification before applying for **Basic/Standard Access** for production customer accounts.

### Required Environment Variables (`apps/api/.env`)
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_ADS_DEVELOPER_TOKEN`
- `GOOGLE_ADS_API_VERSION` (optional, defaults to `v18`)

---

## 3. Optional AI Image Generation Provider & Quota Controls
### Image Provider (`apps/ai-service` environment)
- `AI_IMAGE_PROVIDER` (`openai` — leave unset to use customizable ShopGen SVG poster renderer at `1080x1080`, `1080x1920`, `1200x628`)
- `AI_IMAGE_API_KEY` (or reuse `AI_API_KEY` when `AI_PROVIDER=openai`)
- `AI_IMAGE_MODEL` (optional, defaults to `dall-e-3`)

### ₹299 Plan AI Cost Quotas (`apps/api/.env`)
- `AI_ADS_MONTHLY_LIMIT` (default: `120` ad copy generations/org/month)
- `AI_AD_IMAGE_MONTHLY_LIMIT` (default: `60` poster renders/org/month)
- `AI_MONTHLY_TOKEN_LIMIT` (default: `250000`)

## 4. Verification Check
After configuring credentials and restarting the API + AI service:
- Call `GET /api/ads/readiness` as Business Owner to confirm configured flags.
- Call `GET /health` on `http://127.0.0.1:8000` to check `llmConfigured` and `imageGenerationConfigured`.
- Test sandbox/test accounts before switching any Meta/Google campaigns from `PAUSED` to `ACTIVE`.
