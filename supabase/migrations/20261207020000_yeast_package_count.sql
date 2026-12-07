ALTER TABLE public.recipes
  ADD COLUMN IF NOT EXISTS yeast_package_count integer
  CHECK (yeast_package_count IS NULL OR yeast_package_count > 0);

ALTER TABLE public.batches
  ADD COLUMN IF NOT EXISTS yeast_package_count integer
  CHECK (yeast_package_count IS NULL OR yeast_package_count > 0);
