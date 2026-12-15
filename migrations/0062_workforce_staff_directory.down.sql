-- Removes only the read-only staff lookup; no data is stored, so rollback loses nothing.
BEGIN;
DROP FUNCTION IF EXISTS public.workforce_list_staff(uuid);
COMMIT;
