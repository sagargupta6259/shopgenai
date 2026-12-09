# ShopGen AI — Founder Deployment Actions

1. **Provision AWS Infrastructure (`ap-south-1`):** Lightsail 4GB / EC2 `t3.medium`, PostgreSQL, private S3 bucket, and security groups (`22`, `80`, `443` only).
2. **Purchase Domain & Configure DNS:** Point `@`, `app`, and `api` to the server IP and enable SSL (Certbot / ACM).
3. **Configure Production `.env`:** Set `DATABASE_URL`, `REDIS_URL`, `JWT_*`, `TOKEN_ENCRYPTION_KEY`, `FOUNDER_*`, `RAZORPAY_*` (₹299/mo, `29900` paise), `AI_API_KEY`, `EMAIL_*`, `STORAGE_*`.
4. **Complete External Approvals:** Razorpay live KYC, Email domain SPF/DKIM/DMARC, Meta Business Verification (WhatsApp/Ads), Google Ads Developer Token, and Legal review.
5. **Approve Production Go-Live:** Run `npm run prisma:deploy`, `npm run bootstrap:founder`, and `docker compose -f docker-compose.prod.yml up -d`.
