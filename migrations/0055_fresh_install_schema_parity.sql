-- ============================================================
-- 0055: bring a fresh database up to the columns and tables the app reads (issue #696).
--
-- Why: shared/schema.ts declares 92 columns (85 on legacy tables, 7 on chatbot_conversations) and 5 workforce tables that no migration
-- created. Long-running databases got them from older `drizzle-kit push` runs, so they work; a database
-- built only from this migration chain did not, and sign-in failed with
-- `column "company_id" does not exist` (users, refresh_tokens) on the very first request.
--
-- What it does (additive only, no data changes):
--   1. ADD COLUMN IF NOT EXISTS for every column Drizzle declares and the chain was missing, with the
--      same type, default and NOT NULL as the Drizzle declaration, plus the declared indexes.
--      Legacy company_id columns are NULLABLE, exactly as Drizzle declares them.
--   2. CREATE TABLE IF NOT EXISTS for workforce_runs, workforce_tasks, workforce_tool_calls,
--      workforce_audit_events and workforce_agents, copied from the reviewed drafts
--      migrations/archive/DRAFT_workforce_runs.sql and DRAFT_workforce_agents.sql (no foreign keys,
--      as those drafts and the Drizzle comments say).
--   3. The chatbot_conversations store columns and checks, copied from
--      server/modules/chatbot/db/migrations-draft/0055_conversation_store_columns.sql.
--   4. The 43 indexes shared/schema.ts declares on older tables (call, campaign, credit and refresh-token
--      lookups), so a fresh install performs like an upgraded one.
--   5. Row-level security for the 63 tables in 0031's list that only get company_id here. 0031 runs
--      earlier in the chain and skipped them on a fresh database ("no company_id column"); this step
--      applies the same policies and grants 0031 applies, with the same names, so the result is the
--      same as on an upgraded database. tests/infrastructure/fresh-install-schema-parity.test.mjs keeps
--      this list inside 0031's list.
--
-- Placement: appended after 0054, so the published journal entries do not move. Nothing between 0031
-- and 0054 reads these columns (a fresh chain with this file earlier and one with it here give the same
-- schema apart from step 5's policies). On a database that already has all this every statement is a
-- no-op, and step 5 re-creates the policies 0031 already made there.
--
-- Checked by scripts/check-schema-drift.mjs, which fails CI when a Drizzle table or column is missing
-- from a database built only from the migration chain.
-- Reverse with 0055_fresh_install_schema_parity.down.sql (see that file for what it keeps).
-- ============================================================

-- 1. Legacy columns ------------------------------------------------------------------------
ALTER TABLE public.agent_versions ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "agent_versions_company_id_idx" ON public."agent_versions" USING btree ("company_id");
ALTER TABLE public.agents ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "agents_company_id_idx" ON public."agents" USING btree ("company_id");
ALTER TABLE public.api_audit_logs ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "api_audit_logs_company_id_idx" ON public."api_audit_logs" USING btree ("company_id");
ALTER TABLE public.api_keys ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "api_keys_company_id_idx" ON public."api_keys" USING btree ("company_id");
ALTER TABLE public.api_rate_limits ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "api_rate_limits_company_id_idx" ON public."api_rate_limits" USING btree ("company_id");
ALTER TABLE public.appointment_settings ADD COLUMN IF NOT EXISTS "sync_to_google_calendar" boolean DEFAULT false NOT NULL;
ALTER TABLE public.appointment_settings ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "appointment_settings_company_id_idx" ON public."appointment_settings" USING btree ("company_id");
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS "status_reason" varchar(500);
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS "google_calendar_event_id" varchar(255);
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "appointments_company_id_idx" ON public."appointments" USING btree ("company_id");
ALTER TABLE public.calls ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "calls_company_id_idx" ON public."calls" USING btree ("company_id");
ALTER TABLE public.campaign_jobs ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "campaign_jobs_company_id_idx" ON public."campaign_jobs" USING btree ("company_id");
ALTER TABLE public.campaigns ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "campaigns_company_id_idx" ON public."campaigns" USING btree ("company_id");
ALTER TABLE public.chatbots ADD COLUMN IF NOT EXISTS "is_booking_assistant" boolean DEFAULT false NOT NULL;
ALTER TABLE public.chatbots ADD COLUMN IF NOT EXISTS "booking_assistant_conditions" jsonb;
ALTER TABLE public.chatbots ADD COLUMN IF NOT EXISTS "booking_assistant_iframe" text;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "contacts_company_id_idx" ON public."contacts" USING btree ("company_id");
ALTER TABLE public.content_violations ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "content_violations_company_id_idx" ON public."content_violations" USING btree ("company_id");
ALTER TABLE public.credit_transactions ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "credit_transactions_company_id_idx" ON public."credit_transactions" USING btree ("company_id");
ALTER TABLE public.crm_category_preferences ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "crm_category_preferences_company_id_idx" ON public."crm_category_preferences" USING btree ("company_id");
ALTER TABLE public.flow_executions ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "flow_executions_company_id_idx" ON public."flow_executions" USING btree ("company_id");
ALTER TABLE public.flow_test_queue ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "flow_test_queue_company_id_idx" ON public."flow_test_queue" USING btree ("company_id");
ALTER TABLE public.flows ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "flows_company_id_idx" ON public."flows" USING btree ("company_id");
ALTER TABLE public.form_fields ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "form_fields_company_id_idx" ON public."form_fields" USING btree ("company_id");
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "form_submissions_company_id_idx" ON public."form_submissions" USING btree ("company_id");
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "forms_company_id_idx" ON public."forms" USING btree ("company_id");
ALTER TABLE public.google_calendar_credentials ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "google_calendar_credentials_company_id_idx" ON public."google_calendar_credentials" USING btree ("company_id");
ALTER TABLE public.google_sheets_credentials ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "google_sheets_credentials_company_id_idx" ON public."google_sheets_credentials" USING btree ("company_id");
ALTER TABLE public.incoming_agents ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "incoming_agents_company_id_idx" ON public."incoming_agents" USING btree ("company_id");
ALTER TABLE public.incoming_connections ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "incoming_connections_company_id_idx" ON public."incoming_connections" USING btree ("company_id");
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "invoices_company_id_idx" ON public."invoices" USING btree ("company_id");
ALTER TABLE public.knowledge_base ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "knowledge_base_company_id_idx" ON public."knowledge_base" USING btree ("company_id");
ALTER TABLE public.knowledge_chunks ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "knowledge_chunks_company_id_idx" ON public."knowledge_chunks" USING btree ("company_id");
ALTER TABLE public.knowledge_processing_queue ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "knowledge_processing_queue_company_id_idx" ON public."knowledge_processing_queue" USING btree ("company_id");
ALTER TABLE public.lead_activities ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "lead_activities_company_id_idx" ON public."lead_activities" USING btree ("company_id");
ALTER TABLE public.lead_notes ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "lead_notes_company_id_idx" ON public."lead_notes" USING btree ("company_id");
ALTER TABLE public.lead_stages ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "lead_stages_company_id_idx" ON public."lead_stages" USING btree ("company_id");
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "leads_company_id_idx" ON public."leads" USING btree ("company_id");
ALTER TABLE public.webhook_deliveries ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "webhook_deliveries_company_id_idx" ON public."webhook_deliveries" USING btree ("company_id");
ALTER TABLE public.webhooks ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "webhooks_company_id_idx" ON public."webhooks" USING btree ("company_id");
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "notifications_company_id_idx" ON public."notifications" USING btree ("company_id");
ALTER TABLE public.otp_verifications ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "otp_verifications_company_id_idx" ON public."otp_verifications" USING btree ("company_id");
ALTER TABLE public.payment_transactions ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "payment_transactions_company_id_idx" ON public."payment_transactions" USING btree ("company_id");
ALTER TABLE public.payment_webhook_queue ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "payment_webhook_queue_company_id_idx" ON public."payment_webhook_queue" USING btree ("company_id");
ALTER TABLE public.phone_number_rentals ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "phone_number_rentals_company_id_idx" ON public."phone_number_rentals" USING btree ("company_id");
ALTER TABLE public.phone_numbers ADD COLUMN IF NOT EXISTS "credentials_synced_at" timestamp;
ALTER TABLE public.phone_numbers ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "phone_numbers_company_id_idx" ON public."phone_numbers" USING btree ("company_id");
ALTER TABLE public.phone_release_retry_queue ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "phone_release_retry_queue_company_id_idx" ON public."phone_release_retry_queue" USING btree ("company_id");
ALTER TABLE public.plivo_calls ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "plivo_calls_company_id_idx" ON public."plivo_calls" USING btree ("company_id");
ALTER TABLE public.plivo_phone_numbers ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "plivo_phone_numbers_company_id_idx" ON public."plivo_phone_numbers" USING btree ("company_id");
ALTER TABLE public.prompt_templates ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "prompt_templates_company_id_idx" ON public."prompt_templates" USING btree ("company_id");
ALTER TABLE public.refresh_tokens ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "refresh_tokens_company_id_idx" ON public."refresh_tokens" USING btree ("company_id");
ALTER TABLE public.refunds ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "refunds_company_id_idx" ON public."refunds" USING btree ("company_id");
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "sip_trunk_id" varchar;
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "openai_call_id" varchar(255);
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "elevenlabs_conversation_id" varchar(255);
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "credits_used" numeric(10, 2) DEFAULT '0';
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "recording_url" text;
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "transcript" jsonb;
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "ai_summary" text;
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "sentiment" varchar(50);
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "classification" varchar(50);
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "sip_headers" jsonb;
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "metadata" jsonb;
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "answered_at" timestamp;
ALTER TABLE public.sip_calls ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "sip_calls_company_id_idx" ON public."sip_calls" USING btree ("company_id");
CREATE INDEX IF NOT EXISTS "sip_calls_elevenlabs_conversation_id_idx" ON public."sip_calls" USING btree ("elevenlabs_conversation_id");
ALTER TABLE public.sip_phone_numbers ADD COLUMN IF NOT EXISTS "eleven_labs_credential_id" varchar;
ALTER TABLE public.sip_phone_numbers ADD COLUMN IF NOT EXISTS "credentials_synced_at" timestamp;
ALTER TABLE public.sip_phone_numbers ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "sip_phone_numbers_company_id_idx" ON public."sip_phone_numbers" USING btree ("company_id");
ALTER TABLE public.sip_trunks ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "sip_trunks_company_id_idx" ON public."sip_trunks" USING btree ("company_id");
ALTER TABLE public.synced_voices ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "synced_voices_company_id_idx" ON public."synced_voices" USING btree ("company_id");
ALTER TABLE public.tools ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "tools_company_id_idx" ON public."tools" USING btree ("company_id");
ALTER TABLE public.twilio_openai_calls ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "twilio_openai_calls_company_id_idx" ON public."twilio_openai_calls" USING btree ("company_id");
ALTER TABLE public.usage_records ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "usage_records_company_id_idx" ON public."usage_records" USING btree ("company_id");
ALTER TABLE public.user_addresses ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "user_addresses_company_id_idx" ON public."user_addresses" USING btree ("company_id");
ALTER TABLE public.user_feedback ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "user_feedback_company_id_idx" ON public."user_feedback" USING btree ("company_id");
ALTER TABLE public.user_knowledge_storage_limits ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "user_knowledge_storage_limits_company_id_idx" ON public."user_knowledge_storage_limits" USING btree ("company_id");
ALTER TABLE public.user_kyc_documents ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "user_kyc_documents_company_id_idx" ON public."user_kyc_documents" USING btree ("company_id");
ALTER TABLE public.user_subscriptions ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "user_subscriptions_company_id_idx" ON public."user_subscriptions" USING btree ("company_id");
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "users_company_id_idx" ON public."users" USING btree ("company_id");
ALTER TABLE public.voices ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "voices_company_id_idx" ON public."voices" USING btree ("company_id");
ALTER TABLE public.webhook_logs ADD COLUMN IF NOT EXISTS "company_id" uuid;
ALTER TABLE public.webhook_logs ADD COLUMN IF NOT EXISTS "delivery_status" text;
CREATE INDEX IF NOT EXISTS "webhook_logs_company_id_idx" ON public."webhook_logs" USING btree ("company_id");
ALTER TABLE public.webhook_subscriptions ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "webhook_subscriptions_company_id_idx" ON public."webhook_subscriptions" USING btree ("company_id");
ALTER TABLE public.widget_call_sessions ADD COLUMN IF NOT EXISTS "company_id" uuid;
CREATE INDEX IF NOT EXISTS "widget_call_sessions_company_id_idx" ON public."widget_call_sessions" USING btree ("company_id");

-- Foreign keys Drizzle declares on two of the new columns. Added only when missing (Postgres keeps
-- names to 63 characters, so the long Drizzle name is matched by its truncated form).
DO $fk$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.sip_calls'::regclass
   AND conname = 'sip_calls_sip_trunk_id_sip_trunks_id_fk') THEN
  ALTER TABLE public.sip_calls ADD CONSTRAINT sip_calls_sip_trunk_id_sip_trunks_id_fk
   FOREIGN KEY (sip_trunk_id) REFERENCES public.sip_trunks(id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.sip_phone_numbers'::regclass
   AND conname = left('sip_phone_numbers_eleven_labs_credential_id_eleven_labs_credentials_id_fk', 63)) THEN
  EXECUTE format('ALTER TABLE public.sip_phone_numbers ADD CONSTRAINT %I FOREIGN KEY (eleven_labs_credential_id) '
   'REFERENCES public.eleven_labs_credentials(id) ON DELETE SET NULL',
   left('sip_phone_numbers_eleven_labs_credential_id_eleven_labs_credentials_id_fk', 63));
 END IF;
END $fk$;

-- 2. Workforce runtime tables (server/workforce/runtime/pg-store.ts, server/workforce/pg-roster.ts) -----
-- 'workforce.export' is in the kind check because server/workforce/runtime/export.ts writes it.
CREATE TABLE IF NOT EXISTS public.workforce_runs (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id            uuid NOT NULL,
  status                varchar(24) NOT NULL,
  version               integer NOT NULL DEFAULT 1 CONSTRAINT workforce_runs_version_check CHECK (version >= 1),
  team                  jsonb NOT NULL,
  path                  jsonb NOT NULL DEFAULT '[]'::jsonb,
  delegations           jsonb NOT NULL DEFAULT '[]'::jsonb,
  limits                jsonb NOT NULL,
  budget_max_tokens     integer NOT NULL,
  budget_max_tool_calls integer NOT NULL,
  budget_tokens_used    integer NOT NULL DEFAULT 0,
  budget_tool_calls     integer NOT NULL DEFAULT 0,
  retry                 jsonb NOT NULL,
  pending_approval      jsonb,
  reason                text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workforce_runs_status_check CHECK (status IN (
    'queued', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled', 'budget_exhausted'))
);
CREATE INDEX IF NOT EXISTS workforce_runs_company_status_idx ON public.workforce_runs (company_id, status);
CREATE INDEX IF NOT EXISTS workforce_runs_company_created_idx ON public.workforce_runs (company_id, created_at);

CREATE TABLE IF NOT EXISTS public.workforce_tasks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL,
  run_id      uuid NOT NULL,
  role_id     varchar(128) NOT NULL,
  status      varchar(24) NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workforce_tasks_company_run_idx ON public.workforce_tasks (company_id, run_id);

CREATE TABLE IF NOT EXISTS public.workforce_tool_calls (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL,
  run_id        uuid NOT NULL,
  attempt       integer NOT NULL DEFAULT 1 CONSTRAINT workforce_tool_calls_attempt_check CHECK (attempt >= 1),
  tool_name     varchar(128) NOT NULL,
  params_sha256 varchar(64) NOT NULL,
  outcome       varchar(24) NOT NULL,
  reason        text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workforce_tool_calls_outcome_check CHECK (outcome IN (
    'executed', 'failed', 'awaiting_approval', 'refused'))
);
CREATE INDEX IF NOT EXISTS workforce_tool_calls_company_run_idx ON public.workforce_tool_calls (company_id, run_id, created_at);

CREATE TABLE IF NOT EXISTS public.workforce_audit_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq         serial NOT NULL UNIQUE,
  company_id  uuid NOT NULL,
  run_id      uuid,
  kind        varchar(32) NOT NULL,
  actor       varchar(128),
  outcome     varchar(32),
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workforce_audit_events_kind_check CHECK (kind IN (
    'run.created', 'run.status', 'run.retry', 'run.handoff', 'run.delegation',
    'run.delegation_closed', 'run.approval_resumed', 'tool.decision', 'tool.execution',
    'workforce.export'))
);
CREATE INDEX IF NOT EXISTS workforce_audit_events_company_run_idx ON public.workforce_audit_events (company_id, run_id, seq);

CREATE TABLE IF NOT EXISTS public.workforce_agents (
  id          text NOT NULL,
  company_id  uuid NOT NULL,
  role_id     text NOT NULL,
  team_id     text,
  channels    jsonb NOT NULL DEFAULT '[]'::jsonb,
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  autonomy    text NOT NULL,
  status      text NOT NULL DEFAULT 'active',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, id),
  CONSTRAINT workforce_agents_autonomy_check CHECK (autonomy IN ('assist', 'suggest', 'auto', 'predictive')),
  CONSTRAINT workforce_agents_status_check CHECK (status IN ('active', 'paused', 'retired'))
);
CREATE INDEX IF NOT EXISTS workforce_agents_company_idx ON public.workforce_agents (company_id);

-- 3. Conversation store columns (draft 0055 for the chatbot module) -----------------------------
ALTER TABLE public.chatbot_conversations ADD COLUMN IF NOT EXISTS status varchar(16) NOT NULL DEFAULT 'open';
ALTER TABLE public.chatbot_conversations ADD COLUMN IF NOT EXISTS handler varchar(8) NOT NULL DEFAULT 'ai';
ALTER TABLE public.chatbot_conversations ADD COLUMN IF NOT EXISTS merged_into_id varchar;
ALTER TABLE public.chatbot_conversations ADD COLUMN IF NOT EXISTS summary text;
ALTER TABLE public.chatbot_conversations ADD COLUMN IF NOT EXISTS summary_updated_at timestamp;
ALTER TABLE public.chatbot_conversations ADD COLUMN IF NOT EXISTS customer_id varchar(191);
ALTER TABLE public.chatbot_conversations ADD COLUMN IF NOT EXISTS external_thread_id varchar(191);

ALTER TABLE public.chatbot_conversations DROP CONSTRAINT IF EXISTS chatbot_conversations_status_check;
ALTER TABLE public.chatbot_conversations ADD CONSTRAINT chatbot_conversations_status_check
  CHECK (status IN ('open', 'archived', 'merged'));
ALTER TABLE public.chatbot_conversations DROP CONSTRAINT IF EXISTS chatbot_conversations_handler_check;
ALTER TABLE public.chatbot_conversations ADD CONSTRAINT chatbot_conversations_handler_check
  CHECK (handler IN ('ai', 'human'));
-- A merged row names its target, and only a merged row does.
ALTER TABLE public.chatbot_conversations DROP CONSTRAINT IF EXISTS chatbot_conversations_merged_state_check;
ALTER TABLE public.chatbot_conversations ADD CONSTRAINT chatbot_conversations_merged_state_check
  CHECK ((status = 'merged') = (merged_into_id IS NOT NULL));
-- A merge target must be in the same company. MATCH SIMPLE skips the check while merged_into_id is null.
ALTER TABLE public.chatbot_conversations DROP CONSTRAINT IF EXISTS chatbot_conversations_company_merged_into_fk;
ALTER TABLE public.chatbot_conversations ADD CONSTRAINT chatbot_conversations_company_merged_into_fk
  FOREIGN KEY (company_id, merged_into_id) REFERENCES public.chatbot_conversations (company_id, id);
CREATE INDEX IF NOT EXISTS chatbot_conversations_company_status_idx
  ON public.chatbot_conversations (company_id, status, last_activity_at);

-- 4. Indexes shared/schema.ts declares on older columns that no migration created ---------------------
CREATE INDEX IF NOT EXISTS "calls_user_id_idx" ON public."calls" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "calls_campaign_id_idx" ON public."calls" USING btree ("campaign_id");
CREATE INDEX IF NOT EXISTS "calls_contact_id_idx" ON public."calls" USING btree ("contact_id");
CREATE INDEX IF NOT EXISTS "calls_status_idx" ON public."calls" USING btree ("status");
CREATE INDEX IF NOT EXISTS "calls_created_at_idx" ON public."calls" USING btree ("created_at");
CREATE INDEX IF NOT EXISTS "calls_twilio_sid_idx" ON public."calls" USING btree ("twilio_sid");
CREATE INDEX IF NOT EXISTS "calls_elevenlabs_conversation_id_idx" ON public."calls" USING btree ("elevenlabs_conversation_id");
CREATE INDEX IF NOT EXISTS "calls_agent_id_idx" ON public."calls" USING btree ("agent_id");
CREATE INDEX IF NOT EXISTS "campaigns_user_id_idx" ON public."campaigns" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "campaigns_status_idx" ON public."campaigns" USING btree ("status");
CREATE INDEX IF NOT EXISTS "campaigns_deleted_at_idx" ON public."campaigns" USING btree ("deleted_at");
CREATE INDEX IF NOT EXISTS "campaigns_agent_id_idx" ON public."campaigns" USING btree ("agent_id");
CREATE INDEX IF NOT EXISTS "contacts_campaign_id_idx" ON public."contacts" USING btree ("campaign_id");
CREATE INDEX IF NOT EXISTS "contacts_status_idx" ON public."contacts" USING btree ("status");
CREATE INDEX IF NOT EXISTS "credit_transactions_user_id_idx" ON public."credit_transactions" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "credit_transactions_created_at_idx" ON public."credit_transactions" USING btree ("created_at");
CREATE INDEX IF NOT EXISTS "agents_user_id_idx" ON public."incoming_agents" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "agents_credential_id_idx" ON public."incoming_agents" USING btree ("eleven_labs_credential_id");
CREATE INDEX IF NOT EXISTS "agents_eleven_labs_agent_id_idx" ON public."incoming_agents" USING btree ("eleven_labs_agent_id");
CREATE INDEX IF NOT EXISTS "phone_numbers_user_id_idx" ON public."phone_numbers" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "phone_numbers_status_idx" ON public."phone_numbers" USING btree ("status");
CREATE INDEX IF NOT EXISTS "phone_numbers_next_billing_date_idx" ON public."phone_numbers" USING btree ("next_billing_date");
CREATE INDEX IF NOT EXISTS "plivo_calls_user_id_idx" ON public."plivo_calls" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "plivo_calls_campaign_id_idx" ON public."plivo_calls" USING btree ("campaign_id");
CREATE INDEX IF NOT EXISTS "plivo_calls_contact_id_idx" ON public."plivo_calls" USING btree ("contact_id");
CREATE INDEX IF NOT EXISTS "plivo_calls_status_idx" ON public."plivo_calls" USING btree ("status");
CREATE INDEX IF NOT EXISTS "plivo_calls_created_at_idx" ON public."plivo_calls" USING btree ("created_at");
CREATE INDEX IF NOT EXISTS "plivo_calls_plivo_call_uuid_idx" ON public."plivo_calls" USING btree ("plivo_call_uuid");
CREATE INDEX IF NOT EXISTS "refresh_tokens_user_id_idx" ON public."refresh_tokens" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "refresh_tokens_expires_at_idx" ON public."refresh_tokens" USING btree ("expires_at");
CREATE INDEX IF NOT EXISTS "sip_calls_user_id_idx" ON public."sip_calls" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "sip_calls_campaign_id_idx" ON public."sip_calls" USING btree ("campaign_id");
CREATE INDEX IF NOT EXISTS "sip_calls_contact_id_idx" ON public."sip_calls" USING btree ("contact_id");
CREATE INDEX IF NOT EXISTS "sip_calls_status_idx" ON public."sip_calls" USING btree ("status");
CREATE INDEX IF NOT EXISTS "sip_calls_created_at_idx" ON public."sip_calls" USING btree ("created_at");
CREATE INDEX IF NOT EXISTS "sip_calls_external_call_id_idx" ON public."sip_calls" USING btree ("external_call_id");
CREATE INDEX IF NOT EXISTS "twilio_openai_calls_user_id_idx" ON public."twilio_openai_calls" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "twilio_openai_calls_campaign_id_idx" ON public."twilio_openai_calls" USING btree ("campaign_id");
CREATE INDEX IF NOT EXISTS "twilio_openai_calls_contact_id_idx" ON public."twilio_openai_calls" USING btree ("contact_id");
CREATE INDEX IF NOT EXISTS "twilio_openai_calls_status_idx" ON public."twilio_openai_calls" USING btree ("status");
CREATE INDEX IF NOT EXISTS "twilio_openai_calls_created_at_idx" ON public."twilio_openai_calls" USING btree ("created_at");
CREATE INDEX IF NOT EXISTS "twilio_openai_calls_twilio_call_sid_idx" ON public."twilio_openai_calls" USING btree ("twilio_call_sid");
-- One credit ledger reference is booked once per user. On an older database that somehow holds a
-- duplicate, the index is left out with a NOTICE instead of failing the deploy; the drift check then
-- reports it as missing so it gets cleaned up deliberately.
DO $uniq$ BEGIN
 CREATE UNIQUE INDEX IF NOT EXISTS credit_transactions_user_reference_unique
  ON public.credit_transactions USING btree (user_id, reference) WHERE reference IS NOT NULL;
EXCEPTION WHEN unique_violation THEN
 RAISE NOTICE '0055: credit_transactions has duplicate (user_id, reference) rows; unique index not created';
END $uniq$;

-- 5. Row-level security for the tables 0031 skipped on a fresh database ---------------------------------
-- Same statements as 0031's loop, for the tables in 0031's list that only get company_id in step 1 or 2.
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Tenant RLS requires restricted desk_app (migration 0018a)';
 END IF;
END $guard$;

DO $rls$
DECLARE
 t text;
 col_type text;
 company_expr text;
 app_role text := current_user;
 rls_tables text[] := ARRAY[
  'agent_versions','api_audit_logs','api_keys','api_rate_limits','appointment_settings','appointments',
  'campaign_jobs','contacts','content_violations','credit_transactions','crm_category_preferences',
  'flow_executions','flow_test_queue','flows','form_fields','form_submissions','forms',
  'google_calendar_credentials','google_sheets_credentials','incoming_agents','incoming_connections',
  'invoices','knowledge_base','knowledge_chunks','knowledge_processing_queue','lead_activities',
  'lead_notes','lead_stages','leads','notifications','otp_verifications','payment_transactions',
  'payment_webhook_queue','phone_number_rentals','phone_numbers','phone_release_retry_queue',
  'plivo_calls','plivo_phone_numbers','prompt_templates','refresh_tokens','refunds','sip_calls',
  'sip_phone_numbers','sip_trunks','synced_voices','twilio_openai_calls','usage_records',
  'user_addresses','user_feedback','user_knowledge_storage_limits','user_kyc_documents',
  'user_subscriptions','voices','webhook_deliveries','webhook_logs','webhook_subscriptions','webhooks',
  'widget_call_sessions','workforce_agents','workforce_audit_events','workforce_runs','workforce_tasks',
  'workforce_tool_calls'
 ];
BEGIN
 FOREACH t IN ARRAY rls_tables LOOP
  SELECT c.udt_name INTO col_type FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = t AND c.column_name = 'company_id';
  IF col_type IS NULL THEN
   RAISE NOTICE '0055 tenant RLS: table % has no company_id column, skipped', t;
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
 END LOOP;
END $rls$;
