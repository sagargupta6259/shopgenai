-- ShopGen AI Least-Privilege Application Runtime Role Grants
-- Executed by the PostgreSQL schema owner / migration role ONLY.
-- Expects role `shopgen_app` to already exist with:
--   LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO shopgen_app;
REVOKE CREATE ON SCHEMA public FROM shopgen_app;

GRANT CONNECT ON DATABASE shopgen_ai TO shopgen_app;

-- Grant minimum required DML privileges on operational tables only
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  ad_accounts,
  ad_campaigns,
  ad_creatives,
  ad_metrics,
  ai_conversations,
  automation_rules,
  billing_webhook_events,
  businesses,
  categories,
  customers,
  daily_summaries,
  email_delivery_logs,
  email_verifications,
  expenses,
  founder_ai_conversations,
  founder_approval_requests,
  founder_automation_rules,
  founder_automation_runs,
  inventory_batches,
  inventory_movements,
  invoices,
  memberships,
  notifications,
  organizations,
  password_resets,
  payment_reminders,
  payments,
  plans,
  platform_settings,
  products,
  purchase_items,
  purchases,
  refresh_tokens,
  returns,
  sale_items,
  sales,
  stock_transfers,
  store_product_prices,
  stores,
  subscriptions,
  suppliers,
  uploaded_files,
  usage_records,
  users,
  whatsapp_accounts,
  whatsapp_messages,
  whatsapp_webhook_events
TO shopgen_app;

-- AuditLog is strictly append-only at the database permission layer
REVOKE ALL ON TABLE audit_logs FROM shopgen_app;
GRANT SELECT, INSERT ON TABLE audit_logs TO shopgen_app;

-- Migration history table must not be accessible to the runtime role
REVOKE ALL ON TABLE _prisma_migrations FROM shopgen_app;

-- Drop obsolete probe role cleanly if present from earlier verification runs
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shopgen_rls_probe') THEN
    REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM shopgen_rls_probe;
    REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM shopgen_rls_probe;
    REVOKE ALL PRIVILEGES ON SCHEMA public FROM shopgen_rls_probe;
    DROP ROLE shopgen_rls_probe;
  END IF;
END $$;
