# ShopGen AI — Sustainable AI Cost Control Report (₹299/Month SaaS Tier)

**Date:** 2026-12-09

---

## 1. Cost Sustainability Architecture
To keep AI operations sustainable within ShopGen AI's **₹299/month INR** single-plan pricing:
1. **Per-Organization Token Tracking (`UsageRecord`)**: Every AI Business Advisor request logs real token usage (`promptTokens` + `completionTokens` when live LLM used; lightweight `120` token footprint in deterministic mode) and INR cost estimates (`estimatedCostInr`).
2. **Configurable Monthly Quota (`AI_MONTHLY_TOKEN_LIMIT`, default `150,000` tokens/month)**:
   - Tracked in real time via `GET /api/ai/usage`.
   - Configurable per organization by the Founder without adding extra paid tiers (`PATCH /api/founder/ai-usage/:organizationId/limit`).
   - **Graceful Degradation**: When an organization hits its monthly token budget, external paid LLM calls are automatically suppressed (`limitReached: true`, `fallbackReason: "monthly_token_limit_reached"`) while deterministic DB-verified answers and charts continue operating uninterrupted at zero incremental API cost!
3. **Model Complexity Routing**: Fast, lower-cost models (`AI_FAST_MODEL`) serve simple lookups (`PENDING_PAYMENTS`, `LOW_STOCK_REORDER`, `YESTERDAY_REVENUE`), reserving `AI_MODEL` for multi-period strategy/comparison/recommendation queries.
4. **Tenant-Isolated Response & Daily Summary Caching**:
   - Repeat Advisor queries within `90s` return cached verified responses cleanly (`cached: true`, zero extra LLM calls).
   - Daily Business Summaries are generated/cached per day per tenant (`AI_DAILY_SUMMARY_CACHE:*`) with Redis/BullMQ background scheduling.
5. **Rate Limiting**: `POST /api/ai/ask` and `POST /api/ai/ask/stream` enforce `@Throttle({ default: { limit: 30, ttl: 60000 } })`.
6. **Founder Cost Control Center (`/founder/dashboard` & `GET /api/founder/ai-usage`)**: Shows organization-by-organization token usage, INR costs, request volume, and inline token-limit adjustment controls.
