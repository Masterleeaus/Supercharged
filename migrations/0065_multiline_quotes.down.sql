-- Roll back application code first. Preserve existing multi-line quote history,
-- creation-key uniqueness and integrity guards. Reapplying 0065 is safe.
BEGIN;
COMMIT;
