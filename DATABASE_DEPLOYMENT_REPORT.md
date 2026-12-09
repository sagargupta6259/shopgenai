# ShopGen AI — PostgreSQL Production Deployment Report

**Date:** 2026-12-09 (IST)

---

## 1. Security & Role Separation
- **Runtime Role (`shopgen_app`):** `NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEDB`, `NOCREATEROLE` (`apps/api/prisma/runtime-role.sql`).
- **Migration Role (`MIGRATE_DATABASE_URL`):** Used exclusively by `prisma:deploy` and `scripts/db-backup.sh`.
- **Row-Level Security:** `32` tenant-scoped tables enforce `FORCE ROW LEVEL SECURITY` (`apps/api/prisma/rls.sql`).
- **SSL:** Production `DATABASE_URL` requires `?sslmode=require` (RDS / secured Postgres).

## 2. Safe Migration & Backup Procedure
1. Run `npm run db:backup` before every migration.
2. Deploy additive migrations with `npm --workspace=apps/api run prisma:deploy`.
3. Re-apply `apps/api/prisma/rls.sql` and `apps/api/prisma/runtime-role.sql` on fresh databases.
4. Latest verified isolated restore (`npm run db:restore:verify`): `36,29,30,37,15,6408` exact row parity + `32` RLS-forced tables.
