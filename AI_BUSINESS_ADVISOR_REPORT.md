# ShopGen AI — Intelligent Business Advisor & UI Report

**Date:** 2026-12-09
**Scope:** Conversational Advisor, Bilingual Support (EN/Hindi/Hinglish), Read-Only Business Data Tools, Streaming, Voice AI Input & Text-to-Speech, Actionable Recommendations & Daily Summary.

---

## 1. Conversational Business Coverage (`AiService`)
Every AI response retrieves verified numbers exclusively through typed, read-only Prisma/NestJS backend services before calling the AI microservice:
- **Profit & Revenue Analytics**: `TODAY_PROFIT`, `YESTERDAY_REVENUE`, `TOTAL_SALES_REVENUE`, `WEEKLY_MONTHLY_YEARLY_PROFIT` (week-over-week, month-over-month, YTD revenue & profit comparisons).
- **Products, Stock & Inventory Intelligence**: `TOP_PROFIT_PRODUCTS`, `LOW_STOCK_REORDER`, `LOSS_OR_WASTE` (fast-selling vs slow-moving vs dead stock, out-of-stock, overstock, expiry batches, supplier lead-time reorder quantities, and statistical history caveats).
- **Customer & Recovery Intelligence**: `CUSTOMER_INTELLIGENCE` (repeat buyers, high-value VIPs, >30-day inactive customers, outstanding receivables, opt-in consent counts), `PENDING_PAYMENTS`, `PAYMENT_RECOVERY_PERFORMANCE`.
- **Stores, Purchases, Expenses & Ads**: `BEST_STORE` (store revenue/profit comparison), `PURCHASE_EXPENSE_TRENDS`, `MONTHLY_EXPENSES`, `AD_CAMPAIGN_PERFORMANCE`.
- **Actionable Business Recommendations (`BUSINESS_RECOMMENDATIONS` / `GET /api/ai/recommendations`)**: Data-backed suggestions paired with explicit owner-approval gates and non-guarantee disclaimers.

---

## 2. Daily Business Summary (`AiDailySummaryService` — Redis + BullMQ)
- Repeatable BullMQ background job (`ai-daily-summary` queue) + on-demand endpoints (`GET /api/ai/daily-summary`, `POST /api/ai/daily-summary/generate`, `GET/PATCH /api/ai/daily-summary/settings`).
- Summarizes sales today, purchases, gross/net profit, expenses, pending receivables, recovered collections, low/out-of-stock alerts, top products, and next actions.
- Cached per organization/business/store/role-scope/day inside `PlatformSetting` (`AI_DAILY_SUMMARY_CACHE:*`) cleanly, with idempotent dashboard notifications and opt-in email notifications.

---

## 3. Upgraded AI Advisor UI & Voice Assistant (`apps/web/src/app/dashboard/advisor/page.tsx`)
- **Verified Summary KPIs & Chart**: Real financial KPI cards + Recharts store revenue/profit bar chart (`GET /api/ai/analytics-overview`) filtered by business, store, and date preset (`today`, `7d`, `30d`, `mtd`, `year`).
- **Chat UX**: Safe Markdown formatting rendered cleanly in JSX, live SSE streaming view (`POST /api/ai/ask/stream`), New Conversation toggle (`newConversation: true`), Copy Response button, Thumbs Up/Down feedback, suggested follow-up chips, and monthly token usage indicator.
- **Voice AI Assistant**:
  - Requests explicit microphone permission (`navigator.mediaDevices.getUserMedia({ audio: true })`) only when clicked, running browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) for `en-IN` and `hi-IN`.
  - Includes optional Text-to-Speech reply playback (`window.speechSynthesis`) and clear text-input fallback on unsupported devices/browsers.
