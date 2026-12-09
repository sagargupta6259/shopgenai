# ShopGen AI — Production Readiness Report

**Date:** 2026-12-09 (IST)  
**Final Launch Decision:** **READY FOR STAGING** *(NOT READY FOR PUBLIC PRODUCTION until external API credentials, TLS/HTTPS, and Meta/Google approvals are provisioned)*

---

## 1. Verified Completed Systems

- **Core Business OS:** Multi-business, multi-store, Products, Barcode/CSV, Purchases (WAC), POS Sales & Returns, Inventory, Expenses, Smart Profit Tracker, Customers, Suppliers, Team RBAC, Universal Search.
- **SaaS Billing & Founder Admin:** Single ₹299/month (`29900` paise) plan, 10-day free trial, Razorpay Dynamic UPI QR & recurring subscription lifecycle, separate Founder Super Admin (`2FA`, audit logs, AI Super Manager, kill switch).
- **AI & Automation:** Python FastAPI + RapidOCR (`:8000`), AI Business Advisor (EN/HI/Hinglish, deterministic SQL grounding, token/cost limits), AI Advertising & Poster Generator, Redis + BullMQ background workers, Transactional Email + 6-digit OTP + Session Revocation.
- **Security & Reliability:** Least-privilege `shopgen_app` role, `32` RLS-forced tables, `GlobalExceptionFilter` + `PrismaExceptionFilter` with secret redaction, magic-byte upload validation, `zlib` gzip compression, Next.js Error Boundaries, `17` composite DB indexes, verified isolated backup/restore.

---

## 2. Production Blockers (External Credentials & Infrastructure)

| Blocker | Severity | Required Action |
|---|---|---|
| **External API Keys Unset** | **Critical (for Prod)** | Provision `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `EMAIL_PROVIDER_KEY`/`SMTP_*`, `EMAIL_FROM`, `EMAIL_WEBHOOK_SECRET`, `AI_API_KEY`, `WHATSAPP_*`. |
| **Production Secrets & TLS** | **Critical (for Prod)** | Set 64-char random `JWT_SECRET`, `JWT_REFRESH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `OAUTH_STATE_SECRET`, `COOKIE_SECURE="true"`, `NODE_ENV="production"`, and HTTPS domain `CORS_ORIGIN`. |
| **Meta & Google Approvals** | **High (for Live Ads/WA)** | Complete Meta Business Verification + WhatsApp template approval and Google Ads Developer Token approval (manual export fallback works immediately). |
| **Cloud Storage & Backups** | **High (for Prod)** | Configure S3-compatible `STORAGE_*` bucket and automated off-site PostgreSQL backups. |
| **Live Browser DevTools QA** | **Low** | Re-run visual/mobile Chrome QA once DevTools quota resets. |
