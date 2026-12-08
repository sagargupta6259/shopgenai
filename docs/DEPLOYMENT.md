# ShopGen AI — Production Deployment Guide

## Architecture Overview
- **Frontend (`apps/web`)**: Next.js 15 + React + TypeScript + Tailwind CSS + Framer Motion + Recharts (port `3000`).
- **Backend (`apps/api`)**: NestJS + Prisma ORM + PostgreSQL (with RLS) + Argon2id + JWT HTTP-only cookies + Razorpay (port `4000`).
- **AI Microservice (`apps/ai-service`)**: Python FastAPI for invoice OCR, reply classification, ad copy generation, and business advisor explanations (port `8000`).

## Production Checklist
1. Copy root `.env.example` to `apps/api/.env` (and `.env` as needed) and set strong random values for `JWT_SECRET`, `JWT_REFRESH_SECRET`, and 32-byte hex `TOKEN_ENCRYPTION_KEY`.
2. Set `COOKIE_SECURE="true"` behind HTTPS/TLS and `NODE_ENV="production"`.
3. Configure PostgreSQL and apply versioned Prisma migrations + Row-Level Security (RLS):
   ```bash
   npm run prisma:generate
   npm run prisma:deploy
   psql "$DATABASE_URL" -f apps/api/prisma/rls.sql
   ```
   > See the root [DEPLOYMENT.md](../DEPLOYMENT.md) for the complete production environment matrix, backup/recovery steps, and security verification commands.
4. Bootstrap the Founder account using `FOUNDER_EMAIL` and `FOUNDER_PASSWORD`.
5. Configure Razorpay keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) and register `/api/webhooks/razorpay` in Razorpay Dashboard.
6. Configure optional third-party integrations cleanly when moving from pilot mode to full production:
   - AI LLM: `AI_API_KEY`, `AI_MODEL`, `AI_SERVICE_URL`
   - Email: `EMAIL_PROVIDER_KEY`, `EMAIL_FROM`
   - Meta WhatsApp Cloud API: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG`, and subscribe `/api/webhooks/whatsapp` in Meta Developers Console.
   - Persist `apps/api/uploads` on durable volume storage (or wire S3 SDK client with `STORAGE_*`).
7. Build and start:
   ```bash
   npm run build:api
   npm run build:web
   npm --workspace=apps/api run start
   npm --workspace=apps/web run start
   ```
