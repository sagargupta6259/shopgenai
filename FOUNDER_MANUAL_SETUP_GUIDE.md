# ShopGen AI — Founder Manual Setup Guide

**Status:** `READY FOR PRIVATE BETA` · **Subscription:** ₹299/month (29900 paise) · **Trial:** 10 days

This guide lists every external service, credential, and manual approval the Founder must provision before opening Public Launch.

## 1. Domain, DNS & SSL
- [ ] Register production domain (e.g., `shopgen.ai` / `app.shopgen.ai` / `api.shopgen.ai`).
- [ ] Point DNS `A` / `CNAME` records to the AWS EC2/Lightsail/ALB IP.
- [ ] Configure SSL certificates (Certbot / AWS ACM) and enforce HTTPS redirects.
- [ ] Update `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_API_URL`, and `CORS_ORIGINS`.

## 2. AWS Infrastructure & S3
- [ ] Provision AWS EC2/Lightsail (`ap-south-1` Mumbai recommended) and PostgreSQL + Redis.
- [ ] Create private AWS S3 bucket for invoices, logos, ad creatives, and encrypted DB backups.
- [ ] Configure `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `S3_BUCKET_NAME`.

## 3. Razorpay (₹299/month SaaS Subscription)
- [ ] Complete Razorpay Merchant KYC for live mode.
- [ ] Create ₹299/month (`29900` paise) subscription plan in Razorpay Dashboard.
- [ ] Configure webhook URL: `https://api.<domain>/api/billing/webhook` (and invoice payment webhook if enabled).
- [ ] Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_ID`.

## 4. Transactional Email (OTP & Notifications)
- [ ] Verify sender domain (SPF, DKIM, DMARC) in Resend / Brevo / Amazon SES / SMTP.
- [ ] Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` (or provider API key).

## 5. AI Provider (Business Advisor, OCR & Ad Copy)
- [ ] Provision Gemini or OpenAI API key with billing/spend limits.
- [ ] Set `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL` in `apps/ai-service` environment.

## 6. Meta WhatsApp Cloud API & Ads (Optional / Business-Owned)
- [ ] Complete Meta Business Verification & App Review for WhatsApp Cloud API (`whatsapp_business_messaging`, `whatsapp_business_management`).
- [ ] Configure `WHATSAPP_APP_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_API_VERSION`.
- [ ] Submit payment reminder templates for Meta approval.
- [ ] For Meta Ads / Google Ads: complete Meta Marketing API / Google Ads Developer Token approvals.

## 7. Founder Super Admin & Legal Review
- [ ] Set `FOUNDER_ADMIN_EMAIL` and strong `FOUNDER_ADMIN_PASSWORD` in server environment; enable mandatory 2FA on first login.
- [ ] Replace `[DRAFT — PENDING FOUNDER & QUALIFIED LEGAL REVIEW]` placeholders in legal pages (`/privacy`, `/terms`, `/refund-policy`, `/subscription-policy`, `/cookies`, `/acceptable-use`, `/data-deletion`, `/contact`) with registered entity name, address, and support email.
