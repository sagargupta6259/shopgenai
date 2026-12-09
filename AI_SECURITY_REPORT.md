# ShopGen AI — AI Security & Tenant Isolation Report

**Date:** 2026-12-09

---

## 1. Prompt Injection & Data Sanitization
- Both NestJS (`AiService.sanitizeUntrusted`) and Python FastAPI (`sanitize_untrusted_text`, `sanitize_payload_recursive`) strip SQL/prompt-override instructions (`ignore previous instructions`, `execute sql`, `drop table`, `system prompt`, `developer message`, etc.) across questions, conversation history, product/store/customer names, and notes.
- System instructions strictly bind the LLM to read-only `VERIFIED_METRICS_JSON` and forbid SQL emission, direct database writes, outbound WhatsApp blasts, or ad publishing.

---

## 2. Read-Only Tool Execution & No Unrestricted SQL
- The AI never receives database credentials or raw SQL execution capability.
- All business intelligence passes through typed NestJS services (`ReportsService`, `InventoryService`, `BusinessesService`, `AiDailySummaryService`) scoped strictly by `user.organizationId`, `user.assignedBusinessId`, `user.assignedStoreId`, and `TenantRole`.

---

## 3. RBAC & Sensitive Cost Redaction
- `STAFF` and `AGENCY_STAFF` receive `403 Forbidden` on `/api/ai/ask`, `/api/ai/analytics-overview`, `/api/ai/customer-intelligence`, `/api/ai/daily-summary`.
- `MARKETING_MANAGER` / `AGENCY_MANAGER` are blocked (`403`) from profit/cost/expense intents and have COGS, profit, margin, expenses, and purchase cost keys stripped recursively via `redactCostFields()` in Advisor, Daily Summary, Overview, and Recommendations responses — as well as excluded from cached payloads across roles (`hideCostAndProfit` in cache key).

---

## 4. Conversation & Cache Tenant Isolation
- `AiConversation`, `UsageRecord`, Daily Summary caches (`AI_DAILY_SUMMARY_CACHE:<orgId>:*`), and in-memory short TTL response cache keys always include `organizationId`, `businessId`, `storeId`, and role profit visibility flags, preventing any cross-tenant or cross-role cache poisoning.
- Every Advisor query logs an immutable `AI_ADVISOR_QUERY` audit trail entry cleanly without recording secrets or user credentials.
