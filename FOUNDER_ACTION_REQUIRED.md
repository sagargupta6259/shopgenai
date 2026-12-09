# ShopGen AI — Founder Action Required (Manual Checklist)

Only items requiring Founder credentials, external approvals, or paid infrastructure are listed here:

1. **Domain, DNS & SSL (`Blocks Public Launch`):** Register domain, point DNS to server/ALB, configure HTTPS/SSL, and set `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_API_URL`, `CORS_ORIGINS`.
2. **AWS Infrastructure & S3 (`Blocks Public Launch`):** Provision EC2/Lightsail (`ap-south-1`), PostgreSQL, Redis, and private S3 bucket (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `S3_BUCKET_NAME`).
3. **Razorpay Live KYC (`Blocks Public Launch`):** Complete KYC, create ₹299/month (`29900` paise) plan, set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_ID`.
4. **Transactional Email (`Blocks Public Launch`):** Verify sender domain (SPF/DKIM/DMARC) in Resend/Brevo/SES/SMTP and set `SMTP_*` / provider key.
5. **AI Provider (`Blocks Live AI`):** Set `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL` with billing caps.
6. **Meta WhatsApp Cloud API & Ads (`Blocks Live Messaging/Ads`):** Complete Meta Business Verification & App Review (`WHATSAPP_APP_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`) and Google Ads Developer Token approval.
7. **Legal Review (`Blocks Public Launch`):** Have a qualified lawyer review draft legal pages and replace entity/address/contact placeholders.
8. **Founder Super Admin (`Blocks Public Launch`):** Set `FOUNDER_ADMIN_EMAIL` / `FOUNDER_ADMIN_PASSWORD` and enable 2FA.
