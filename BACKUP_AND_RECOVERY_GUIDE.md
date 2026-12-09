# ShopGen AI — Backup and Disaster Recovery Guide

**Date:** 2026-12-09 (IST)

---

## 1. Automated PostgreSQL Backup

- **Script:** `scripts/db-backup.sh` (`npm run db:backup`)
- **Output:** Compressed custom-format `pg_dump` archive + SHA-256 checksum in `.backups/postgres/` (`chmod 600`).
- **Latest Verified Backup:** `.backups/postgres/shopgen_ai_20261209_130022.dump` (`883,858 bytes`).

---

## 2. Isolated Restore Verification Procedure

- **Script:** `scripts/db-restore-verify.sh` (`npm run db:restore:verify`)
- **Safety Guarantee:** Restores **only** into a disposable `shopgen_ai_restore_test_<timestamp>` database, re-applies `apps/api/prisma/rls.sql`, asserts exact row parity across `users`, `organizations`, `businesses`, `products`, `sales`, `audit_logs`, verifies `32` RLS-enabled tables, and drops the temporary database on exit.

---

## 3. Cloud Infrastructure Requirements for Production

1. **Encrypted Off-Site Backups:** Schedule daily automated `pg_dump` + WAL archiving to encrypted S3/GCS/RDS snapshots with 30-day retention and KMS encryption.
2. **Uploaded Document Backups:** Configure S3-compatible object storage (`STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`) with bucket versioning and cross-region replication instead of local `uploads/` disk.
3. **Rollback Procedure:**
   - Tag every release container/build artifact.
   - Take a pre-deploy `npm run db:backup` snapshot before running `prisma:deploy`.
   - Revert application containers to the previous release tag if health checks (`/api/health`) fail.
