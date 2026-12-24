-- The planned cold crash (see lib/brewing/coldCrash.ts). Null when none is planned.
ALTER TABLE public.batches
  ADD COLUMN IF NOT EXISTS cold_crash jsonb
  CHECK (cold_crash IS NULL OR jsonb_typeof(cold_crash) = 'object');
