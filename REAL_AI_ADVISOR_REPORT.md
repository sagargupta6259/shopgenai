# ShopGen AI — Real LLM Business Advisor Report

## 1. Architecture Overview

ShopGen AI's **AI Business Advisor** now uses a grounded **Retrieval-First Architecture** linking **Next.js (`apps/web`)**, **NestJS (`apps/api`)**, and the **Python FastAPI AI Microservice (`apps/ai-service`)**:

1. **Tenant-Scoped Read-Only BI Retrieval (`apps/api/src/ai/ai.service.ts`)**:
   - NestJS never permits an LLM to generate or run SQL. Instead, `AiService.askAdvisor(...)` executes typed, strictly tenant-scoped Prisma, `ReportsService`, `InventoryService`, and `BusinessesService` queries under PostgreSQL Row-Level Security (`shopgen_app` non-superuser role).
   - Queries cover **all 9 ShopGen BI domains** and capture exact date ranges (`dateRange`), data freshness timestamps (`generatedAt`), role constraints (`hideCostAndProfit`), recent conversation history (last 4 scoped turns), unavailable data callouts (`unavailableNotes`), and suggested follow-up questions (`followUps`).
2. **Multi-Provider LLM & Deterministic Bridge (`apps/ai-service/main.py`)**:
   - Receives only sanitized, role-filtered verified metrics (`POST /ai/explain-advisor`), sanitizes user questions and embedded database text (`sanitize_untrusted_text`, `sanitize_payload_recursive`) against prompt-injection strings, and instructs the LLM to format bilingual responses (`en` / `hi`) strictly from `VERIFIED_METRICS_JSON`.
   - Dynamically selects the configured LLM provider (`openai`, `gemini`, `anthropic`, or `openai-compatible` via `AI_API_BASE_URL`) based on `AI_API_KEY` and `AI_MODEL`.
   - When `AI_API_KEY` is unset, upstream returns non-200, or the provider times out (`AI_LLM_TIMEOUT_MS`), the service falls back immediately to deterministic verified answers formatted from exact database metrics.
3. **Interactive Advisor UI (`apps/web/src/app/dashboard/advisor/page.tsx`)**:
   - Displays live engine mode (`Live LLM` vs `Deterministic Verified Mode`), provider/model badge, tenant scope badge, verified date range, data freshness timestamp, explicit unavailable-data notices, clickable suggested follow-up chips, bilingual English/Hindi support, and `UP`/`DOWN` feedback controls.

---

## 2. Environment Configuration (Names Only)

- `AI_API_KEY` — Provider API key (`sk-...` for OpenAI, `AIza...` for Gemini, `sk-ant-...` for Anthropic, or compatible key). When omitted, deterministic fallback operates safely.
- `AI_MODEL` — Target chat model (defaults: `gpt-4o-mini` for OpenAI, `gemini-2.0-flash` for Gemini, `claude-3-5-haiku-latest` for Anthropic).
- `AI_PROVIDER` — Optional explicit override (`openai`, `gemini`, `anthropic`, `openai-compatible`).
- `AI_API_BASE_URL` — Optional custom OpenAI-compatible or gateway endpoint URL.
- `AI_LLM_TIMEOUT_MS` — Optional timeout for live LLM requests in milliseconds (default `12000`).
- `AI_SERVICE_URL` — URL of the Python FastAPI microservice (for example `http://127.0.0.1:8000`).

*(Also updated `scripts/run-all.mjs` to forward these AI environment keys from `apps/api/.env` or `.env` into the Python AI child process automatically without printing secret values. Update `apps/api/src/integrations/integrations.service.ts` to probe OpenAI, Gemini, Anthropic, or custom base URL endpoints cleanly.)*

---

## 3. Supported ShopGen Business Intelligence Domains

- **Total Sales & Revenue**: 30-day revenue vs prior 30-day comparison, today's revenue, gross sales, returns, discounts, and order counts.
- **Gross & Net Profit**: Today's and monthly gross profit, operating expenses, COGS, net profit, and margin percentages.
- **Best-Selling & Slow-Moving Products**: Top profit/unit-selling products alongside lowest-volume and 30-day zero-sale `deadStock` items.
- **Low-Stock Inventory**: Minimum-stock threshold alerts, reorder quantity suggestions, and 30-day expiring batches.
- **Outstanding Customer Payments**: Total receivables balance, pending vs overdue invoice counts, and top overdue customer balances.
- **Payment Recovery Performance**: `PaymentReminder` status breakdown (`SCHEDULED`, `AWAITING_OWNER_APPROVAL`, `SENT`/`DELIVERED`, `SIMULATED`, `FAILED`, `PAID_CANCELLED`) plus `AutomationRule` active/paused status.
- **Store-Wise Performance**: Per-store order count, revenue, and (for finance-authorized roles) gross/net profit comparison.
- **Purchase & Expense Trends**: Current 30-day vs prior 30-day purchase volume, spend, unpaid supplier balances, and operating expense category breakdowns.
- **Ad Campaign Performance**: Scoped `AdCampaign` counts by platform/status and planned daily/total budgets, paired with explicit unavailable-data notices when live Meta/Google external spend/ROAS telemetry is not synced.

---

## 4. Security, RBAC & Data Privacy Controls

- **Tenant & Business/Store Isolation**: Enforced across `organizationId`, `effectiveBusinessId`, and `effectiveStoreId`. Fixed prior scoping bugs in `LOSS_OR_WASTE` and `MONTHLY_EXPENSES` where raw `dto.storeId` / `dto.businessId` bypassed resolved role scoping.
- **Role Permissions**:
  - `STAFF` & `AGENCY_STAFF`: Blocked (`403 Forbidden`) on both `POST /api/ai/ask` and `GET /api/ai/conversations`.
  - `STORE_MANAGER`: Strictly locked to `assignedStoreId` and `assignedBusinessId` (queries targeting another store fail with `403`).
  - `MARKETING_MANAGER` & `AGENCY_MANAGER`: Blocked (`403`) on profit/expense/purchase-cost/loss intents, and cost/profit/COGS/margin/expense fields are stripped (`hideCostAndProfit: true`, `redactCostFields`) from all stored snapshots, LLM payloads, and deterministic outputs on permitted revenue/product/store/ad queries.
- **Prompt Injection & No Arbitrary SQL**: Stripped injection patterns (`ignore previous instructions`, `execute sql`, `drop table`, `system prompt`, etc.) from questions, conversation history, and untrusted database strings before formatting prompts; zero SQL is generated or executed by LLM output.

---

## 5. Verification & Test Results

All checks passed after the final edits:

| Check | Command | Result |
| --- | --- | --- |
| Python AI Pytest Suite | `"apps/ai-service/.venv/bin/python" -m pytest apps/ai-service/tests -v` | **Passed** — 11 / 11 tests (`test_advisor_llm.py` + `test_ocr.py`, covering deterministic no-key fallback, mocked OpenAI live mode + prompt-injection filtering, Gemini provider routing + timeout fallback, HTTP 502 error fallback, and all OCR checks) |
| API & Web TypeScript | `npx --workspace=apps/api tsc --noEmit && npx --workspace=apps/web tsc --noEmit` | **Passed** — 0 errors |
| NestJS API Unit Tests | `npm --workspace=apps/api test` | **Passed** — 11 suites, 51 tests (`ai.service.spec.ts` covering live LLM bridge + history, timeout fallback, `STAFF` block, `STORE_MANAGER` scoping, `MARKETING_MANAGER` profit/cost redaction, and cross-tenant isolation) |
| NestJS Full E2E Suite | `npm --workspace=apps/api run test:e2e` | **Passed** — 27 / 27 scenarios, including Scenario 27 (live `/api/ai/status`, BI intents, prompt-injection `[FILTERED]`, mocked live LLM HTTP server mode, timeout fallback, `STAFF` `403`, and Tenant A/B isolation) |
| Frontend Build & Lint | `npm --workspace=apps/web run build` | **Passed** — compiled, ESLint/type checked, and generated 42 / 42 routes |
| Live Service Health | `curl -s http://127.0.0.1:8000/health` | **Healthy** — `status: ok`, `llmConfigured: false`, `mode: deterministic-fallback`, `ocrReady: true`, `pdfReady: true` |

---

## 6. Remaining Limitations

- **Live External Ad Metrics**: `AdCampaign` records track campaign configurations and planned budgets created inside ShopGen AI; real-time impressions, clicks, spend, and ROAS remain unavailable (and are explicitly flagged in `unavailableNotes`) until Meta/Google Ad account API tokens and telemetry sync are connected.
- **No External LLM Key Configured in Local Workspace**: Because `AI_API_KEY` is intentionally unset in this workspace, live local testing runs in `deterministic-fallback` mode, while real OpenAI/Gemini/Anthropic request formatting, timeouts, and error paths are verified via mocked HTTP clients in `pytest`, Jest unit tests, and E2E Scenario 27.

---

## 7. Changed & Added Files

- Modified: `apps/ai-service/main.py`
- Added: `apps/ai-service/tests/test_advisor_llm.py`
- Modified: `scripts/run-all.mjs`
- Modified: `apps/api/src/ai/ai.service.ts`
- Modified: `apps/api/src/ai/ai.controller.ts`
- Added: `apps/api/src/ai/ai.service.spec.ts`
- Modified: `apps/api/src/integrations/integrations.service.ts`
- Modified: `apps/api/test/shopgen.e2e-spec.ts`
- Modified: `apps/web/src/app/dashboard/advisor/page.tsx`
- Added: `REAL_AI_ADVISOR_REPORT.md`
