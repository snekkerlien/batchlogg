-- How an all-grain beer is mashed, fermented and carbonated: temperatures, times, water and pH.
-- One column, since it is always read and copied together with the recipe. Empty when nothing is filled in.
ALTER TABLE public.recipes
  ADD COLUMN IF NOT EXISTS brew_process jsonb
  CHECK (brew_process IS NULL OR (jsonb_typeof(brew_process) = 'object' AND length(brew_process::text) <= 10000));

ALTER TABLE public.batches
  ADD COLUMN IF NOT EXISTS brew_process jsonb
  CHECK (brew_process IS NULL OR (jsonb_typeof(brew_process) = 'object' AND length(brew_process::text) <= 10000));

NOTIFY pgrst, 'reload schema';
