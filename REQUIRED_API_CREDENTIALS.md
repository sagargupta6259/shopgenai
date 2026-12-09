# ShopGen AI — Required API Credentials

All variable names match `.env.example` at the repository root. Never commit real values to Git.

| Service | Required | Environment Variables |
| :--- | :--- | :--- |
| **Database & Redis** | Required | `DATABASE_URL`, `MIGRATE_DATABASE_URL`, `REDIS_URL` |
| **Auth & Encryption** | Required | `JWT_SECRET`, `JWT_REFRESH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `OAUTH_STATE_SECRET` |
| **Founder Admin** | Required | `FOUNDER_EMAIL`, `FOUNDER_PASSWORD`, `FOUNDER_NAME` |
| **Razorpay (₹299/mo)** | Required (Prod) | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_ID`, `NEXT_PUBLIC_RAZORPAY_KEY_ID` |
| **AI Provider** | Required (Live AI) | `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_FAST_MODEL`, `AI_MONTHLY_TOKEN_LIMIT` |
| **Email Provider** | Required (Prod OTP) | `EMAIL_PROVIDER`, `EMAIL_PROVIDER_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME` (or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`) |
| **WhatsApp Cloud API** | Optional / Per-Tenant | `WHATSAPP_META_APP_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_GRAPH_API_VERSION` |
| **Meta Ads** | Optional | `META_APP_ID`, `META_APP_SECRET`, `META_GRAPH_API_VERSION` |
| **Google Ads** | Optional | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_API_VERSION` |
| **Object Storage (S3)** | Required (Prod) | `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` |
