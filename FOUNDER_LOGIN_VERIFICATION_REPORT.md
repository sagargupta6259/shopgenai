# ShopGen AI — Founder Login Verification Report

**Date:** 2026-12-09  
**Founder Login URL:** `http://localhost:3000/founder/login`  
**Founder Dashboard URL:** `http://localhost:3000/founder/dashboard`

## 1. Actual Root Cause
- `FOUNDER_EMAIL` (line 18) and `FOUNDER_PASSWORD` (line 19) in `.env` are currently empty (`""`).
- Running `npm run bootstrap:founder` confirmed:
  - Single subscription plan `"ShopGen AI All Access"` (`₹299/month`, `10-day free trial`) is ensured in PostgreSQL.
  - For security, no default Founder account or password was created because `FOUNDER_EMAIL` and `FOUNDER_PASSWORD` are missing.

## 2. How to Complete Setup (Manual Founder Action)
1. Open [.env](file:///Users/sagarkumargupta/Downloads/practice/website/my%20app/shopgen-ai/.env#L18-L20) and fill in:
   - Line 18: `FOUNDER_EMAIL="your-founder-email@domain.com"`
   - Line 19: `FOUNDER_PASSWORD="YourStrongPassword!123"`
2. Run the bootstrap command to create your Founder Super Admin account in PostgreSQL:
   ```bash
   set -a && source .env && set +a && npm run bootstrap:founder
   ```
3. Log in at `http://localhost:3000/founder/login` (you will be redirected to `http://localhost:3000/founder/dashboard` with lifetime free access and no ₹299 subscription requirement).
