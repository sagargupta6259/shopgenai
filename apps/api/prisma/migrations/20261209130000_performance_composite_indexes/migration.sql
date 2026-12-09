-- ShopGen AI Non-Destructive Performance Composite Indexes
-- Uses IF NOT EXISTS so deployment is safe and idempotent across all environments.

CREATE INDEX IF NOT EXISTS "purchases_organizationId_purchaseDate_idx"
  ON "purchases" ("organizationId", "purchaseDate");

CREATE INDEX IF NOT EXISTS "inventory_movements_organizationId_createdAt_idx"
  ON "inventory_movements" ("organizationId", "createdAt");

CREATE INDEX IF NOT EXISTS "sales_organizationId_saleDate_idx"
  ON "sales" ("organizationId", "saleDate");

CREATE INDEX IF NOT EXISTS "sales_organizationId_businessId_saleDate_idx"
  ON "sales" ("organizationId", "businessId", "saleDate");

CREATE INDEX IF NOT EXISTS "sales_organizationId_storeId_saleDate_idx"
  ON "sales" ("organizationId", "storeId", "saleDate");

CREATE INDEX IF NOT EXISTS "returns_organizationId_createdAt_idx"
  ON "returns" ("organizationId", "createdAt");

CREATE INDEX IF NOT EXISTS "returns_organizationId_storeId_createdAt_idx"
  ON "returns" ("organizationId", "storeId", "createdAt");

CREATE INDEX IF NOT EXISTS "expenses_organizationId_expenseDate_idx"
  ON "expenses" ("organizationId", "expenseDate");

CREATE INDEX IF NOT EXISTS "expenses_organizationId_storeId_expenseDate_idx"
  ON "expenses" ("organizationId", "storeId", "expenseDate");

CREATE INDEX IF NOT EXISTS "daily_summaries_organizationId_summaryDate_idx"
  ON "daily_summaries" ("organizationId", "summaryDate");

CREATE INDEX IF NOT EXISTS "invoices_organizationId_status_dueDate_idx"
  ON "invoices" ("organizationId", "status", "dueDate");

CREATE INDEX IF NOT EXISTS "invoices_organizationId_customerId_idx"
  ON "invoices" ("organizationId", "customerId");

CREATE INDEX IF NOT EXISTS "payments_organizationId_status_createdAt_idx"
  ON "payments" ("organizationId", "status", "createdAt");

CREATE INDEX IF NOT EXISTS "usage_records_organizationId_createdAt_idx"
  ON "usage_records" ("organizationId", "createdAt");

CREATE INDEX IF NOT EXISTS "usage_records_organizationId_feature_createdAt_idx"
  ON "usage_records" ("organizationId", "feature", "createdAt");

CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_createdAt_idx"
  ON "audit_logs" ("organizationId", "createdAt");

CREATE INDEX IF NOT EXISTS "notifications_organizationId_isRead_createdAt_idx"
  ON "notifications" ("organizationId", "isRead", "createdAt");
