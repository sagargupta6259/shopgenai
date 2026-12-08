# ShopGen AI — Local Setup & Development Guide

## Prerequisites
- Node.js 20+ & npm 10+
- PostgreSQL 16+ running locally (`shopgen_ai` database created)
- Python 3.11+ with virtualenv for `apps/ai-service`
- Optional: Redis 7+ and S3/MinIO (`docker-compose.yml` included)

## 1. Environment Setup
1. Copy `.env.example` to `.env` (and configure `apps/api/.env` for API workspace runtime):
   - Set `DATABASE_URL`, strong random `JWT_SECRET`, `JWT_REFRESH_SECRET`, and 64-hex-char `TOKEN_ENCRYPTION_KEY`.
   - Keep external provider keys empty unless testing live integrations (`RAZORPAY_*`, `WHATSAPP_*`, `AI_API_KEY`, `EMAIL_PROVIDER_KEY`, `STORAGE_*`).
2. Install workspace dependencies from repository root:
   ```bash
   npm install
   ```

## 2. Database Schema & Row-Level Security (RLS)
```bash
npx --workspace=apps/api prisma db push
npx --workspace=apps/api prisma generate
psql -d shopgen_ai -f apps/api/prisma/rls.sql
```

## 3. Bootstrap Founder Super Admin
See [docs/FOUNDER_SETUP.md](docs/FOUNDER_SETUP.md):
```bash
FOUNDER_EMAIL="your-founder@domain.com" \
FOUNDER_PASSWORD="StrongFounderPassword!123" \
FOUNDER_NAME="Founder Name" \
npm run bootstrap:founder
```

## 4. Python AI Microservice (`apps/ai-service`)
```bash
cd apps/ai-service
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn main:app --host 127.0.0.1 --port 8000
```

## 5. Run Backend API & Frontend Web
- API (`http://localhost:4000/api`):
  ```bash
  npm run dev:api
  ```
- Frontend (`http://localhost:3000`):
  ```bash
  npm run dev:web
  ```

## 6. Run Tests & Builds
```bash
npm --workspace=apps/api run test
npm --workspace=apps/api run test:e2e
npm run build:api
npm run build:web
```

## 7. Local Database Backup & Disposable Restore Verification
Automated off-host / scheduled cron backups are **not** active in local development. Use these safe local PostgreSQL (`pg_dump` / `pg_restore`) scripts before schema changes:

- **Create compressed backup + SHA-256 checksum** (reads `DATABASE_URL` silently without printing credentials, writes under gitignored `.backups/postgres/`):
  ```bash
  npm run db:backup
  ```
- **Verify restore into an isolated disposable database** (never touches `shopgen_ai`; creates a temporary `shopgen_ai_restore_test_*` DB, restores the dump, applies `apps/api/prisma/rls.sql`, asserts table row counts match, and drops only the temporary DB):
  ```bash
  npm run db:restore:verify
  ```
