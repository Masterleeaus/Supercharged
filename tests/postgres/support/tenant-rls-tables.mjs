// Tables covered by migrations/0031_tenant_rls_company_tables.sql and the tenant RLS PostgreSQL test
// (issues #127 and #566 to #579). Each group is one child issue. Owner decision 2026-12-13: isolation is
// enforced by PostgreSQL row-level security (RLS), not only in the service layer.
//
// LEGACY_NULLABLE_COMPANY_ID lists the tables whose Drizzle declaration still allows a NULL company_id.
// 0031 does not make those NOT NULL, because older code paths may insert without a company. The candidate
// migrations/candidates/0032_legacy_company_id_not_null.sql does, and the CI test applies it to prove it.

export const TENANT_RLS_GROUPS = {
  // #566 Commerce orders, payments and tax (54)
  566: [
    'chatbot_commerce_approval_actions', 'chatbot_commerce_brand_voice', 'chatbot_commerce_comm_messages',
    'chatbot_commerce_comm_policies', 'chatbot_commerce_comm_threads', 'chatbot_commerce_coupon_usages',
    'chatbot_commerce_coupons', 'chatbot_commerce_credentials', 'chatbot_commerce_escalations',
    'chatbot_commerce_import_runs', 'chatbot_commerce_inventory_conflict_events',
    'chatbot_commerce_inventory_conflicts', 'chatbot_commerce_inventory_mappings',
    'chatbot_commerce_inventory_policies', 'chatbot_commerce_inventory_scan_runs',
    'chatbot_commerce_listing_proposals', 'chatbot_commerce_listing_rules',
    'chatbot_commerce_listing_snapshots', 'chatbot_commerce_marketplace_order_lines',
    'chatbot_commerce_marketplace_orders', 'chatbot_commerce_order_events',
    'chatbot_commerce_order_exception_events', 'chatbot_commerce_order_exceptions',
    'chatbot_commerce_order_items', 'chatbot_commerce_orders', 'chatbot_commerce_return_items',
    'chatbot_commerce_returns', 'chatbot_commerce_settlement_entries',
    'chatbot_commerce_settlement_reconciliations', 'chatbot_commerce_shopping_sessions',
    'chatbot_commerce_sync_cursors', 'chatbot_commerce_unified_order_snapshots',
    'chatbot_commerce_unified_orders', 'chatbot_commerce_workbench_actions', 'chatbot_structured_actions',
    'commerce_bnpl_offers', 'commerce_coupon_usages', 'commerce_coupons', 'commerce_payment_intents',
    'commerce_payment_operations', 'commerce_payment_webhook_events', 'commerce_pricing_rules',
    'commerce_rental_bookings', 'commerce_rental_items', 'commerce_rental_series',
    'commerce_rental_series_bookings', 'commerce_shipping_methods', 'commerce_tax_exemptions',
    'commerce_tax_rates', 'commerce_tax_zones', 'credit_transactions', 'payment_transactions',
    'payment_webhook_queue', 'refunds',
  ],
  // #567 Chatbot commerce carts, checkout and fulfilment (17)
  567: [
    'chatbot_cart_idempotency_keys', 'chatbot_cart_lines', 'chatbot_carts', 'chatbot_checkout_sessions',
    'chatbot_external_bookings', 'chatbot_fulfilment_items', 'chatbot_fulfilment_locations',
    'chatbot_fulfilment_order_lines', 'chatbot_fulfilment_orders', 'chatbot_fulfilments',
    'chatbot_inventory_adjustments', 'chatbot_inventory_reservations', 'chatbot_inventory_stock',
    'chatbot_marketplace_bulk_batches', 'chatbot_marketplace_bulk_items', 'chatbot_marketplace_listings',
    'chatbot_marketplace_write_proposals',
  ],
  // #568 Chatbot knowledge base (8)
  568: [
    'chatbot_knowledge_base_article_links', 'chatbot_knowledge_base_articles', 'chatbot_knowledge_chunks',
    'chatbot_knowledge_embeddings', 'chatbot_knowledge_sources', 'knowledge_base', 'knowledge_chunks',
    'knowledge_processing_queue',
  ],
  // #569 Chatbot inbox, customers and reviews (17)
  569: [
    'chatbot_attachments', 'chatbot_avatars', 'chatbot_canned_responses', 'chatbot_contact_identities',
    'chatbot_conversation_customer_tags', 'chatbot_customer_conversations', 'chatbot_customer_tags',
    'chatbot_customers', 'chatbot_inbox_conversation_states', 'chatbot_inbox_message_staff',
    'chatbot_inbox_participants', 'chatbot_inbox_presence', 'chatbot_reply_turns', 'chatbot_review_requests',
    'chatbot_reviews', 'chatbot_spend_limits', 'chatbot_staff_drafts',
  ],
  // #570 Chatbot bookings, appointments and workflows (10)
  570: [
    'appointment_settings', 'appointments', 'chatbot_appointments', 'chatbot_booking_attempts',
    'chatbot_booking_calendars', 'chatbot_booking_reminders', 'chatbot_booking_settings',
    'chatbot_calendar_secrets', 'chatbot_workflow_runs', 'chatbot_workflow_steps',
  ],
  // #571 Chatbot voice and telephony (16)
  571: [
    'chatbot_voice_calls', 'chatbot_voice_sessions', 'chatbot_voice_turns', 'incoming_agents',
    'incoming_connections', 'phone_number_rentals', 'phone_numbers', 'phone_release_retry_queue',
    'plivo_calls', 'plivo_phone_numbers', 'sip_calls', 'sip_phone_numbers', 'sip_trunks', 'synced_voices',
    'twilio_openai_calls', 'voices',
  ],
  // #572 Chatbot channels (5)
  572: [
    'chatbot_channel_accounts', 'chatbot_channel_outbox', 'chatbot_channel_send_keys',
    'chatbot_instagram_accounts', 'chatbot_instagram_oauth_states',
  ],
  // #573 Widgets (4)
  573: [
    'widget_call_sessions', 'widget_chatbot_configs', 'widget_embed_keys', 'widget_rate_limits',
  ],
  // #574 Flows and forms (6)
  574: [
    'flow_executions', 'flow_test_queue', 'flows', 'form_fields', 'form_submissions', 'forms',
  ],
  // #575 Leads and CRM (6)
  575: [
    'contacts', 'crm_category_preferences', 'lead_activities', 'lead_notes', 'lead_stages', 'leads',
  ],
  // #576 Workforce and agents (7)
  576: [
    'agent_versions', 'prompt_templates', 'workforce_agents', 'workforce_audit_events', 'workforce_runs',
    'workforce_tasks', 'workforce_tool_calls',
  ],
  // #577 Users, auth and subscriptions (8)
  577: [
    'otp_verifications', 'refresh_tokens', 'usage_records', 'user_addresses', 'user_feedback',
    'user_knowledge_storage_limits', 'user_kyc_documents', 'user_subscriptions',
  ],
  // #578 API keys, webhooks and Google connections (9)
  578: [
    'api_audit_logs', 'api_keys', 'api_rate_limits', 'google_calendar_credentials',
    'google_sheets_credentials', 'webhook_deliveries', 'webhook_logs', 'webhook_subscriptions', 'webhooks',
  ],
  // #579 Notifications, audit, campaigns, content and invoices (5)
  579: [
    'audit_logs', 'campaign_jobs', 'content_violations', 'invoices', 'notifications',
  ],
};

export const TENANT_RLS_TABLES = Object.values(TENANT_RLS_GROUPS).flat().sort();

export const LEGACY_NULLABLE_COMPANY_ID = [
  'agent_versions', 'api_audit_logs', 'api_keys', 'api_rate_limits', 'appointment_settings', 'appointments',
  'audit_logs', 'campaign_jobs', 'chatbot_avatars', 'contacts', 'content_violations', 'credit_transactions',
  'crm_category_preferences', 'flow_executions', 'flow_test_queue', 'flows', 'form_fields',
  'form_submissions', 'forms', 'google_calendar_credentials', 'google_sheets_credentials', 'incoming_agents',
  'incoming_connections', 'invoices', 'knowledge_base', 'knowledge_chunks', 'knowledge_processing_queue',
  'lead_activities', 'lead_notes', 'lead_stages', 'leads', 'notifications', 'otp_verifications',
  'payment_transactions', 'payment_webhook_queue', 'phone_number_rentals', 'phone_numbers',
  'phone_release_retry_queue', 'plivo_calls', 'plivo_phone_numbers', 'prompt_templates', 'refresh_tokens',
  'refunds', 'sip_calls', 'sip_phone_numbers', 'sip_trunks', 'synced_voices', 'twilio_openai_calls',
  'usage_records', 'user_addresses', 'user_feedback', 'user_knowledge_storage_limits', 'user_kyc_documents',
  'user_subscriptions', 'voices', 'webhook_deliveries', 'webhook_logs', 'webhook_subscriptions', 'webhooks',
  'widget_call_sessions',
];
