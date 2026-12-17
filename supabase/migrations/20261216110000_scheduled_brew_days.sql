CREATE TABLE IF NOT EXISTS public.brew_day_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipe_id uuid REFERENCES public.recipes(id) ON DELETE SET NULL,
  recipe_snapshot jsonb NOT NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (ends_at <= starts_at + interval '24 hours')
);

CREATE INDEX IF NOT EXISTS brew_day_events_host_start_idx
  ON public.brew_day_events (host_id, starts_at);

CREATE TABLE IF NOT EXISTS public.brew_day_participants (
  event_id uuid NOT NULL REFERENCES public.brew_day_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('host', 'invited', 'accepted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

CREATE INDEX IF NOT EXISTS brew_day_participants_user_status_idx
  ON public.brew_day_participants (user_id, status);

CREATE TABLE IF NOT EXISTS public.brew_day_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.brew_day_events(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_type text NOT NULL CHECK (
    activity_type IN ('note', 'tasting_note', 'measurement', 'photo')
  ),
  content text NOT NULL CHECK (char_length(content) <= 2000),
  object_path text,
  content_type text,
  size_bytes integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (activity_type = 'photo' AND object_path IS NOT NULL AND content_type IS NOT NULL)
    OR (activity_type <> 'photo' AND object_path IS NULL AND content_type IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS brew_day_activity_event_created_idx
  ON public.brew_day_activity (event_id, created_at DESC);

ALTER TABLE public.brew_day_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brew_day_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brew_day_activity ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.community_notifications
  ADD COLUMN IF NOT EXISTS target_id uuid;
