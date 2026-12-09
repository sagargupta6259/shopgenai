# ShopGen AI — Smart Analytics & Intelligence Report

**Date:** 2026-12-09

---

## 1. Deterministic Smart Profit Calculations (`ReportsService`)
All financial metrics are computed exclusively in TypeScript/integer-paise backend code (`toPaise` / `fromPaise`) — **never** by the LLM:
- **Gross & Net Profit**: Accounts accurately for gross sales (`subtotal + taxAmount`), discounts, prorated partial/full sale returns (`refundAmount` and `cogsReversed`), historical `cogsSnapshot` captured at time of sale, and operating expenses.
- **Time Horizons**: Supports Today, Yesterday, Last 7 Days (with WoW growth %), Month-to-Date vs Prior Month (with MoM growth %), Monthly 12-month ledger, Yearly YTD, Product-wise profitability & loss-making/low-margin SKUs (`<5%` margin), Expense breakdowns, and Store-wise comparisons.

---

## 2. Extended AI Inventory Intelligence (`InventoryService.getInventoryIntelligence`)
- **Alerts**: Out-of-stock (`availableQty <= 0`), Low-stock (`availableQty <= minStockLevel`), Batch Expiry (within 30 days), Dead Stock (`availableQty > 0` with `0` sales in 30d), and Overstock Detection (`daysOfCover > 90` or high stock relative to minimum/velocity).
- **Velocity & Store Comparison**: Computes `fastSelling`, `slowSelling`, and per-store SKU count, unit totals, low/out-of-stock counts, and stock cost valuation (`storeComparison`).
- **Statistical Demand Forecast Guardrail**: Evaluates historical depth (`historyDays`, `hasSufficientHistory`). When `< 14` days of sales velocity exists, explicitly outputs `forecastNote` clarifying baseline stock/lead-time calculation instead of fabricating long-horizon predictions.

---

## 3. AI Customer Intelligence (`GET /api/ai/customer-intelligence`)
- Aggregates repeat buyers (`>= 2` orders), high-value VIPs by lifetime spend, inactive buyers (`> 30` days since last order), overdue receivable balances, and customer WhatsApp opt-in consent counts.
- Enforces explicit retention policy notes: promotional outreach and reminders require verified customer consent and business owner approval.
