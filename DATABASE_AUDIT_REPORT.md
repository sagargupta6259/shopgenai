# ShopGen AI — Database Audit & Optimization Report

**Date:** 2026-12-09 (IST)  
**Database:** PostgreSQL (`shopgen_ai`), Prisma `6.19.3`, `49` tables (`48` app tables + `_prisma_migrations`).

---

## 1. Schema, Constraints & Runtime Security

- **Least-Privilege Runtime Role:** `shopgen_app` (`NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEDB`, `NOCREATEROLE`) separated from `MIGRATE_DATABASE_URL` (`apps/api/.env.migrate.local`).
- **Row-Level Security (RLS):** `32` tenant-scoped tables have `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` (`apps/api/prisma/rls.sql`).
- **Append-Only Audit Trail:** `audit_logs` grants `SELECT, INSERT` only to `shopgen_app` (`REVOKE UPDATE, DELETE`).
- **Financial Precision:** Monetary columns use `Decimal(14, 2)` and backend arithmetic uses integer paise (`toPaise` / `fromPaise`).

---

## 2. Non-Destructive Composite Index Migration

Before applying schema changes, a full backup was created: `.backups/postgres/shopgen_ai_20261209_125736.dump` (`877,125 bytes`).

Applied additive migration `20261209130000_performance_composite_indexes` (`17` composite indexes using `CREATE INDEX IF NOT EXISTS`):
- `sales`: `(organizationId, saleDate)`, `(organizationId, businessId, saleDate)`, `(organizationId, storeId, saleDate)` (`6 -> 9` indexes)
- `returns`: `(organizationId, createdAt)`, `(organizationId, storeId, createdAt)` (`3 -> 5` indexes)
- `expenses`: `(organizationId, expenseDate)`, `(organizationId, storeId, expenseDate)` (`4 -> 6` indexes)
- `purchases`: `(organizationId, purchaseDate)` (`5 -> 6` indexes)
- `invoices`: `(organizationId, status, dueDate)`, `(organizationId, customerId)` (`4 -> 6` indexes)
- `payments`: `(organizationId, status, createdAt)` (`8 -> 9` indexes)
- `daily_summaries`: `(organizationId, summaryDate)` (`3 -> 4` indexes)
- `inventory_movements`: `(organizationId, createdAt)` (`4 -> 5` indexes)
- `usage_records`: `(organizationId, createdAt)`, `(organizationId, feature, createdAt)` (`3 -> 5` indexes)
- `audit_logs`: `(organizationId, createdAt)` (`4 -> 5` indexes)
- `notifications`: `(organizationId, isRead, createdAt)` (`3 -> 4` indexes)

`prisma migrate status`: `8 migrations found`, `Database schema is up to date!`.

---

## 3. Isolated Backup & Restore Verification

Executed `npm run db:backup` followed by `npm run db:restore:verify` against a disposable database (`shopgen_ai_restore_test_20261209_130023`):
- **Backup Archive:** `.backups/postgres/shopgen_ai_20261209_130022.dump` (`883,858 bytes`, SHA-256 `OK`)
- **Row Parity (`users,orgs,businesses,products,sales,audit_logs`):**
  - Source: `36,29,30,37,15,6408`
  - Restored: `36,29,30,37,15,6408`
- **RLS-Enabled Tables in Restored DB:** `32`
- **Cleanup:** Disposable test database dropped cleanly; live `shopgen_ai` database untouched.
