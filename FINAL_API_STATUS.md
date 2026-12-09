# ShopGen AI — Final API Status

| Integration | Status | Notes |
| :--- | :--- | :--- |
| **PostgreSQL** | **VERIFIED** | `connected` via `/api/health` |
| **Redis + BullMQ** | **VERIFIED** | `connected` via `/api/health` |
| **Razorpay (₹299/mo)** | **PENDING** | Live KYC & keys required |
| **AI Provider (`AI_API_KEY`)** | **PENDING** | Deterministic fallback active |
| **Email Provider** | **PENDING** | Verified sender domain & keys required |
| **WhatsApp Cloud API** | **BLOCKED** | Meta Business Verification & templates |
| **Meta / Google Ads** | **BLOCKED** | App Review / Developer Token |
| **AWS S3** | **PENDING** | Bucket & IAM keys required for prod |
