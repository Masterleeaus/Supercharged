-- #471/#252: login secrets are not business records. Earlier company RLS
-- migrations granted desk_app access to OTP and refresh rows by company.
-- Preserve legacy auth writers; deny the restricted business role entirely.
-- The existing safe runner executes this file in a transaction.
DO $guard$
DECLARE t text; cols text;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app'
    AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcanlogin)
    OR current_user='desk_app'
 THEN RAISE EXCEPTION 'Credential boundary requires restricted desk_app'; END IF;

 FOREACH t IN ARRAY ARRAY['otp_verifications','refresh_tokens','user_two_step',
   'user_two_step_backup_codes','two_step_challenges','company_invitations'] LOOP
   IF to_regclass(format('public.%I',t)) IS NULL THEN
     RAISE EXCEPTION 'Missing canonical credential table: %',t;
   END IF;
   SELECT string_agg(quote_ident(attname),',' ORDER BY attnum) INTO cols
     FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',t))
       AND attnum>0 AND NOT attisdropped;
   -- Revoke both table and separately granted column privileges. Inherited
   -- privileges are not silently changed: the effective-access check fails.
   EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC,desk_app',t);
   EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM PUBLIC,desk_app',cols,t);
   IF has_table_privilege('desk_app',format('public.%I',t),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR has_any_column_privilege('desk_app',format('public.%I',t),'SELECT,INSERT,UPDATE,REFERENCES')
   THEN RAISE EXCEPTION 'Effective desk_app credential privilege remains: %',t; END IF;
 END LOOP;

 -- Keep the identity directory intact. A table-level/inherited users grant
 -- cannot be safely narrowed without inspecting its consumers; fail closed.
 REVOKE ALL PRIVILEGES (password) ON TABLE public.users FROM PUBLIC,desk_app;
 IF has_column_privilege('desk_app','public.users','password','SELECT,INSERT,UPDATE,REFERENCES')
 THEN RAISE EXCEPTION 'Effective desk_app users.password privilege remains'; END IF;
END $guard$;
