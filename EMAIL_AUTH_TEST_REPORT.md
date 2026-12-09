# Email, OTP & Authentication Test Report

**Report Date:** 2026-12-09  
**Honesty Note:** Local integration, mocked HTTP/SMTP transport, database constraint, and security E2E tests are verified directly below. Live third-party inbox delivery is not claimed because `EMAIL_PROVIDER_KEY`/`SMTP_HOST` and `EMAIL_FROM` are not configured in local `.env`.

## 1. Automated Test Results
| Check | Scope | Result | Environment / Notes |
| --- | --- | --- | --- |
| `npm --workspace=apps/api exec tsc -- --noEmit` | Backend TypeScript strict check | **PASS (0 errors)** | Local workspace |
| `npm --workspace=apps/web exec tsc -- --noEmit` | Frontend TypeScript strict check (`register`, `verify-email`, `forgot-password`, `reset-password`, `settings`, `founder/settings`) | **PASS (0 errors)** | Local workspace |
| `npm run build:api` & `npm run build:web` | Production builds & Next.js lint (`42/42` routes) | **PASS** | Local workspace |
| `npm --workspace=apps/api test` | **16/16 suites, 77/77 tests passed** (includes new [`email.service.spec.ts`](file:///Users/sagarkumargupta/Downloads/practice/website/my%20app/shopgen-ai/apps/api/src/email/email.service.spec.ts) & expanded [`auth.service.spec.ts`](file:///Users/sagarkumargupta/Downloads/practice/website/my%20app/shopgen-ai/apps/api/src/auth/auth.service.spec.ts)) | **PASS (77/77)** | Mocked Resend/SMTP, HMAC webhooks, bounce suppression, XSS template escaping, 6-digit OTP hash, disposable domain block & 60s resend cooldown |
| `npm --workspace=apps/api run test:e2e` | **32/32 E2E scenarios passed in 14.4s** (Scenario #32 exercises live NestJS + PostgreSQL `shopgen_app` RLS + Redis: weak password `400`, disposable email `400`, 6-digit OTP without secret leakage, `429` 60s resend cooldown, 5-attempt brute-force lockout `429`, trial activation, org email domain settings, email delivery logs, password reset OTP + mismatch `400`, immediate `401` JWT access token revocation after password change, Resend webhook delivery update, and `GET /api/founder/email-logs`) | **PASS (32/32)** | Live PostgreSQL 16 + Redis BullMQ + live Python AI (`:8000`) |

## 2. Live External Email Provider Status
- **Not live-tested**: Requires configuring a verified domain and `EMAIL_FROM` + `EMAIL_PROVIDER_KEY` (Resend/Brevo) or `SMTP_*` (AWS SES / SMTP) as documented in [`EMAIL_PROVIDER_SETUP_GUIDE.md`](file:///Users/sagarkumargupta/Downloads/practice/website/my%20app/shopgen-ai/EMAIL_PROVIDER_SETUP_GUIDE.md).
