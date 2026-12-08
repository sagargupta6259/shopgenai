# Founder Super Admin Secure Setup Guide

The ShopGen AI Founder Super Admin account (`FOUNDER_SUPER_ADMIN`) is strictly separated from customer accounts and cannot be registered through `/register`.

## 1. Prerequisites
- PostgreSQL running and migrated (`npx --workspace=apps/api prisma db push`)
- Row-Level Security applied (`psql -d shopgen_ai -f apps/api/prisma/rls.sql`)

## 2. Bootstrap the Initial Founder Account
Never hardcode credentials or commit `.env` to GitHub. Run the bootstrap script with environment variables:

```bash
FOUNDER_EMAIL="your-founder@domain.com" \
FOUNDER_PASSWORD="StrongFounderPassword!123" \
FOUNDER_NAME="Your Name" \
npm run bootstrap:founder
```

If `FOUNDER_EMAIL` or `FOUNDER_PASSWORD` are omitted, the script refuses to create any default account and displays setup instructions instead.

## 3. Sign In
1. Navigate to `/founder/login` (separate from `/login`).
2. Enter your Founder email and password.
3. Recommended: Enable TOTP Two-Factor Authentication via `POST /api/auth/2fa/setup` and `POST /api/auth/2fa/enable`.

## 4. Founder Privileges & Isolation
- Permanent free access to the Founder Control Plane (`/founder/dashboard`, `/founder/users`, `/founder/subscriptions`, `/founder/revenue`, `/founder/settings`).
- Never subject to ₹600/month billing or 10-day free trial expiry.
- Normal customers attempting to call `/api/founder/*` receive `403 Forbidden`.
- All sensitive Founder actions (suspending/activating users, extending trials, granting/revoking subscriptions, issuing refunds) are recorded in `audit_logs`.
