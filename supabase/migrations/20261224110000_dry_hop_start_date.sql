-- The day the brewer starts dry hopping. The dates of the remaining additions are worked out from
-- batches.dry_hops, so they follow later changes to the hops.
ALTER TABLE public.batches
  ADD COLUMN IF NOT EXISTS dry_hop_startdate date;
