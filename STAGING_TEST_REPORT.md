# ShopGen AI — Staging & Deployment Verification Report

**Date:** 2026-12-09 (IST)

---

## 1. Verified Local Staging Checks
- **TypeScript (`tsc --noEmit`):** 0 errors (`apps/api` & `apps/web`).
- **API Unit Tests:** `16/16` suites, `78/78` passed.
- **Python AI Tests:** `18/18` passed (`pytest`).
- **Full E2E Suite:** `33/33` passed against live PostgreSQL (`shopgen_app` RLS), Redis, and Python AI (`:8000`).
- **Secret Scan:** `git grep` + `git log --all` confirmed zero `.env` files or live keys in Git history.
- **Isolated DB Backup & Restore:** `npm run db:backup` + `npm run db:restore:verify` passed (`36,29,30,37,15,6408` row parity, `32` RLS tables).

## 2. Blocked / Pending Cloud & External Checks
- **Docker Local Build:** Not executed locally (`docker` CLI not installed on host); validated via `.github/workflows/ci-cd.yml`.
- **Live AWS / Domain / HTTPS / External APIs:** Pending Founder AWS account, domain ownership, and live Razorpay/Meta/Google/Email/LLM credentials.
