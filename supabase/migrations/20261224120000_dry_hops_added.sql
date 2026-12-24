-- Which dry hops have been added: hop key (see lib/brewing/dryHopSchedule.ts) to the time it was checked off.
ALTER TABLE public.batches
  ADD COLUMN IF NOT EXISTS dry_hops_added jsonb NOT NULL DEFAULT '{}'::jsonb;
