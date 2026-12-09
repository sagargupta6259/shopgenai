# ShopGen AI — Gemini API Verification Report

**Date:** 2026-12-09  
**API Connection:** **CONFIGURED & REACHABLE (PROVIDER RETURNED HTTP 503)**  
**Provider Name:** `gemini` (`https://generativelanguage.googleapis.com/v1beta`)  
**Active Model:** `gemini-flash-latest` (verified available via `/v1beta/models`)

## 1. Configuration Verified
- `.env` updated with `AI_PROVIDER="gemini"` and `AI_MODEL="gemini-flash-latest"` (API key preserved untouched).
- `apps/ai-service` (`http://127.0.0.1:8000/health`) reports: `llmConfigured: true`, `llmProvider: "gemini"`, `llmModel: "gemini-flash-latest"`, `mode: "live"`.

## 2. Live Test Results (Synthetic Data)
| Endpoint | Status | Response Time | `usedLlm` | Notes |
| :--- | :---: | :---: | :---: | :--- |
| `GET /health` | `200 OK` | `<10 ms` | N/A | `llmConfigured: true`, `mode: "live"` |
| `POST /ai/explain-advisor` (English) | `200 OK` | `15,274 ms` | `false` | Upstream Gemini returned `provider_http_503`; deterministic fallback succeeded |
| `POST /ai/explain-advisor` (Hinglish) | `200 OK` | `24,092 ms` | `false` | Upstream Gemini returned `provider_http_503`; deterministic fallback succeeded |
| `POST /ai/generate-ads` | `200 OK` | `14,292 ms` | `false` | Returned `3` deterministic-template variations on upstream `503` |

## 3. Remaining Errors / Notes
- `gemini-2.5-flash` and `gemini-2.0-flash` returned `404` on `/v1beta`; `gemini-flash-latest` is valid for this key and reached Google's API, which transiently returned `HTTP 503` (Service Unavailable).
- Token usage tracking (`promptTokens`, `completionTokens`, `totalTokens`, `estimatedCostInr`) is active and returned `0` during fallback.
