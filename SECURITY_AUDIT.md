# ShopGen AI — Security & Production Readiness Audit

Audit completed against the live NestJS API (`apps/api`), Next.js Web frontend (`apps/web`), Python AI microservice (`apps/ai-service`), and PostgreSQL schema/RLS policies.

## 1. Authentication, Cryptography & Session Hardening
- **Password Hashing & Secrets**: Passwords are hashed using Argon2id; email verification and password reset tokens are SHA-256 hashed (`apps/api/src/common/crypto.util.ts`) before persistence.
- **Secret Encryption (`AES-256-GCM`)**: Provider tokens and sensitive secrets use `encryptSecret` / `decryptSecret` in `apps/api/src/common/crypto.util.ts`. Production builds (`NODE_ENV=production`) now throw immediately if `TOKEN_ENCRYPTION_KEY` is unset rather than falling back to a default key.
- **JWT + Refresh Rotation**: Short-lived access tokens (`Authorization: Bearer` + HTTP-only cookies) paired with rotated refresh tokens and optional `otplib` TOTP 2FA.
- **Abuse & Rate Limiting**: Authentication endpoints (`/api/auth/*`) apply strict `@Throttle` limits on top of global throttling.
- **Founder Super Admin Isolation**: Founder credentials are never hardcoded and public founder signup does not exist (`apps/api/src/scripts/bootstrap-founder.ts` requires explicit `FOUNDER_EMAIL` and `FOUNDER_PASSWORD` env vars). Normal `/api/auth/login` rejects Founder accounts (`403`), and `/api/founder/*` rejects customer accounts (`403`).

## 2. CSRF, CORS, XSS & Client Secret Exposure
- **CSRF / Origin Protection**: State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) carrying an `Origin` header are checked by `createCsrfOriginMiddleware()` (`apps/api/src/common/origin-guard.util.ts`, wired in `apps/api/src/main.ts`). Disallowed cross-site browser origins are rejected with `403 Cross-site request origin rejected`, while cryptographically signed webhook routes (`/api/webhooks/*`) bypass origin checks so Razorpay and Meta servers can post callbacks.
- **Security Headers & CORS**: `helmet()` and an explicit `CORS_ORIGIN` allowlist are configured in `apps/api/src/main.ts`.
- **XSS & Secret Scan (`apps/web/src`)**:
  - Verified zero uses of `dangerouslySetInnerHTML` or direct `.innerHTML` assignment across `apps/web/src`.
  - Grep verification across `apps/web/src` confirmed zero secret values (`WHATSAPP_ACCESS_TOKEN`, `RAZORPAY_KEY_SECRET`, `TOKEN_ENCRYPTION_KEY`, `FOUNDER_PASSWORD`, `JWT_SECRET` only appear as env variable name references in UI setup instructions).
- **Git Secret Hygiene**: `.gitignore` excludes `.env`, `.env.local`, `.env.*.local`, `uploads/`, `dist/`, and `.next/`. `.env.example` contains empty placeholders for external credentials.

## 3. Multi-Tenant, Business & Store Isolation
- **Database Layer (PostgreSQL RLS)**: `apps/api/prisma/rls.sql` enables `ENABLE ROW LEVEL SECURITY` and `tenant_isolation` policies across 31 tenant-owned tables scoped by `app.org_id` / `app.is_founder`.
- **Backend Organization, Business & Store Scoping**:
  - **Products (`ProductsService`)**: Scoped by `organizationId` and restricted to `assignedBusinessId` on reads, updates, and archives for non-owner roles; `STORE_MANAGER` store-price overrides restricted to `assignedStoreId` (`403` otherwise); `STAFF` cost fields (`purchasePrice`, `avgCost`) stripped.
  - **Sales & Customers (`SalesService`)**: `STORE_MANAGER` and `STAFF` with `assignedStoreId` are restricted to their assigned store on `listSales` and `createSale` (`403` across branches); `STAFF` price tampering is ignored server-side; `listCustomers` is scoped to `assignedBusinessId` for non-owners.
  - **Inventory & Purchases (`InventoryService`)**: `listPurchases`, `createPurchase`, `adjustStock`, `transferStock`, and `getInventoryIntelligence` validate tenant foreign keys (`storeId`, `supplierId`, `productId`) and enforce `assignedStoreId` / `assignedBusinessId`.
  - **Invoices & Payment Recovery (`InvoicesService`)**: `createInvoice`, `listInvoices`, `recordInvoicePayment`, and `createOrSendReminder` enforce `organizationId`, `assignedStoreId` (`403`), and `assignedBusinessId`.
  - **Reports & Profit Tracker (`ReportsService`)**: `resolveStoreFilter` and `resolveBusinessFilter` restrict `STORE_MANAGER` and `STAFF` to their assigned store/business across overview, daily/monthly profit, and product profitability endpoints.
  - **AI Business Advisor (`AiService`)**: Validates requested `storeId` and `businessId` belong to `organizationId` (`404` across tenants), enforces `assignedStoreId` / `assignedBusinessId` (`403`), blocks `STAFF`, and grounds answers in server-side DB metrics with an explicit `2.5s` timeout fallback when `AI_SERVICE_URL` is unreachable.
  - **Private Uploads (`FilesController` / `StorageService`)**: Enforces 10MB file limit + extension allowlist and checks `UploadedFile.organizationId` via `assertFileAccess` (`403` for cross-tenant requests).

## 4. SQL Injection, Input Validation & CSV Export Safety
- **SQL Injection**: All application queries run through Prisma ORM parameterized queries; zero `$queryRawUnsafe` or `$executeRawUnsafe` calls exist in `apps/api/src`.
- **DTO Validation**: `ValidationPipe({ whitelist: true, transform: true })` strips unknown fields across controllers.
- **CSV Formula Injection**: `escapeCsvCell` (`apps/api/src/common/csv.util.ts`) neutralizes leading `=`, `+`, `-`, `@`, `\t`, `\r` characters and properly quotes commas/quotes/newlines in `ProductsService.exportCsv`.

## 5. Payment & Webhook Integrity
- **₹600/mo Billing & 10-Day Trial**: Single `ALL_ACCESS` plan enforced server-side (`SUBSCRIPTION_AMOUNT_PAISE = 60000`). Expired trials trigger `402 Payment Required` on feature routes while keeping `/api/auth/*`, `/api/billing/*`, and `/api/businesses*` accessible for login and renewal.
- **Payment Verification**: `BillingService` requires explicit customer consent, verifies Razorpay HMAC-SHA256 signatures and gateway payment status, rejects ₹1 underpayments and duplicate `providerPaymentId` references, and checks `X-Razorpay-Signature` on `/api/webhooks/razorpay`.
- **Meta WhatsApp Webhooks**: `WhatsappWebhookController` verifies `hub.verify_token` on `GET` and validates `X-Hub-Signature-256` (`HMAC-SHA256` using `WHATSAPP_APP_SECRET`) on `POST` using raw request body bytes, deduplicates `wamid` events in `whatsapp_webhook_events`, and never automatically marks an invoice `PAID` on unverified `CLAIMS_PAID` customer replies.

## 6. Production Deployment Checklist
Before deploying publicly:
1. Generate unique 64-char secrets for `JWT_SECRET`, `JWT_REFRESH_SECRET`, and a 64-hex-char `TOKEN_ENCRYPTION_KEY`, and set `COOKIE_SECURE="true"` behind TLS.
2. Restrict `CORS_ORIGIN` to the exact production frontend domain(s).
3. Provide real merchant/developer credentials for `RAZORPAY_*`, `WHATSAPP_*`, `EMAIL_PROVIDER_KEY`, `AI_API_KEY`, and `STORAGE_*` (and wire S3 SDK storage in `StorageService` if running multiple stateless API containers).
