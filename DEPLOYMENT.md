# ShopGen AI — Production Deployment & Operations Guide

> **Safety Notice:** Never commit `.env` or `.env.*` files containing live credentials, never print production secrets in CI logs, and never deploy or modify public DNS without explicit owner sign-off.

---

## 1. Architecture & Process Topology

ShopGen AI runs as three cooperative services backed by PostgreSQL (and optional Redis/S3):
1. **Frontend Web (`apps/web`)**: Next.js `15.2.3` (`next start -p 3000`) proxying `/api/*` via `BACKEND_INTERNAL_URL` (default `http://127.0.0.1:4000`).
2. **Backend API (`apps/api`)**: NestJS `11.0.1` (`node dist/src/main`, listens on `PORT`, default `4000`) with `/api` global prefix, JWT + HTTP-only cookies, Argon2id, Razorpay SDK, and Meta WhatsApp webhooks.
3. **AI Microservice (`apps/ai-service`)**: Python FastAPI (`uvicorn main:app --host 127.0.0.1 --port 8000`) handling invoice OCR extraction, draft ad creative generation, and advisor metric explanations (with automatic deterministic fallback if `AI_API_KEY` or the Python service is unreachable).
4. **PostgreSQL 16+**: Stores multi-tenant data with Prisma ORM (`apps/api/prisma/schema.prisma`) and Row-Level Security (`apps/api/prisma/rls.sql`).

---

## 2. Production Build Commands

Run from repository root using Node.js 20+ and npm 10+:

```bash
# 1. Clean install of workspace dependencies
npm ci

# 2. Generate Prisma Client for NestJS API
npm run prisma:generate

# 3. TypeScript verification
npx --workspace=apps/api tsc --noEmit
npx --workspace=apps/web tsc --noEmit

# 4. Production builds
npm run build:api
npm run build:web
```

### Python AI Service (`apps/ai-service`)
```bash
cd apps/ai-service
python3 -m venv .venv
.venv/bin/pip install --no-cache-dir -r requirements.txt
```

### Production Process Startup Commands
- **API (`apps/api`)**: `NODE_ENV=production node apps/api/dist/src/main`
- **Web (`apps/web`)**: `NODE_ENV=production npm --workspace=apps/web run start`
- **AI Microservice (`apps/ai-service`)**: `apps/ai-service/.venv/bin/uvicorn main:app --host 127.0.0.1 --port 8000 --workers 2`

---

## 3. Database Provisioning, Migrations & Founder Bootstrap

1. Provision a PostgreSQL 16+ database (with automated daily snapshots enabled) and set `DATABASE_URL`:
   ```env
   DATABASE_URL="postgresql://<db_user>:<strong_password>@<db_host>:5432/shopgen_ai?sslmode=require"
   ```
2. Apply Prisma schema migrations using the baseline migration under `apps/api/prisma/migrations`:
   ```bash
   npm run prisma:deploy
   ```
   *(If upgrading a legacy database originally synced via `prisma db push` without `_prisma_migrations`, mark the baseline once first: `npx --workspace=apps/api prisma migrate resolve --applied 20261204000000_init`.)*
3. Enable PostgreSQL Row-Level Security policies across all 31 tenant tables:
   ```bash
   psql "$DATABASE_URL" -f apps/api/prisma/rls.sql
   ```
4. Bootstrap the isolated **Founder Super Admin** account (public founder registration does not exist, and credentials are never hardcoded):
   ```bash
   FOUNDER_EMAIL="founder@yourdomain.com" \
   FOUNDER_PASSWORD="<strong-unique-password>" \
   FOUNDER_NAME="Founder Name" \
   npm run bootstrap:founder
   ```
   Verify `GET /api/auth/founder/status` returns `{"initialized":true}`.

---

## 4. Environment Variables & Secret Generation

Generate fresh cryptographic secrets on the target host or secret manager (never reuse development values):

```bash
# 64-hex-char random secrets for JWT & AES-256-GCM encryption
openssl rand -hex 32   # -> JWT_SECRET
openssl rand -hex 32   # -> JWT_REFRESH_SECRET
openssl rand -hex 32   # -> TOKEN_ENCRYPTION_KEY (mandatory when NODE_ENV=production)
openssl rand -hex 24   # -> WHATSAPP_WEBHOOK_VERIFY_TOKEN
```

### Required Production Variables (`apps/api/.env` + Web Host Environment)
| Variable | Purpose | Production Requirement |
|---|---|---|
| `NODE_ENV` | Runtime mode | Set to `production` (enforces `TOKEN_ENCRYPTION_KEY` & disables dev localhost CORS wildcards) |
| `DATABASE_URL` | PostgreSQL connection string | Managed Postgres TLS URI (`?sslmode=require`) |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | Auth signing keys | Distinct 64-char random strings |
| `TOKEN_ENCRYPTION_KEY` | AES-256-GCM secret wrapper (2FA, ad tokens) | **Mandatory** 64-hex-char key in production |
| `COOKIE_SECURE` | HTTP-only auth cookie `Secure` flag | Set to `"true"` behind HTTPS |
| `CORS_ORIGIN` | Allowed frontend origins + CSRF Origin check | Comma-separated exact origins, e.g. `https://app.shopgenai.in` |
| `NEXT_PUBLIC_API_URL` | Frontend API URL (or `/api` with rewrite) | `https://app.shopgenai.in/api` or `https://api.shopgenai.in/api` |
| `BACKEND_INTERNAL_URL` | Next.js `/api/*` rewrite destination | Internal API URL (e.g. `http://127.0.0.1:4000`) |
| `NEXT_PUBLIC_DEMO_MODE` | Demo banner flag | Must remain `"false"` in production |
| `AI_SERVICE_URL` | Python microservice base URL | Internal URL, e.g. `http://127.0.0.1:8000` |

---

## 5. HTTPS, Cookies, CORS & CSRF Configuration

- Terminate TLS 1.2/1.3 at your reverse proxy (Nginx, Caddy, Cloudflare, or ALB) and redirect all HTTP traffic to HTTPS.
- Ensure proxy forwards `X-Forwarded-Proto`, `X-Forwarded-For`, and preserves raw request bodies for webhook HMAC verification (`/api/webhooks/razorpay`, `/api/webhooks/whatsapp`).
- Set `COOKIE_SECURE="true"` so `shopgen_access_token` and `shopgen_refresh_token` cookies carry `HttpOnly; SameSite=Lax; Secure`.
- Set `CORS_ORIGIN` to exact production domain(s) (no `*`). When `NODE_ENV=production`, `isOriginAllowed()` (`apps/api/src/common/origin-guard.util.ts`) strictly allows only `CORS_ORIGIN` entries and `createCsrfOriginMiddleware()` rejects disallowed `Origin` headers on `POST`/`PUT`/`PATCH`/`DELETE` requests (`403`), exempting cryptographically signed `/api/webhooks/*` routes.

---

## 6. External Service Configuration

| Service | Required Environment Variables | Unconfigured Behavior |
|---|---|---|
| **Razorpay (₹299/mo & Dynamic UPI QR)** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Billing checkout returns `503` cleanly without fabricating payments. Configure webhook URL `https://<api-domain>/api/webhooks/razorpay` for `payment.captured` and `qr_code.credited`. |
| **Meta WhatsApp Cloud API** | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG` | Operates in `configuration-pending` mode (`CONFIGURATION_PENDING` audit trail, zero external sends). Webhook callback URL: `https://<api-domain>/api/webhooks/whatsapp`. |
| **AI Advisor & Ad Studio** | `AI_SERVICE_URL`, optional `AI_API_KEY`, `AI_MODEL` | Runs in `deterministic-fallback` mode using DB-verified financials; all external AI calls enforce short timeouts (`2.5s–3s`) so API workers stay responsive. |
| **Transactional Email** | `EMAIL_PROVIDER_KEY`, `EMAIL_FROM` | Returns test verification/reset tokens in non-live mode until an SMTP/API provider key is configured and sender DNS (SPF/DKIM) is verified. |
| **File & Invoice Storage** | `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` | Uses authenticated local private disk (`apps/api/uploads`) behind `/api/files/:folder/:filename` (`UploadedFile` org ownership check). Mount persistent shared volume for `apps/api/uploads` or wire S3 SDK client before scaling multiple stateless API containers. |

Verify configured vs pending states anytime via authenticated `GET /api/health/integrations` or **Dashboard → Settings**.

---

## 7. Health Checks, Logging & Safe Error Reporting

- **Liveness / Readiness Probe**: `GET /api/health` runs a live PostgreSQL query (`SELECT 1`). Returns `200 {"status":"ok","database":"connected",...}` when healthy or `503 Service Unavailable` if PostgreSQL cannot be reached.
- **AI Microservice Probe**: `GET http://127.0.0.1:8000/health` returns `{"status":"ok","llmConfigured":...,"mode":...}`.
- **Error Hygiene & Audit Logs**: Validation errors return structured `4xx` messages; stack traces and secret tokens are never returned to clients. Sensitive tenant, billing, and Founder Super Admin actions are written to `audit_logs`.

---

## 8. Database Backup & Restore Procedure

### Automated Logical Backup (`pg_dump`)
```bash
# Compressed custom-format backup with timestamp
BACKUP_FILE="shopgen_ai_$(date +%Y%m%d_%H%M%S).dump"
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" -f "$BACKUP_FILE"
```
*(Encrypt and copy `$BACKUP_FILE` plus the `apps/api/uploads` private directory to off-host backup storage daily, testing restore drills monthly on a staging database.)*

### Restore Procedure (`pg_restore`)
```bash
# 1. Stop API writers cleanly before restoring
# 2. Restore into target database
pg_restore --clean --if-exists --no-owner --no-privileges -d "$DATABASE_URL" "$BACKUP_FILE"

# 3. Verify RLS policies and schema state
psql "$DATABASE_URL" -f apps/api/prisma/rls.sql
npm run prisma:deploy
```

---

## 9. Deployment & Rollback Runbook

### Standard Zero-Downtime Release
1. Take a pre-deploy database snapshot (`pg_dump`).
2. Pull verified release commit/tag and install dependencies (`npm ci`).
3. Run schema migration (`npm run prisma:deploy`) and verify `npx --workspace=apps/api prisma migrate status`.
4. Build API and Web (`npm run build:api && npm run build:web`).
5. Reload AI service (`uvicorn`), API (`node apps/api/dist/main`), and Web (`next start`) behind reverse proxy health checks.
6. Smoke-check `GET /api/health` (`200`), `GET /api/billing/plan` (`600 INR`), `GET /api/auth/founder/status`, and Web `/login`.

### Rollback Procedure
1. Switch traffic / restart previous artifact tag (`apps/api/dist` and `apps/web/.next` from the prior build).
2. Check database compatibility: backward-compatible additive migrations work with prior code; if a breaking schema change was introduced, restore the pre-deploy `pg_dump` snapshot before starting the older API build.
3. Re-verify `GET /api/health` (`200`), customer login, and `/dashboard`.
