# ShopGen AI — Advanced AI Advisor & Analytics Test Report

**Date:** 2026-12-09

---

## 1. Automated Verification Summary

| Suite / Check | Scope & Mode | Result | Evidence |
| --- | --- | --- | --- |
| **TypeScript (`apps/api` & `apps/web`)** | `tsc --noEmit` across both workspaces | **PASS (0 errors)** | Executed after all AI, analytics, UI, and Founder changes |
| **API Production Build (`build:api`)** | `nest build` | **PASS** | Compiled cleanly |
| **Web Production Build (`build:web`)** | `next build` (`42/42` routes) | **PASS** | `/dashboard/advisor` & `/founder/dashboard` built + typed + linted cleanly |
| **Python AI Tests (`pytest`)** | `15/15` tests across OCR, EN/HI/Hinglish reply classifier, OpenAI/Gemini/Anthropic/fallback provider switching, token accounting, prompt injection filtering, and SSE `/ai/explain-advisor/stream` | **PASS (15/15)** | External LLM HTTP calls mocked via `httpx.AsyncClient` fake transport |
| **API Unit Tests (`jest --runInBand`)** | `14/14` suites (`64/64` tests), including [ai.service.spec.ts](file:///Users/sagarkumargupta/Downloads/practice/website/my%20app/shopgen-ai/apps/api/src/ai/ai.service.spec.ts) & [ai-analytics-summary.spec.ts](file:///Users/sagarkumargupta/Downloads/practice/website/my%20app/shopgen-ai/apps/api/src/ai/ai-analytics-summary.spec.ts) | **PASS (14/14 suites, 64/64 tests)** | Verified Inventory out-of-stock/overstock/thin-history caveat, Customer Intelligence, Daily Summary caching & RBAC redaction, monthly token quota cutoff, and cache isolation |
| **API E2E Suite (`jest-e2e.json`)** | Live PostgreSQL (`shopgen_app` RLS), Live Redis BullMQ, Live Python AI (`127.0.0.1:8000`) | **PASS (30/30 scenarios, 15.1s)** | Test 27 (real AI bridge + timeout fallback + RBAC) & **Test 30** (`/api/ai/analytics-overview`, `/api/ai/customer-intelligence`, `/api/ai/recommendations`, `/api/ai/daily-summary/generate`, `WEEKLY_MONTHLY_YEARLY_PROFIT` MoM comparison, cache hit, prompt injection filtering, `/api/ai/ask/stream` SSE output, `/api/founder/ai-usage`, and `/api/founder/ai-usage/:orgId/limit`) |

---

## 2. Mocked vs Verified Live Distinction
- **Real Local Integration Verified**: PostgreSQL deterministic profit/return/expense calculations, `InventoryService` alerts/velocity/store comparisons, `AiDailySummaryService` BullMQ & DB caching, prompt-injection stripping, RBAC `403` / cost redaction, live NestJS <-> Python FastAPI SSE streaming & deterministic fallback, `UsageRecord` metering, and Founder token-limit governance.
- **Mocked External Providers**: OpenAI/Gemini primary-to-fallback failover & real token parsing verified via local HTTP transport stubs in `pytest` & Test 27.
- **Blocked Pending External Keys**: Real live OpenAI / Gemini completions await user `AI_API_KEY` configuration in `.env`; Voice Web Speech API UI runtime was built in React & verified by `tsc`/`next build` (`0` errors) and requires interactive microphone hardware/browser testing by the user.
