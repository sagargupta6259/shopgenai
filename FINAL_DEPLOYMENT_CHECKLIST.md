# ShopGen AI — Final Cloud Deployment Checklist

- [x] Multi-stage production `Dockerfile`s created for `apps/api`, `apps/web`, and `apps/ai-service`.
- [x] `docker-compose.prod.yml` configured with internal-only DB/Redis/AI network, healthchecks, non-root users, and resource limits.
- [x] `deploy/nginx/shopgen.conf` configured for HTTPS, TLS 1.2/1.3, HSTS, SSE streaming, and Certbot ACME renewal.
- [x] `.github/workflows/ci-cd.yml` configured with secret scan, tests, builds, Docker validation, staging deploy, and manual-approval production gate.
- [x] Git history & tracked files scanned cleanly for leaked `.env` / secrets.
- [ ] Provision AWS EC2 (`ap-south-1`), Security Group (`80`, `443`, restricted `22`), and private S3 bucket.
- [ ] Point DNS (`example.com`, `app.example.com`, `api.example.com`) and issue Let's Encrypt SSL certificates.
- [ ] Populate production `.env` secrets (`JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `RAZORPAY_*`, `WHATSAPP_*`, `EMAIL_*`, `AI_API_KEY`, `STORAGE_*`).
- [ ] Run `prisma:deploy`, `rls.sql`, `runtime-role.sql`, and `bootstrap:founder` on the cloud PostgreSQL instance.
