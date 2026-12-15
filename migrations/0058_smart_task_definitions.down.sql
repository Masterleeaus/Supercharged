-- Refuse to erase version history, including under a role subject to forced RLS.
BEGIN;
SET LOCAL row_security = off;
LOCK TABLE public.smart_task_heads,public.smart_task_definitions IN ACCESS EXCLUSIVE MODE;
DO $guard$ BEGIN
 IF EXISTS (SELECT 1 FROM public.smart_task_heads) OR EXISTS (SELECT 1 FROM public.smart_task_definitions) THEN
  RAISE EXCEPTION 'Cannot remove nonempty Smart Task definitions' USING ERRCODE='55000';
 END IF;
END $guard$;
ALTER TABLE public.smart_task_heads DROP CONSTRAINT smart_task_head_version_fk;
DROP TABLE public.smart_task_definitions;
DROP TABLE public.smart_task_heads;
DROP FUNCTION public.guard_smart_task_head();
COMMIT;
