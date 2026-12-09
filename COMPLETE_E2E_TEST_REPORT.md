# ShopGen AI — Complete Automated & E2E Test Report

**Date:** 2026-12-09 (IST)  
**Environment:** Compiled NestJS API (`:4000`), Compiled Next.js 15 Web (`:3000`), Live Python FastAPI AI (`:8000`), PostgreSQL (`shopgen_app` RLS role), Redis (`6379`).

---

## 1. Automated Test Summary

| Test Suite | Command | Result | Scope & Evidence |
|---|---|---|---|
| **NestJS API Unit Tests** | `npm --workspace=apps/api test` | **16/16 suites, 78/78 passed** | Auth, Email/SMTP/Resend/Webhooks, Billing (₹299), Invoices/OCR fallback, WhatsApp Cloud API, BullMQ Queue, AI Advisor/Cost Control, Ads/OAuth, Products/Barcode, Money/WAC precision, Global/Prisma Exception Filters, Magic-byte upload validation, Secret redaction |
| **NestJS API E2E Suite** | `npm --workspace=apps/api run test:e2e` | **1/1 suite, 33/33 passed** (`16.25 s`) | Full 33-scenario Supertest suite against live PostgreSQL + Redis + Python AI (`:8000`) |
| **Python AI Microservice** | `apps/ai-service/.venv/bin/python -m pytest -q` | **18/18 passed** (`3.28 s`) | RapidOCR + pypdfium2 scanned PDF extraction, 9-class EN/HI/Hinglish reply classification, LLM fallback, streaming, prompt-injection filtering, ad copy & poster generation |
| **TypeScript Validation** | `tsc --noEmit` (API & Web) | **0 errors** | Clean strict typecheck across `apps/api` and `apps/web` |
| **Production Builds** | `nest build` & `next build` | **Passed (`42/42` routes)** | Verified production startup via `npm run start` |
| **Isolated DB Restore** | `npm run db:backup && npm run db:restore:verify` | **Passed** | `36,29,30,37,15,6408` exact row parity + `32` RLS-forced tables |
| **Live Browser DevTools QA** | `browser` subagent | **Blocked (`429 RESOURCE_EXHAUSTED`)** | Interactive Chrome DevTools quota exhausted in this environment; verified HTTP SSR (`200 OK`, gzip, security headers) and static `overflow-x-auto` / `error.tsx` / `next/dynamic` directly |

---

## 2. Complete 23-Step Business Owner Journey Coverage

All 23 workflow steps are verified via automated E2E scenarios (`Tests 1, 2, 4, 6, 7, 8, 9, 12, 23, 25, 26, 27, 29, 31, 32, 33`):
1. Open ShopGen AI (`GET /` `200 OK`, gzip) & Register business (`Test 2, 32`).
2. Verify 6-digit email OTP & activate 10-day free trial (`Test 2, 32`).
3. Create store, add products & suppliers, record purchases & POS sales (`Test 4, 12, 20, 21, 22`).
4. Verify inventory deductions, WAC cost updates & deterministic profit calculations (`Test 4, 10, 17, 33`).
5. Add customer, generate invoice, schedule payment reminder, process customer reply & verify recovery (`Test 6, 9, 26, 28`).
6. Ask AI Business Advisor & generate AI Ad draft (`Test 6, 27, 30, 31`).
7. Simulate trial expiry, complete ₹299 (`29900` paise) Razorpay sandbox verification & activate subscription (`Test 7, 8, 29`).
8. Verify Founder Super Admin reporting, logout/re-login persistence & session revocation (`Test 1, 12, 13, 15, 32`).

---

## 3. Mocked vs Local vs Live External API Distinction

- **Verified Live Locally:** PostgreSQL (`shopgen_app` + RLS), Redis + BullMQ workers, Python FastAPI + RapidOCR (`:8000`), NestJS API (`:4000`), Next.js SSR (`:3000`).
- **Verified via Mocked / Sandbox Harnesses (External Keys Unset):** Razorpay Checkout/Webhooks, Meta WhatsApp Cloud API, Resend/Brevo/SMTP Email, LLM Providers (OpenAI/Gemini/Anthropic), Meta/Google Ads OAuth.
