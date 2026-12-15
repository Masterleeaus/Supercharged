BEGIN;
SET LOCAL row_security=off;
LOCK TABLE public.smart_task_calendar_cursors IN ACCESS EXCLUSIVE MODE;
DO $guard$ BEGIN
 IF EXISTS(SELECT 1 FROM public.smart_task_calendar_cursors) THEN
  RAISE EXCEPTION 'Cannot remove nonempty Smart Task calendar cursors' USING ERRCODE='55000';
 END IF;
END $guard$;
DROP TABLE public.smart_task_calendar_cursors;
DROP FUNCTION public.guard_smart_task_calendar_cursor();
COMMIT;
