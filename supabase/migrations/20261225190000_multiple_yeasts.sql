-- More than one yeast in a recipe or batch. "yeast" still holds the names, separated by commas, and
-- "yeast_package_count" the total, so this is only filled in when there are at least two.
ALTER TABLE public.recipes
  ADD COLUMN IF NOT EXISTS yeasts jsonb
  CHECK (yeasts IS NULL OR (jsonb_typeof(yeasts) = 'array' AND jsonb_array_length(yeasts) <= 20));

ALTER TABLE public.batches
  ADD COLUMN IF NOT EXISTS yeasts jsonb
  CHECK (yeasts IS NULL OR (jsonb_typeof(yeasts) = 'array' AND jsonb_array_length(yeasts) <= 20));

NOTIFY pgrst, 'reload schema';
