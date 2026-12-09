# ShopGen AI — AI API Setup Guide

**Date:** 2026-12-09
**Security Rule:** Store API keys exclusively on the server (`apps/ai-service/.env` or `apps/api/.env`). Never expose `AI_API_KEY` or `AI_FALLBACK_API_KEY` in `NEXT_PUBLIC_*` frontend variables.

---

## 1. Environment Variables (`apps/ai-service/.env` & `apps/api/.env`)

| Variable Name | Service | Purpose | Default / Notes |
| --- | --- | --- | --- |
| `AI_SERVICE_URL` | `apps/api/.env` | URL to ShopGen AI FastAPI microservice | `http://127.0.0.1:8000` |
| `AI_API_KEY` | `apps/ai-service/.env` | Primary OpenAI / Gemini / Anthropic API key | If unset, runs in verified deterministic mode |
| `AI_PROVIDER` | `apps/ai-service/.env` | `openai`, `gemini`, `anthropic`, or `openai-compatible` | Auto-detected from key prefix or defaults to `openai` |
| `AI_MODEL` | `apps/ai-service/.env` | Primary model for standard/complex questions | `gpt-4o-mini` (OpenAI) / `gemini-2.0-flash` (Gemini) |
| `AI_FAST_MODEL` | `apps/ai-service/.env` | Optional lightweight model for simple lookups | Falls back to `AI_MODEL` if unset |
| `AI_API_BASE_URL` | `apps/ai-service/.env` | Custom OpenAI-compatible endpoint base URL | Optional |
| `AI_FALLBACK_API_KEY` | `apps/ai-service/.env` | Secondary provider API key when primary fails/throttles | Optional |
| `AI_FALLBACK_PROVIDER` | `apps/ai-service/.env` | Secondary provider (`gemini`, `openai`, etc.) | Optional |
| `AI_FALLBACK_MODEL` | `apps/ai-service/.env` | Model used by fallback provider | Optional |
| `AI_LLM_TIMEOUT_MS` | `apps/api` & `apps/ai-service` | Request timeout in milliseconds | `12000` |
| `AI_MONTHLY_TOKEN_LIMIT` | `apps/api/.env` | Default monthly token limit per ₹299 organization | `150000` |

---

## 2. Enabling Live OpenAI or Google Gemini
1. **Google Gemini (Low-cost option for ₹299 SaaS tier)**:
   - Obtain a Gemini API key from [Google AI Studio](https://aistudio.google.com/).
   - Set `AI_PROVIDER=gemini`, `AI_MODEL=gemini-2.0-flash`, and `AI_API_KEY=<YOUR_KEY>` inside `apps/ai-service/.env`.
2. **OpenAI (Or Dual-Provider Redundancy)**:
   - Obtain an API key from [OpenAI Platform](https://platform.openai.com/).
   - Set `AI_PROVIDER=openai`, `AI_MODEL=gpt-4o-mini`, and optionally set `AI_FALLBACK_PROVIDER=gemini` + `AI_FALLBACK_API_KEY=<BACKUP_KEY>` for automatic cross-provider failover.
3. Restart services (`npm run dev`) and verify status via **Dashboard → AI Advisor** (`Live LLM (...)`) or **Founder → Settings → LLM AI API → Verify**.
