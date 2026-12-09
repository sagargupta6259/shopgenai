# Advertising Test & Verification Report — ShopGen AI

**Report Date:** 2026-12-09  
**Test Types Clearly Distinguished:** Local unit tests, mocked provider tests, and live local integration E2E tests (no real money spent and no live Meta/Google ads published).

## 1. Automated Verification Results
| Check | Scope | Result | Environment / Mode |
| --- | --- | --- | --- |
| `npm --workspace=apps/api exec tsc -- --noEmit` | NestJS backend TypeScript strict check | **PASS (0 errors)** | Local workspace |
| `npm --workspace=apps/web exec tsc -- --noEmit` | Next.js frontend TypeScript strict check | **PASS (0 errors)** | Local workspace |
| `npm run build:api` | Production NestJS compilation | **PASS** | Local workspace |
| `npm run build:web` | Next.js production build & lint (`42/42` routes including `/dashboard/advertising` & `/founder/dashboard`) | **PASS** | Local workspace |
| `cd apps/ai-service && .venv/bin/pytest -v` | **18/18 passed** (includes 3 new tests in `tests/test_ads_generator.py`: EN/HI/Hinglish copy, zero fake discounts, mocked LLM sanitization, `1080x1080` / `1080x1920` / `1200x628` poster dimensions + uploaded photo preservation) | **PASS (18/18)** | Deterministic fallback + mocked LLM unit test |
| `npm --workspace=apps/api test` | **15/15 suites, 70/70 tests passed** (includes new `src/ads/ads.service.spec.ts`: OAuth HMAC state & tamper detection, budget cap + re-approval reset, RBAC approval block, duplicate idempotency block, CTR/CPC/ROAS math, monthly quota limit) | **PASS (70/70)** | Mocked Prisma/fetch unit tests |
| `npm --workspace=apps/api run test:e2e` | **31/31 E2E scenarios passed in 14.4s** (Scenario 31 verifies live NestJS -> Python `:8000` `/ai/generate-ads` & `/ai/generate-creative-image`, `TEMPLATE_RENDERER` honesty, account connect/sync/disconnect, cross-tenant `404`, `STAFF` `403`, budget cap `400`, budget-increase re-approval reset, duplicate publish idempotency, manual export pack, seeded `AdMetric` analytics, recommendations, automation alert scan, and `/api/founder/ads-monitoring`) | **PASS (31/31)** | Live local PostgreSQL 16 (`shopgen_app` RLS role) + Redis BullMQ + live Python AI (`:8000`) |

## 2. Live External API Status (Honest Reporting)
- **Live Meta Marketing API / Live Google Ads API / OpenAI Images API**: **Not live-tested** in this environment because external OAuth credentials (`META_APP_ID`, `META_APP_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN`, `AI_IMAGE_API_KEY`) are not configured and live Meta/Google App Reviews are pending.
- Local manual export packs, owner approval flows, deterministic fallback copy, and SVG poster templates work 100% locally without external tokens.
