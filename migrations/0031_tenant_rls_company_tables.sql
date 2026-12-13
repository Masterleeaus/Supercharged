-- ============================================================
-- 0031: PostgreSQL row-level security for company-scoped tables (issues #127, #566 to #579).
-- Owner decision 2026-12-13: tenant isolation lives in the database (RLS).
--
-- For each table below that exists and has a company_id column:
--   1. ENABLE ROW LEVEL SECURITY (not FORCE).
--   2. <table>_tenant_boundary: the restricted desk_app role, which withTenant() switches into, sees and
--      writes only rows whose company_id equals the app.company_id setting. No setting means no rows.
--   3. <table>_app_role_access: the role that runs this migration (the app's own DATABASE_URL role) keeps
--      full access, so code that has not moved to withTenant() yet (tests/infrastructure/
--      withtenant-bypass-baseline.json, issue #252) keeps working. Drop this policy for a table once
--      every path to it uses withTenant(); then FORCE can be turned on, as 0023 and 0024 do.
--   4. SELECT, INSERT, UPDATE and DELETE are granted to desk_app.
--   5. Tables whose Drizzle declaration already says company_id NOT NULL get SET NOT NULL when no row
--      has a NULL company_id. If any row does, a NOTICE names the table and the column stays as it is.
--      Tables that still allow NULL in Drizzle are handled by migrations/candidates/0032.
-- A missing table or a table with no company_id column is skipped with a NOTICE, so a fresh database
-- that has not created every module table yet still boots. Idempotent: safe to re-run.
-- Reverse with migrations/0031_tenant_rls_company_tables.down.sql.
-- ============================================================
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Tenant RLS requires restricted desk_app (migration 0018a)';
 END IF;
END $guard$;

GRANT USAGE ON SCHEMA public TO desk_app;

DO $rls$
DECLARE
 t text;
 col_type text;
 company_expr text;
 app_role text := current_user;
 not_null_tables text[] := ARRAY[
  'chatbot_appointments','chatbot_attachments','chatbot_booking_attempts','chatbot_booking_calendars',
  'chatbot_booking_reminders','chatbot_booking_settings','chatbot_calendar_secrets',
  'chatbot_canned_responses','chatbot_cart_idempotency_keys','chatbot_cart_lines','chatbot_carts',
  'chatbot_channel_accounts','chatbot_channel_outbox','chatbot_channel_send_keys','chatbot_checkout_sessions',
  'chatbot_commerce_approval_actions','chatbot_commerce_brand_voice','chatbot_commerce_comm_messages',
  'chatbot_commerce_comm_policies','chatbot_commerce_comm_threads','chatbot_commerce_coupon_usages',
  'chatbot_commerce_coupons','chatbot_commerce_credentials','chatbot_commerce_escalations',
  'chatbot_commerce_import_runs','chatbot_commerce_inventory_conflict_events',
  'chatbot_commerce_inventory_conflicts','chatbot_commerce_inventory_mappings',
  'chatbot_commerce_inventory_policies','chatbot_commerce_inventory_scan_runs',
  'chatbot_commerce_listing_proposals','chatbot_commerce_listing_rules','chatbot_commerce_listing_snapshots',
  'chatbot_commerce_marketplace_order_lines','chatbot_commerce_marketplace_orders',
  'chatbot_commerce_order_events','chatbot_commerce_order_exception_events',
  'chatbot_commerce_order_exceptions','chatbot_commerce_order_items','chatbot_commerce_orders',
  'chatbot_commerce_return_items','chatbot_commerce_returns','chatbot_commerce_settlement_entries',
  'chatbot_commerce_settlement_reconciliations','chatbot_commerce_shopping_sessions',
  'chatbot_commerce_sync_cursors','chatbot_commerce_unified_order_snapshots',
  'chatbot_commerce_unified_orders','chatbot_commerce_workbench_actions','chatbot_contact_identities',
  'chatbot_conversation_customer_tags','chatbot_customer_conversations','chatbot_customer_tags',
  'chatbot_customers','chatbot_external_bookings','chatbot_fulfilment_items','chatbot_fulfilment_locations',
  'chatbot_fulfilment_order_lines','chatbot_fulfilment_orders','chatbot_fulfilments',
  'chatbot_inbox_conversation_states','chatbot_inbox_message_staff','chatbot_inbox_participants',
  'chatbot_inbox_presence','chatbot_instagram_accounts','chatbot_instagram_oauth_states',
  'chatbot_inventory_adjustments','chatbot_inventory_reservations','chatbot_inventory_stock',
  'chatbot_knowledge_base_article_links','chatbot_knowledge_base_articles','chatbot_knowledge_chunks',
  'chatbot_knowledge_embeddings','chatbot_knowledge_sources','chatbot_marketplace_bulk_batches',
  'chatbot_marketplace_bulk_items','chatbot_marketplace_listings','chatbot_marketplace_write_proposals',
  'chatbot_reply_turns','chatbot_review_requests','chatbot_reviews','chatbot_spend_limits',
  'chatbot_staff_drafts','chatbot_structured_actions','chatbot_voice_calls','chatbot_voice_sessions',
  'chatbot_voice_turns','chatbot_workflow_runs','chatbot_workflow_steps','commerce_bnpl_offers',
  'commerce_coupon_usages','commerce_coupons','commerce_payment_intents','commerce_payment_operations',
  'commerce_payment_webhook_events','commerce_pricing_rules','commerce_rental_bookings',
  'commerce_rental_items','commerce_rental_series','commerce_rental_series_bookings',
  'commerce_shipping_methods','commerce_tax_exemptions','commerce_tax_rates','commerce_tax_zones',
  'widget_chatbot_configs','widget_embed_keys','widget_rate_limits','workforce_agents',
  'workforce_audit_events','workforce_runs','workforce_tasks','workforce_tool_calls'
 ];
 all_tables text[] := not_null_tables || ARRAY[
  'agent_versions','api_audit_logs','api_keys','api_rate_limits','appointment_settings','appointments',
  'audit_logs','campaign_jobs','chatbot_avatars','contacts','content_violations','credit_transactions',
  'crm_category_preferences','flow_executions','flow_test_queue','flows','form_fields','form_submissions',
  'forms','google_calendar_credentials','google_sheets_credentials','incoming_agents','incoming_connections',
  'invoices','knowledge_base','knowledge_chunks','knowledge_processing_queue','lead_activities','lead_notes',
  'lead_stages','leads','notifications','otp_verifications','payment_transactions','payment_webhook_queue',
  'phone_number_rentals','phone_numbers','phone_release_retry_queue','plivo_calls','plivo_phone_numbers',
  'prompt_templates','refresh_tokens','refunds','sip_calls','sip_phone_numbers','sip_trunks','synced_voices',
  'twilio_openai_calls','usage_records','user_addresses','user_feedback','user_knowledge_storage_limits',
  'user_kyc_documents','user_subscriptions','voices','webhook_deliveries','webhook_logs',
  'webhook_subscriptions','webhooks','widget_call_sessions'
 ];
BEGIN
 FOREACH t IN ARRAY all_tables LOOP
  IF to_regclass(format('public.%I', t)) IS NULL THEN
   RAISE NOTICE 'tenant RLS: table % does not exist, skipped', t;
   CONTINUE;
  END IF;
  SELECT c.udt_name INTO col_type FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = t AND c.column_name = 'company_id';
  IF col_type IS NULL THEN
   RAISE NOTICE 'tenant RLS: table % has no company_id column, skipped', t;
   CONTINUE;
  END IF;
  IF col_type = 'uuid' THEN
   company_expr := 'company_id = nullif(current_setting(''app.company_id'', true), '''')::uuid';
  ELSE
   company_expr := 'company_id::text = nullif(current_setting(''app.company_id'', true), '''')';
  END IF;

  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_tenant_boundary', t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO desk_app USING (%s) WITH CHECK (%s)',
   t || '_tenant_boundary', t, company_expr, company_expr);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_app_role_access', t);
  IF app_role <> 'desk_app' THEN
   EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO %I USING (true) WITH CHECK (true)',
    t || '_app_role_access', t, app_role);
  END IF;
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO desk_app', t);

  IF t = ANY (not_null_tables) THEN
   EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE company_id IS NULL)', t) INTO STRICT company_expr;
   IF company_expr = 'true' THEN
    RAISE NOTICE 'tenant RLS: table % has rows with no company_id; NOT NULL not set', t;
   ELSE
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN company_id SET NOT NULL', t);
   END IF;
  END IF;
 END LOOP;
END $rls$;
