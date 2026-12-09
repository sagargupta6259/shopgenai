# ShopGen AI — Complete Project Startup Guide

## 1. Prerequisites
- Node.js 20+ & npm
- Python 3.11+ (with `apps/ai-service/.venv`)
- PostgreSQL 15+ & Redis 7+ (or Docker)

## 2. Environment Setup
1. Copy `.env.example` to `.env` and configure `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, and optional external API keys.
2. Install dependencies:
   ```bash
   npm install
   ```

## 3. Database Migrations & Founder Bootstrap
```bash
npm run prisma:generate
npm run prisma:migrate
npm run bootstrap:founder
```

## 4. Single-Command Local Startup
Start **Frontend (`:3000`)**, **Backend (`:3001`)**, and **Python AI Service (`:8000`)** together:
```bash
npm run dev
```
Or start production bundles:
```bash
npm run build
npm run start
```

## 5. Individual Service Commands
- **API:** `npm run dev:api`
- **Web:** `npm run dev:web`
- **AI Service:** `npm run dev:ai`
- **Tests:** `npm run test:api` and `npm run test:ai`
- **DB Backup:** `npm run db:backup`
