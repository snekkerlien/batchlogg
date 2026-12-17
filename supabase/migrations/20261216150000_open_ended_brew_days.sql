-- Brew Days no longer have a scheduled end. ends_at is NULL while the Brew Day is open
-- and is set when the host ends it.
DO $$
DECLARE
  constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'public.brew_day_events'::regclass
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%ends_at%'
  LOOP
    EXECUTE format('ALTER TABLE public.brew_day_events DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE public.brew_day_events
  ALTER COLUMN ends_at DROP NOT NULL;

ALTER TABLE public.brew_day_events
  ADD CONSTRAINT brew_day_events_ends_after_start
  CHECK (ends_at IS NULL OR ends_at >= starts_at);

UPDATE public.brew_day_events
SET ends_at = NULL
WHERE ends_at > now();
