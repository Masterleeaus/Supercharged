-- ============================================================
-- CANDIDATE 0032 (not in scripts/run-safe-migration.mjs): company_id NOT NULL on the older tables whose
-- Drizzle declaration still allows NULL (issues #127, #566 to #579).
-- Applied only by the disposable tenant RLS CI fixture, which proves it works with 0031.
-- Promote it only after (1) every insert path to these tables sets company_id, (2) existing NULL rows are
-- backfilled from their owner's company, and (3) the Drizzle declarations gain .notNull(). A table that
-- still has NULL rows is skipped with a NOTICE, so a run never fails on old data.
-- ============================================================
DO $not_null$
DECLARE
 t text;
 has_nulls boolean;
 legacy_tables text[] := ARRAY[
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
 FOREACH t IN ARRAY legacy_tables LOOP
  IF to_regclass(format('public.%I', t)) IS NULL THEN CONTINUE; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = t AND c.column_name = 'company_id') THEN CONTINUE; END IF;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE company_id IS NULL)', t) INTO STRICT has_nulls;
  IF has_nulls THEN
   RAISE NOTICE 'candidate 0032: table % has rows with no company_id; NOT NULL not set', t;
  ELSE
   EXECUTE format('ALTER TABLE public.%I ALTER COLUMN company_id SET NOT NULL', t);
  END IF;
 END LOOP;
END $not_null$;
