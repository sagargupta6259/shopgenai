# ShopGen AI — Performance Optimization Report

**Date:** 2026-12-09 (IST)  
**Scope:** Measured before-and-after frontend bundle sizes, backend N+1 query elimination, PostgreSQL composite indexing, and HTTP gzip compression.

---

## 1. Frontend Bundle Size Measurements (`next build`)

Optimizations applied:
- Dynamically code-split `HeroAiCoreScene` (`three`) on `/` with `next/dynamic(..., { ssr: false })`.
- Dynamically code-split `BarcodeScannerModal` (`@zxing/library`) in `BarcodeFieldInput.tsx` and `dashboard/sales/page.tsx`, mounting only when scanner is opened.
- Enabled `experimental.optimizePackageImports: ['lucide-react', 'recharts', 'framer-motion']` in `apps/web/next.config.ts`.

| Route | BEFORE First Load JS | AFTER First Load JS | Reduction |
|---|---:|---:|---:|
| `/` (Landing Page) | `369 kB` | **`222 kB`** | **-147 kB (-39.8%)** |
| `/dashboard/products` | `323 kB` | **`180 kB`** | **-143 kB (-44.3%)** |
| `/dashboard/sales` | `326 kB` | **`184 kB`** | **-142 kB (-43.6%)** |
| `/dashboard` | `288 kB` | **`284 kB`** | -4 kB |
| `/dashboard/profit` | `283 kB` | **`278 kB`** | -5 kB |
| `/founder/dashboard` | `294 kB` | **`289 kB`** | -5 kB |
| `/founder/revenue` | `283 kB` | **`278 kB`** | -5 kB |

---

## 2. Backend Query & Middleware Optimizations

1. **Eliminated 36-Query N+1 Loop in `ReportsService.getMonthlyProfit`:**
   - **Before:** 12 sequential iterations × 3 Prisma queries (`sale`, `return`, `expense`) = **36 queries** per request.
   - **After:** **3 year-scoped queries** inside a single `withTenantContext()` transaction, bucketed across months `0..11` in memory.
2. **Eliminated `N×3` Per-Store Re-Queries in `ReportsService.getDashboardOverview`:**
   - **Before:** Re-queried `sale`, `return`, `expense` for every store after already fetching the organization window.
   - **After:** Groups `storePerformance` in memory from the single `computeProfitWindow()` pass using explicit column `select`.
3. **Consolidated `FounderService.getAnalytics()` RLS Context:**
   - **Before:** 26 separate `Promise.all` Prisma calls each opening a separate `BEGIN` + `set_config('app.is_founder')` + `COMMIT` transaction.
   - **After:** Wrapped in a single `withFounderContext(async (tx) => ...)` transaction.
4. **Bounded `InventoryService.listPurchases`:** Added `take: 100` limit to prevent unbounded table scans.
5. **Native `zlib` HTTP Gzip Compression (`apps/api/src/common/compression.middleware.ts`):**
   - Verified `Content-Encoding: gzip` on `/api/reports/profit/monthly` in E2E Test 33 and `Content-Encoding: gzip` on `/` (`12,752` bytes, `26.88 ms`).

---

## 3. Live Endpoint Latency Probes (Local Compiled `npm run start`)

- `GET http://127.0.0.1:4000/api/health`: `200 OK` in **`11.92 ms`** (`database: connected`, `redis: connected`)
- `GET http://127.0.0.1:8000/health`: `200 OK` in **`1.39 ms`**
- `GET http://127.0.0.1:3000/`: `200 OK` in **`26.88 ms`** (gzip enabled)
