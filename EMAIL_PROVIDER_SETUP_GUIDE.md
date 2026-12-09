# Email Provider & Authentication Setup Guide — ShopGen AI

**Last Updated:** 2026-12-09  
*(Environment variable names only — never commit real API keys or SMTP passwords.)*

## Option A: Resend (Recommended HTTP API)
1. Create a Resend account (`resend.com`), add your domain (e.g. `shopgenai.in`), and verify SPF, DKIM, and DMARC DNS records.
2. Create a sending API key (`re_...`).
3. Add to `apps/api/.env`:
   - `EMAIL_PROVIDER=resend`
   - `EMAIL_PROVIDER_KEY=<your-resend-key>`
   - `EMAIL_FROM=no-reply@yourverifieddomain.com`
   - `EMAIL_FROM_NAME=ShopGen AI`
   - `EMAIL_WEBHOOK_SECRET=<optional-webhook-signing-secret>`
4. Configure Resend webhook endpoint pointing to:
   - `POST https://<your-api-domain>/api/email/webhooks/resend` subscribing to `email.delivered`, `email.bounced`, `email.complained`.

## Option B: Brevo HTTP API
1. Verify your domain/sender in Brevo (`brevo.com`).
2. Add to `apps/api/.env`:
   - `EMAIL_PROVIDER=brevo`
   - `EMAIL_PROVIDER_KEY=<your-brevo-v3-api-key>`
   - `EMAIL_FROM=no-reply@yourverifieddomain.com`
   - `EMAIL_FROM_NAME=ShopGen AI`
3. Webhook URL: `POST https://<your-api-domain>/api/email/webhooks/brevo`.

## Option C: Amazon SES / Custom Domain SMTP
1. Verify your domain/identity in AWS SES (or your SMTP host) and create SMTP credentials.
2. Add to `apps/api/.env`:
   - `SMTP_HOST=email-smtp.ap-south-1.amazonaws.com`
   - `SMTP_PORT=587`
   - `SMTP_SECURE=false`
   - `SMTP_USER=<your-smtp-username>`
   - `SMTP_PASS=<your-smtp-password>`
   - `EMAIL_FROM=no-reply@yourverifieddomain.com`
   - `EMAIL_FROM_NAME=ShopGen AI`

## Verification After Setup
1. Restart API (`npm run dev`).
2. Check `GET /api/email/status` or `Founder Command Center -> Settings` to confirm `Connected` status.
3. Click **Send Test Email** on `/dashboard/settings` and inspect `Email Delivery Logs` for `SENT` -> `DELIVERED`.
