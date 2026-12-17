ALTER TABLE public.brew_day_events
  ADD COLUMN IF NOT EXISTS batch_id uuid REFERENCES public.batches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS brew_day_events_batch_id_idx
  ON public.brew_day_events (batch_id)
  WHERE batch_id IS NOT NULL;
