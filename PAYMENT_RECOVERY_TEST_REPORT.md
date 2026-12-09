# ShopGen AI — Payment Recovery & WhatsApp Test Verification Report

**Date:** 2026-12-09
**Verification Standard:** Strictly distinguishes real local integration runs, mocked external gateway responses, and checks blocked by missing live external credentials / tooling.

---

## 1. Automated Verification Summary

| Suite / Check | Scope & Mode | Result | Evidence |
| --- | --- | --- | --- |
| **TypeScript (`apps/api`)** | Static type check (`npx --workspace=apps/api tsc --noEmit`) | **PASS (0 errors)** | Executed after all backend edits |
| **TypeScript (`apps/web`)** | Static type check (`npx --workspace=apps/web tsc --noEmit`) | **PASS (0 errors)** | Executed after full UI rewrite |
| **Backend Build (`build:api`)** | NestJS compilation (`npm run build:api`) | **PASS** | Compiled cleanly |
| **Frontend Build (`build:web`)** | Next.js 15.5.29 production build + ESLint/types (`npm run build:web`) | **PASS (42/42 routes)** | `/dashboard/payment-recovery` compiled (`15.2 kB`) |
| **Python AI Tests (`pytest`)** | OCR phone extraction, PDF/image RapidOCR, 9-class EN/HI/Hinglish classifier, IST date parsing, prompt-injection sanitization | **PASS (14/14 tests)** | Mocked OpenAI/Gemini HTTP calls for live-LLM test case |
| **API Unit Tests (`jest --runInBand`)** | Queue retries/dedup/opt-out/approval, multi-tenant WhatsApp credential isolation, Graph API 429 retry, async webhook challenge/HMAC, AI advisor, invoice service | **PASS (12/12 suites, 55/55 tests)** | Mocked Meta Graph HTTP & Prisma in unit tests |
| **API E2E Suite (`jest-e2e.json`)** | Live PostgreSQL (`shopgen_app` non-superuser RLS), live Redis BullMQ, live Python FastAPI AI microservice (`127.0.0.1:8000`) across 28 end-to-end scenarios | **PASS (28/28 tests, 12.7s)** | Test 28 specifically verifies multi-tenant WhatsApp connect/isolation/challenge/signed webhook opt-out, business merchant payment link vs SaaS separation, invalid HMAC `400`, partial payment reconciliation webhook + deduplication, invoice & receipt PDFs, automation schedules, and 9-class AI reply state transitions. Only `https://graph.facebook.com/*` fetch in `share-whatsapp` was locally stubbed (`graphSpy`). |
| **Python AI Health (`GET :8000/health`)** | Live uvicorn daemon check | **PASS (200 OK)** | `ocrEngine: "rapidocr-onnxruntime"`, `ocrReady: true`, `pdfReady: true` |
| **SSR Web Route Check (`:3000`)** | Live `next start` server HTTP check on `/dashboard/payment-recovery` | **PASS (200 OK)** | Observed `WEB_ROUTE_STATUS=200` |
| **Database Schema & RLS** | Non-destructive backup + Prisma migration + RLS verify | **PASS** | `.backups/postgres/shopgen_ai_20261209_105556.dump` (`642962` bytes) created first; `20261209105622_production_whatsapp_payment_recovery` applied; `32` RLS-forced tables active |

---

## 2. Detailed Breakdown: Mocked vs Local Real vs Live External

### Verified with Real Local Infrastructure (No Mocks)
- PostgreSQL 16 with `shopgen_app` runtime role (`NOSUPERUSER`, `NOBYPASSRLS`) and `32` RLS-enforced tables (`apps/api/prisma/rls.sql`).
- Redis (`127.0.0.1:6379`) + BullMQ queue scheduling, job ID deduplication, cancellation on pay/opt-out/dispute/invoice-cancel, and overdue scanner worker.
- Python FastAPI AI microservice (`127.0.0.1:8000`) running RapidOCR + `pypdfium2` + `pypdf` for real PNG/PDF OCR, phone extraction, and English/Hindi/Hinglish 9-category classification with `Asia/Kolkata` date resolution.
- AES-256-GCM encryption/decryption of multi-tenant WhatsApp tokens & Merchant Razorpay secrets.
- `pdfkit` binary PDF generation (`%PDF-`) for both Invoices and Payment Receipts.
- End-to-end HTTP controller pipelines, RBAC role guards, cross-tenant `403`/`404` checks, and HMAC-SHA256 webhook verification & replay protection.

### Verified with Local Stubs / Mocked External Providers
- Outbound Meta Graph API `v21.0` `/media`, `/messages`, `/templates`, and `429` rate-limit exponential backoff retries (tested via unit spies and local E2E URL-scoped `globalThis.fetch` spy for `https://graph.facebook.com/*`).
- Live OpenAI / Gemini HTTP completions (tested via deterministic fake local HTTP/httpx transport in unit tests & fallback timeout tests in E2E).

### Not Verified Live / Blocked Checks
- **Live Meta Cloud API Delivery & Embedded Signup**: No live Meta WABA token, verified Meta Business account, or approved WhatsApp template credentials exist locally; live external message delivery and live Meta Embedded Signup OAuth exchange remain **blocked pending external credentials and Meta App Review**.
- **Live Business Razorpay Payment Link Creation**: Creating hosted links via Razorpay API using merchant credentials was verified at configuration/encryption/webhook-reconciliation level; calling `api.razorpay.com` live with real business keys was **not** executed (UPI VPA intent link path verified cleanly end-to-end).
- **Interactive Chrome Viewport (`375px` / `1280px`) Inspection**: Attempted via `browser` subagent against live `:3000` & `:4000`, but Chrome remote debugging failed to attach (`DevToolsActivePort` missing). Responsive Tailwind layout breakpoints (`grid-cols-1 min-[376px]:grid-cols-2 lg:grid-cols-4`, `grid-cols-2 sm:grid-cols-3`, `flex-wrap`) were audited in source and compiled cleanly in `next build` (`42/42` routes) with `200 OK` SSR response.
