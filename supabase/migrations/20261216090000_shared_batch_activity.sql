CREATE TABLE IF NOT EXISTS public.batch_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  activity_type text NOT NULL CHECK (
    activity_type IN (
      'shared_note',
      'tasting_note',
      'batch_note',
      'photo',
      'gravity_reading'
    )
  ),
  content text NOT NULL CHECK (char_length(content) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS batch_activity_batch_created_idx
  ON public.batch_activity (batch_id, created_at DESC);

ALTER TABLE public.batch_activity ENABLE ROW LEVEL SECURITY;
