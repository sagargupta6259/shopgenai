# Production Transactional Email Service Report — ShopGen AI

**Report Date:** 2026-12-09  
**Module:** `apps/api/src/email/` (`EmailModule`, `EmailService`, `EmailController`, `email-templates.ts`)  
**Migration:** `apps/api/prisma/migrations/20261209120500_email_otp_auth_notifications/migration.sql`

## 1. Multi-Provider Transactional Email Transport
- **Resend HTTP API** (`EMAIL_PROVIDER=resend` or `EMAIL_PROVIDER_KEY=re_*`): Sends via `https://api.resend.com/emails` with verified sender, reply-to, HTML + plain-text fallback, and message ID tracking.
- **Brevo HTTP API v3** (`EMAIL_PROVIDER=brevo`): Sends via `https://api.brevo.com/v3/smtp/email` with sender name, reply-to, HTML + text payload.
- **SMTP Transport (`nodemailer`)** (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`): Compatible with Amazon SES SMTP, Brevo SMTP, Zoho, Gmail App Passwords, and custom business domain SMTP servers.
- **Honest Unconfigured Mode**: When no email credentials or `EMAIL_FROM` are present, never returns `sent: true`; logs `CONFIG_PENDING` in `email_delivery_logs` and reports `{ sent: false, status: 'CONFIG_PENDING', provider: 'unconfigured' }`.

## 2. Features Implemented
- **Verified Sender & Custom Business Domain Settings**: `GET/PATCH /api/email/domain-settings` lets authorized `BUSINESS_OWNER` / `BUSINESS_ADMIN` users configure organization `customFromName`, `replyTo`, and `customDomain` stored safely per org (`EMAIL_DOMAIN:<orgId>`).
- **XSS-Escaped HTML Templates + Plain-Text Fallback**: Branded templates in `apps/api/src/email/email-templates.ts` for Verification OTP, Welcome + 10-Day Trial Activated, Password Reset OTP + Link, Password Changed Confirmation, and generic billing/trial/recovery alerts.
- **Persistent Delivery Logs (`EmailDeliveryLog`)**: Tracks `organizationId`, `userId`, `recipientEmail`, `senderEmail`, `replyTo`, `provider`, `template`, `subject`, `status` (`QUEUED`, `SENT`, `DELIVERED`, `BOUNCED`, `COMPLAINED`, `FAILED`, `CONFIG_PENDING`, `SUPPRESSED_BOUNCED`), `providerMessageId`, `attempts`, `lastError`, `bounceReason`, and timestamps.
- **BullMQ Delivery Queue & Exponential Backoff**: `email-delivery` queue (`QueueService`) retries failed sends up to 3 times (`4000ms` backoff), with synchronous fallback if Redis is disabled.
- **Bounce & Delivery Webhook + Suppression**: `POST /api/email/webhooks/:provider` verifies HMAC signatures (`EMAIL_WEBHOOK_SECRET` / `RESEND_WEBHOOK_SECRET`), records `DELIVERED`, `BOUNCED`, and `COMPLAINED` statuses, and automatically suppresses future emails to hard-bounced recipients.
- **Admin & Founder Visibility**: `GET /api/email/logs` (tenant-scoped) and `GET /api/founder/email-logs` (Founder monitor with status counts + search filter).

## 3. Modified & Added Files
- `apps/api/prisma/schema.prisma` & `apps/api/prisma/runtime-role.sql`
- `apps/api/prisma/migrations/20261209120500_email_otp_auth_notifications/migration.sql`
- `apps/api/src/email/email-templates.ts`
- `apps/api/src/email/email.service.ts`
- `apps/api/src/email/email.controller.ts`
- `apps/api/src/email/email.module.ts`
- `apps/api/src/email/email.service.spec.ts`
- `apps/api/src/integrations/integrations.service.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/founder/founder.service.ts` & `apps/api/src/founder/founder.controller.ts`
- `apps/web/src/app/dashboard/settings/page.tsx` & `apps/web/src/app/founder/settings/page.tsx`
