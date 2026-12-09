# ShopGen AI — PostgreSQL Runtime Security & Least-Privilege Verification Report

**Date:** 2026-12-09 (IST)  
**Scope:** Verified the dedicated `shopgen_app` runtime PostgreSQL role (`NOSUPERUSER`, `NOBYPASSRLS`), runtime vs. migration credential separation, least-privilege permissions, live API session role, no-org rejection, Business A vs. Business B isolation, and strict RLS enforcement. No secrets, passwords, tokens, or connection strings are exposed, and zero database rows or tables were dropped or reset.

---

## 1. Pre-Change Backup & Data Preservation

- **Database Backups:**
  - `.backups/postgres/shopgen_ai_20261208_185320.dump` (`578374 bytes`)
  - `.backups/postgres/shopgen_ai_20261208_185900.dump` (`601126 bytes`)
- **Data Integrity:** All existing schemas, tables, and rows remain preserved (`prisma migrate status`: `3 migrations found`, `Database schema is up to date!`).

---

## 2. Verified Database Role & Credential Separation

### Runtime Role (`shopgen_app`)
Verified directly against PostgreSQL (`pg_user` and `pg_roles`):
- `rolname = shopgen_app`
- `rolcanlogin = t` (`LOGIN`)
- `usesuper = f`, `rolsuper = f` (`NOSUPERUSER`)
- `usebypassrls = f`, `rolbypassrls = f` (`NOBYPASSRLS`)
- `rolcreatedb = f` (`NOCREATEDB`)
- `rolcreaterole = f` (`NOCREATEROLE`)

### Minimum Required Privileges (`apps/api/prisma/runtime-role.sql`)
Verified directly inside PostgreSQL under `shopgen_app`:
- **Schema `public`**: `USAGE` only (`can_use_public = t`, `can_create_public = f`). DDL (`CREATE TABLE` etc.) is rejected.
- **45 Operational App Tables**: `SELECT, INSERT, UPDATE, DELETE` only (no table ownership, no `TRUNCATE`/`TRIGGER` DDL privileges).
- **`audit_logs`**: Append-only (`can_insert_audit = t`, `can_update_audit = f`, `can_delete_audit = f`).
- **`_prisma_migrations`**: All privileges revoked (`can_read_migrations = f`).
- **RLS Enforcement (`pg_class`)**: `31` tenant-scoped tables have `relrowsecurity = t` (`ENABLE ROW LEVEL SECURITY`) and `relforcerowsecurity = t` (`FORCE ROW LEVEL SECURITY`).

### Runtime vs. Migration Credential Separation
- **`apps/api/.env`**: `DATABASE_URL` parses with `user=shopgen_app host=localhost port=5432 db=shopgen_ai` (runtime credentials only).
- **`apps/api/.env.migrate.local`**: Migration/owner `DATABASE_URL` parses separately (`user=sagarkumargupta host=localhost port=5432 db=shopgen_ai`, `chmod 600`, ignored by `.gitignore`).
- **Tooling Scripts**: `scripts/with-migrate-env.mjs`, `apps/api/package.json` (`prisma:migrate`, `prisma:deploy`, `prisma:status`, `prisma:push`), `scripts/db-backup.sh`, and `scripts/db-restore-verify.sh` consume `apps/api/.env.migrate.local` rather than runtime `apps/api/.env`.

---

## 3. Live API Runtime & Context Propagation

- **Live API Connection (`pg_stat_activity`)**: Verified active NestJS API connection on `shopgen_ai` runs under `usename = shopgen_app`.
- **Health Endpoint (`GET http://127.0.0.1:4000/api/health`)**: `{"status":"ok","service":"shopgen-ai-api","database":"connected","uptimeSeconds":636}`.
- **Request/Transaction Context Binding**:
  - `apps/api/src/prisma/tenant-context.ts`, `apps/api/src/prisma/tenant-context.interceptor.ts`, and `apps/api/src/prisma/prisma.service.ts` bind `app.org_id` and `app.is_founder` per request/transaction and route in-transaction helper calls onto `ctx.tx`.
  - Explicit `withFounderContext()` / `withTenantContext()` boundaries enforce isolation in `JwtAuthGuard`, `SubscriptionGuard`, `AuthService`, `BillingService`, `WhatsappService`, `notifyFounders()`, `BusinessesService`, `ProductsService`, `InventoryService`, `SalesService`, `AdsService`, and `InvoicesService`.

---

## 4. Security & Regression Test Evidence (Latest Run)

| Check / Command | Result | Verified Security Coverage |
|---|---|---|
| PostgreSQL `shopgen_app` role & privilege SQL verification | **Passed** | `usesuper = f`, `usebypassrls = f`, `can_create_public = f`, `can_read_migrations = f`, `can_update_audit = f`, `can_delete_audit = f`, `31` RLS-forced tables |
| `npm --workspace=apps/api run prisma:status` | **Passed** | Separated migration credentials (`apps/api/.env.migrate.local`) report `Database schema is up to date!` (`3` migrations) |
| `npm --workspace=apps/api test` | **Passed (`8/8` suites, `30/30` tests)** | Unit tests including `auth.service.spec.ts` (zero raw token exposure, SHA-256 hashing), `security.util.spec.ts`, `invoices.service.spec.ts` |
| `npm --workspace=apps/api run test:e2e` | **Passed (`1/1` suite, `25/25` tests)** | Executing against live `shopgen_app` connection:<br>• **Tests 5, 10, 11, 16, 18**: Multi-tenant isolation, cross-tenant file `403`/`404`, Store Manager branch isolation, `BUSINESS_ADMIN` business comparison `403`, search boundaries<br>• **Test 23**: Production auth hardening (no raw `resetToken` / `verificationToken`, indistinguishable forgot-password responses)<br>• **Test 24**: Missing organization context (`organizationId: null`) rejected with `403` across `/api/products`, `/api/sales`, `/api/reports/dashboard`, `/api/businesses`, `/api/invoices`, `/api/search`, `/api/billing/subscription`; Business A admin blocked (`403`) from Business B stores, products, edits, reports, suppliers, customers, stock adjustments, sales, expenses, and ads; direct SQL under `shopgen_app` confirms DDL blocked, empty `app.org_id` returns `0` rows from `businesses`, `app.org_id = OrgA` returns `0` Org B rows and blocks cross-tenant `UPDATE` (`0` rows) & `INSERT` (`WITH CHECK`), and `app.is_founder = 'true'` restores explicit Founder access<br>• **Test 25**: Live NestJS-to-Python OCR & cross-tenant uploaded file `403` verification |
