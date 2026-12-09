# ShopGen AI — Real AI API Integration Report

**Date:** 2026-12-09
**Module Scope:** FastAPI Python AI Microservice (`apps/ai-service/main.py`) + NestJS AI Bridge (`apps/api/src/ai/ai.service.ts`)

---

## 1. Supported Multi-Provider LLM Architecture
The Python AI microservice connects server-side (zero frontend key exposure) to configurable providers via environment variables:
- **Primary Providers**: OpenAI (`openai`), OpenAI-compatible gateways (`openai-compatible`), Google Gemini (`gemini`), and Anthropic Claude (`anthropic`).
- **Model Selection by Task Complexity (`complexity`)**:
  - `simple` queries (e.g., `PENDING_PAYMENTS`, `LOW_STOCK_REORDER`, `YESTERDAY_REVENUE`) select `AI_FAST_MODEL` when set.
  - `standard` and `complex` queries (multi-period comparisons, recommendations, customer intelligence) use `AI_MODEL`.
- **Reliability Features**:
  - Transient error/429 retry (`1` automatic retry after backoff inside `_invoke_single_provider`).
  - Automatic **Secondary Provider Fallback** (`AI_FALLBACK_PROVIDER` / `AI_FALLBACK_API_KEY` / `AI_FALLBACK_MODEL`) when the primary provider fails or times out.
  - Configurable timeouts (`AI_LLM_TIMEOUT_MS`, default `12000ms`), strict NestJS rate throttling (`@Throttle({ default: { limit: 30, ttl: 60000 } })`), and graceful **Deterministic Fallback Mode** when no `AI_API_KEY` is present or external providers are unreachable.
- **Token Usage & Streaming**:
  - Parses real `promptTokens`, `completionTokens`, `totalTokens`, and conservative INR cost (`estimatedCostInr`) directly from provider responses.
  - **Streaming Responses (`POST /ai/explain-advisor/stream` + `POST /api/ai/ask/stream`)**: Streams Server-Sent Events (`text/event-stream`) with incremental `chunk` frames and a final `done` metadata/conversation frame.

---

## 2. Modified Files
- `apps/ai-service/main.py`
- `apps/api/src/ai/ai.service.ts`
- `apps/api/src/ai/ai.controller.ts`
- `apps/api/src/ai/ai.module.ts`
- `apps/api/src/ai/ai-daily-summary.service.ts`
- `apps/api/src/inventory/inventory.service.ts`
- `apps/api/src/founder/founder.service.ts` & `founder.controller.ts`
- `apps/web/src/app/dashboard/advisor/page.tsx`
- `apps/web/src/app/founder/dashboard/page.tsx`

---

## 3. External API Blocker
- `AI_API_KEY` is intentionally unset in local `.env` so ShopGen AI runs in verified `deterministic-fallback` mode during local development without consuming paid API credits. OpenAI, Gemini, retry/fallback switching, token parsing, and streaming were verified via mocked HTTP transports in `apps/ai-service/tests/test_advisor_streaming_fallback.py` and `test_advisor_llm.py`.
