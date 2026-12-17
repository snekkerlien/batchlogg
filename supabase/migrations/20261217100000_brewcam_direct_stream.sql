ALTER TABLE public.connect_devices
  DROP CONSTRAINT IF EXISTS connect_devices_kind_check;

ALTER TABLE public.connect_devices
  ADD CONSTRAINT connect_devices_kind_check
  CHECK (kind IN ('tilt', 'ispindel', 'gravitymon', 'brewfather', 'other'));

CREATE TABLE IF NOT EXISTS public.brewcam_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.batches (id) ON DELETE CASCADE,
  connect_session_id uuid NOT NULL REFERENCES public.connect_sessions (id) ON DELETE CASCADE,
  camera_name text NOT NULL CHECK (char_length(camera_name) BETWEEN 1 AND 80),
  viewer_id uuid,
  offer jsonb,
  answer jsonb,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CONSTRAINT brewcam_offer_shape CHECK (
    offer IS NULL OR (jsonb_typeof(offer) = 'object' AND offer->>'type' = 'offer')
  ),
  CONSTRAINT brewcam_answer_shape CHECK (
    answer IS NULL OR (jsonb_typeof(answer) = 'object' AND answer->>'type' = 'answer')
  )
);

CREATE INDEX IF NOT EXISTS brewcam_sessions_batch_active_idx
  ON public.brewcam_sessions (batch_id, expires_at DESC)
  WHERE ended_at IS NULL;

CREATE INDEX IF NOT EXISTS brewcam_sessions_connect_active_idx
  ON public.brewcam_sessions (connect_session_id, expires_at DESC)
  WHERE ended_at IS NULL;

ALTER TABLE public.brewcam_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brewcam_sessions FROM anon, authenticated;
