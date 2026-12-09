# ShopGen AI — Final Launch Checklist

- [x] **Single Pricing Rule:** ₹299/month (`29900` paise), 10-day free trial, Founder Super Admin free lifetime access verified across UI, API, DB, and `.env.example`.
- [x] **Database & RLS:** `8/8` Prisma migrations deployed, `32` RLS-forced tables active under `shopgen_app` (`NOSUPERUSER NOBYPASSRLS`), `17` composite indexes added.
- [x] **Backup & Restore:** `npm run db:backup` and isolated `npm run db:restore:verify` passed with exact row parity (`36,29,30,37,15,6408`).
- [x] **Automated Tests:** API Unit (`78/78`), API E2E (`33/33`), Python AI (`18/18`), TypeScript (`0` errors), Production Builds (`nest build` + `next build` `42/42` routes), `npm run start` verified.
- [ ] **Provision Production Secrets:** Populate `JWT_SECRET`, `JWT_REFRESH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `OAUTH_STATE_SECRET`, `COOKIE_SECURE="true"`, `CORS_ORIGIN` in staging/production secret manager.
- [ ] **Provision External Providers:** Add live/sandbox keys for Razorpay (`RAZORPAY_*`), Email (`EMAIL_*` / `SMTP_*`), LLM (`AI_API_KEY`), WhatsApp (`WHATSAPP_*`), Meta/Google Ads, and S3 (`STORAGE_*`).
- [ ] **Configure Webhooks & HTTPS:** Point Razorpay, Meta WhatsApp, and Email provider webhooks to HTTPS endpoints.
- [ ] **Run `bootstrap:founder` & Enable 2FA:** Create Founder Super Admin via `npm --workspace=apps/api run bootstrap:founder` and enable TOTP 2FA.


---

## Private Beta Sign-Off
- **Overall Status:** `READY FOR PRIVATE BETA`
- **Completed:** Bilingual Onboarding (`/dashboard/onboarding`), Support & Beta Feedback (`SupportModule` + `/dashboard/support`), SEO (`sitemap.ts`, `robots.ts`), Draft Legal Pages (`/refund-policy`, `/subscription-policy`, `/cookies`, `/acceptable-use`, `/data-deletion`), and all 12 launch-readiness reports.
- **Pending Manual Founder Actions:** See `FOUNDER_MANUAL_SETUP_GUIDE.md` and `REMAINING_TASKS.md` for domain/SSL, AWS provisioning, live Razorpay/Email/AI/Meta/Google credentials, and legal review.
