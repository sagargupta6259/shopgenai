# ShopGen AI — Founder API Setup Guide

Step-by-step instructions for every external service:

1. **AI Provider (Gemini / OpenAI):**
   - **Site:** `aistudio.google.com` or `platform.openai.com`
   - **Required:** Optional for local dev (deterministic fallback works); **Required** for live AI Advisor.
   - **Vars:** `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_MONTHLY_TOKEN_LIMIT`.
   - **Domain Required:** No.

2. **Razorpay (₹299/month, 29900 paise):**
   - **Site:** `dashboard.razorpay.com`
   - **Required:** **Blocks Public Launch**. Complete Merchant KYC, create ₹299/month plan, set webhook `https://api.<domain>/api/billing/webhook`.
   - **Vars:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_ID`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`.
   - **Domain Required:** Yes (for live webhooks).

3. **Transactional Email (Resend / Brevo / SES / SMTP):**
   - **Site:** `resend.com` / `brevo.com` / AWS SES
   - **Required:** **Blocks Public Launch** (OTP & password reset). Not required for local dev.
   - **Vars:** `EMAIL_PROVIDER`, `EMAIL_PROVIDER_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`.
   - **Domain Required:** Yes (SPF/DKIM/DMARC verification for production).

4. **WhatsApp Cloud API (Meta):**
   - **Site:** `developers.facebook.com`
   - **Required:** Optional (each business connects its own WABA; Founder does not share credentials).
   - **Vars:** `WHATSAPP_META_APP_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_GRAPH_API_VERSION`.
   - **Approvals:** Meta Business Verification & template approval.

5. **Meta Marketing API & Google Ads API:**
   - **Sites:** `developers.facebook.com` / `ads.google.com`
   - **Required:** Optional (manual ad export works without live APIs).
   - **Vars:** `META_APP_ID`, `META_APP_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN`.

6. **AWS S3 / Object Storage:**
   - **Site:** `aws.amazon.com/s3`
   - **Required:** **Blocks Public Launch** for multi-instance prod (local storage works in dev).
   - **Vars:** `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`.
