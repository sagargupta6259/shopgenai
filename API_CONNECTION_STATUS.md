# ShopGen AI — API Connection Status

| Service / Integration | Code Status | Env Config | Live Connectivity | Blocker / Next Step |
| :--- | :--- | :--- | :--- | :--- |
| **PostgreSQL + Prisma** | Implemented | Local running | **CONNECTED** (`127.0.0.1:5432`) | Provision managed RDS/PostgreSQL for prod |
| **Redis + BullMQ** | Implemented | Local running | **CONNECTED** (`127.0.0.1:6379`) | Configure `REDIS_URL` with auth for prod |
| **AI Provider (Gemini / OpenAI)** | Implemented | Not Configured | **NOT CONFIGURED** | Set `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL` |
| **Razorpay (₹299/mo)** | Implemented | Not Configured | **NOT CONFIGURED** | Complete KYC, set `RAZORPAY_*` keys |
| **WhatsApp Cloud API** | Implemented | Not Configured | **APPROVAL REQUIRED** | Meta Business Verification & templates |
| **Transactional Email** | Implemented | Not Configured | **NOT CONFIGURED** | Set `EMAIL_PROVIDER`, `EMAIL_PROVIDER_KEY`, `EMAIL_FROM` |
| **AWS S3 / Object Storage** | Implemented | Not Configured | **NOT CONFIGURED** | Local fallback active; set `STORAGE_*` for prod |
| **Meta Marketing API** | Implemented | Not Configured | **APPROVAL REQUIRED** | Meta App Review & `META_APP_*` |
| **Google Ads API** | Implemented | Not Configured | **APPROVAL REQUIRED** | Google Ads Developer Token & `GOOGLE_*` |
