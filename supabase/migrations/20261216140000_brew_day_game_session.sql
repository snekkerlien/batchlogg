CREATE TABLE IF NOT EXISTS public.brew_day_step_progress (
  event_id uuid NOT NULL REFERENCES public.brew_day_events(id) ON DELETE CASCADE,
  step_id text NOT NULL CHECK (char_length(step_id) BETWEEN 1 AND 64),
  completed_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  completed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, step_id)
);

ALTER TABLE public.brew_day_step_progress ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.brew_day_participants
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

ALTER TABLE public.brew_day_events
  ADD COLUMN IF NOT EXISTS timer_step_id text
    CHECK (timer_step_id IS NULL OR char_length(timer_step_id) BETWEEN 1 AND 64),
  ADD COLUMN IF NOT EXISTS timer_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS timer_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS timer_started_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.brew_day_activity
  DROP CONSTRAINT IF EXISTS brew_day_activity_activity_type_check;

ALTER TABLE public.brew_day_activity
  ADD CONSTRAINT brew_day_activity_activity_type_check
  CHECK (activity_type IN ('note', 'tasting_note', 'measurement', 'photo', 'step', 'timer'));
