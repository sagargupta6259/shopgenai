# ShopGen AI — API Cost Monitoring Report

**Subscription Plan:** ₹299/month INR (`29900` paise) · **Free Trial:** 10 days

## Cost Controls Implemented
- **AI Token & Request Caps:** `AI_MONTHLY_TOKEN_LIMIT`, `AI_ADS_MONTHLY_LIMIT`, `AI_IMAGE_MONTHLY_LIMIT` enforced per business.
- **Deterministic Backend Math:** Profit, COGS, and inventory calculations run in NestJS/PostgreSQL rather than LLM tokens.
- **Tenant-Isolated Caching:** Redis caches AI daily summaries and repeated queries per `organizationId`.
- **Rate Limiting:** `@Throttle` guards protect auth, AI, and webhook endpoints.
- **Ad Spend Isolation:** Customer advertising spend is billed directly to the business owner's Meta/Google Ads account, never to ShopGen AI.
