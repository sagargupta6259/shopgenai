# ShopGen AI — API Security Report

- **Server-Side Secrets:** All API keys (`AI_API_KEY`, `RAZORPAY_KEY_SECRET`, `EMAIL_PROVIDER_KEY`, `WHATSAPP_APP_SECRET`, `STORAGE_SECRET_KEY`) remain strictly server-side; only `NEXT_PUBLIC_RAZORPAY_KEY_ID` and `NEXT_PUBLIC_API_URL` are exposed to the browser.
- **Tenant Credential Encryption:** Per-business OAuth/WhatsApp tokens are encrypted at rest using `TOKEN_ENCRYPTION_KEY`.
- **Webhook Verification:** Razorpay (`X-Razorpay-Signature`) and Meta WhatsApp (`X-Hub-Signature-256`) signatures are verified server-side with idempotent event processing.
- **Log Redaction:** `GlobalExceptionFilter` and `PrismaExceptionFilter` redact secrets and stack traces (`common/security.util.spec.ts` passed).
- **Git Hygiene:** `.env` is gitignored; `.env.example` contains only safe placeholders.
