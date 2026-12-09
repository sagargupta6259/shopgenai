# ShopGen AI — External API Configuration Guide

**Date:** 2026-12-09
**Security Rule:** Never store real secrets in git, screenshots, or reports. Place credentials only in untracked `.env` files (`apps/api/.env`, `apps/ai-service/.env`) or encrypted per-business dashboard settings (`TOKEN_ENCRYPTION_KEY` required).

---

## 1. Required Encryption & Core Security Variables (`.env`)

| Variable Name | Where Used | Purpose | Notes |
| --- | --- | --- | --- |
| `TOKEN_ENCRYPTION_KEY` | `apps/api/.env` | AES-256-GCM encryption for per-business Meta WhatsApp & Merchant Razorpay secrets | Must be a strong 32-byte+ secret (`openssl rand -hex 32`) |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | `apps/api/.env` | Auth session signing | Required in production |
| `DATABASE_URL` | `apps/api/.env` | Dedicated `shopgen_app` non-superuser runtime DB connection (`NOBYPASSRLS`) | Separate from `MIGRATE_DATABASE_URL` |
| `REDIS_URL` | `apps/api/.env` | BullMQ background job queue for scheduled & retryable payment reminders | Default local: `redis://127.0.0.1:6379` |

---

## 2. Meta WhatsApp Business Cloud API (`v21.0`)

### A. How Each Business Connects in Multi-Tenant Mode (Recommended)
Each business owner configures their own WhatsApp Business account directly inside **Dashboard → Payment Recovery → WhatsApp Setup** (calls `POST /api/whatsapp/accounts/:businessId/connect` or Embedded Signup `POST /api/whatsapp/accounts/:businessId/embedded-signup`). Stored secrets are encrypted per business via AES-256-GCM.

### B. Platform / Fallback Environment Variable Names (`apps/api/.env`)
| Variable Name | Purpose |
| --- | --- |
| `WHATSAPP_META_APP_ID` | Meta App ID (required for Meta Embedded Signup OAuth exchange) |
| `WHATSAPP_META_APP_SECRET` | Meta App Secret (used for Embedded Signup & fallback `X-Hub-Signature-256` verification) |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Fallback webhook verification token when validating Meta webhook subscription challenges |
| `WHATSAPP_ACCESS_TOKEN` | Fallback System User permanent access token (optional fallback if business hasn't connected its own) |
| `WHATSAPP_PHONE_NUMBER_ID` | Fallback Meta Phone Number ID |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | Fallback Meta WABA ID |
| `WHATSAPP_TEMPLATE_NAME` | Default approved template name (e.g., `payment_reminder_v1`) |
| `WHATSAPP_TEMPLATE_LANG` | Default template language code (e.g., `en_US`) |

### C. Where to Obtain Credentials & Required Meta Permissions
1. Go to [Meta for Developers](https://developers.facebook.com/) → **Create App** → Select **Business** app type.
2. Add the **WhatsApp** product to the app.
3. In **WhatsApp → API Setup / App Dashboard**:
   - Copy `App ID` (`WHATSAPP_META_APP_ID`) and `App Secret` (`WHATSAPP_META_APP_SECRET`).
   - Create a **Permanent System User** in Meta Business Suite → assign the WhatsApp Business Account (WABA) and generate a never-expiring token with permissions:
     - `whatsapp_business_messaging`
     - `whatsapp_business_management`
     - `business_management` (required for Embedded Signup multi-tenant onboarding)
4. **Webhook Setup (Meta Dashboard → WhatsApp → Configuration)**:
   - **Callback URL**: `https://<YOUR_API_DOMAIN>/api/webhooks/whatsapp`
   - **Verify Token**: Matches either the per-business Webhook Verify Token configured in ShopGen AI or `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.
   - **Webhook Fields to Subscribe**: Check `messages` (covers inbound customer replies and `sent`/`delivered`/`read`/`failed` delivery webhooks).
5. **Template Creation & Approval (Meta WhatsApp Manager → Message Templates)**:
   - Create **Utility** category templates for overdue/upcoming reminders, e.g. `payment_reminder_v1` with body variables `{{1}}` (Customer Name), `{{2}}` (Invoice Number & Business Name), `{{3}}` (Outstanding Amount & Due Date / Payment Link), or static footer text + link.
   - Submit templates for Meta approval (usually minutes to 24 hours).
6. **Manual Steps Requiring Business Owner / Founder Approval**:
   - Meta Business Verification (upload legal business documents in Meta Business Suite).
   - Dedicated phone number OTP verification (number must not be active on the standard consumer WhatsApp app).
   - Meta App Review approval before onboarding external tenants via Meta Embedded Signup (`business_management` & `whatsapp_business_management` advanced access).

---

## 3. Business Customer Invoice Payment Links (Merchant Gateway / UPI)

Customer invoice payments are **strictly separated** from ShopGen AI's platform subscription billing.

### Option A: Business Merchant Razorpay Account (Per-Business UI Setup)
1. Business owner logs into their own [Razorpay Dashboard](https://dashboard.razorpay.com/) (separate from ShopGen AI Founder's Razorpay account).
2. Generate API Key ID & Key Secret (`Settings → API Keys`) and create a Webhook (`Settings → Webhooks`):
   - **Webhook URL**: `https://<YOUR_API_DOMAIN>/api/webhooks/razorpay-invoices/<BUSINESS_ID>`
   - **Events to enable**: `payment_link.paid`, `payment_link.partially_paid`, `payment.captured`
3. Enter `Razorpay Key ID`, `Razorpay Key Secret`, and `Webhook Secret` inside **Dashboard → Payment Recovery → Merchant Payments** (encrypted with AES-256-GCM).

### Option B: Business Merchant UPI VPA (Zero-Key Instant Option)
- Business enters its verified Merchant UPI ID (e.g., `storename@okaxis`) and Payee Name in **Dashboard → Payment Recovery → Merchant Payments** (`UPI_VPA` mode).
- Generates exact-balance UPI intent links (`upi://pay?pa=...&am=...&tn=INV-...`). Manual UTR reconciliation or verified merchant gateway webhook handles settlement.

---

## 4. Platform SaaS Subscription Gateway (Founder / ShopGen AI Only)
| Variable Name | Purpose |
| --- | --- |
| `RAZORPAY_KEY_ID` | ShopGen AI SaaS subscription checkout |
| `RAZORPAY_KEY_SECRET` | Signature verification & payment fetch |
| `RAZORPAY_WEBHOOK_SECRET` | `/api/webhooks/razorpay` HMAC validation |
| `SHOPGEN_UPI_ID` / `SHOPGEN_MERCHANT_NAME` | Platform UPI QR generation (SaaS billing only, never customer invoices) |

---

## 5. AI Microservice (`apps/ai-service/.env` / `apps/api/.env`)
| Variable Name | Purpose | Default / Behavior if Unset |
| --- | --- | --- |
| `AI_SERVICE_URL` | NestJS URL to Python FastAPI AI service | `http://127.0.0.1:8000` |
| `AI_API_KEY` | OpenAI / Gemini API key for live LLM BI Advisor & reply NLU | Unset -> deterministic rule-based / DB-grounded fallback |
| `AI_LLM_PROVIDER` | `openai` or `gemini` | `openai` |
| `AI_MODEL` | Model identifier (e.g. `gpt-4o-mini`, `gemini-2.0-flash`) | Provider default |

---

## 6. Safe Verification Checklist (Staging / Sandbox)
1. Start Redis (`redis://127.0.0.1:6379`), PostgreSQL (`shopgen_ai`), Python AI (`:8000`), API (`:4000`), and Web (`:3000`).
2. Verify `/api/whatsapp/accounts` shows `"CONNECTED"` after entering a Meta Test Phone Number + sandbox recipient number allowlisted in Meta API Setup.
3. Click **Send Test Message** to an allowlisted test phone only (never blast real customers during test runs).
4. Expose webhook temporarily via a tunnel (or staging HTTPS URL) and test `GET /api/webhooks/whatsapp` challenge (`200 OK`) and signed inbound reply (`"Kal shaam tak pay kar dunga"` -> creates staged `PROMISE_TO_PAY` follow-up).
5. Create a Rs 1–10 test Razorpay Payment Link in Test Mode and settle with Razorpay test UPI to verify `/api/webhooks/razorpay-invoices/:businessId` reconciles cleanly without affecting real balances.
