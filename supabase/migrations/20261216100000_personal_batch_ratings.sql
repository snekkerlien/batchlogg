ALTER TABLE public.batches
  ADD COLUMN IF NOT EXISTS rating smallint;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'batches_rating_range_check'
      AND conrelid = 'public.batches'::regclass
  ) THEN
    ALTER TABLE public.batches
      ADD CONSTRAINT batches_rating_range_check
      CHECK (rating IS NULL OR rating BETWEEN 1 AND 5);
  END IF;
END
$$;
