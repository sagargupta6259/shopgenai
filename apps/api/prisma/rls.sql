-- ShopGen AI PostgreSQL Row-Level Security (RLS) Policies
-- Enforces tenant isolation at the database layer alongside backend RBAC middleware.

DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'businesses',
    'stores',
    'categories',
    'suppliers',
    'products',
    'store_product_prices',
    'purchases',
    'purchase_items',
    'inventory_batches',
    'inventory_movements',
    'stock_transfers',
    'customers',
    'sales',
    'sale_items',
    'returns',
    'expenses',
    'daily_summaries',
    'invoices',
    'payments',
    'payment_reminders',
    'whatsapp_accounts',
    'whatsapp_messages',
    'uploaded_files',
    'ad_accounts',
    'ad_campaigns',
    'ad_creatives',
    'ad_metrics',
    'subscriptions',
    'usage_records',
    'automation_rules',
    'ai_conversations',
    'notifications'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
       USING (
         coalesce(current_setting(''app.is_founder'', true), ''false'') = ''true''
         OR (
           nullif(current_setting(''app.org_id'', true), '''') IS NOT NULL
           AND "organizationId"::text = current_setting(''app.org_id'', true)
         )
       )
       WITH CHECK (
         coalesce(current_setting(''app.is_founder'', true), ''false'') = ''true''
         OR (
           nullif(current_setting(''app.org_id'', true), '''') IS NOT NULL
           AND "organizationId"::text = current_setting(''app.org_id'', true)
         )
       );',
      tbl
    );
  END LOOP;
END $$;
