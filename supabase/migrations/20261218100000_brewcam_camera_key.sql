-- Connect can share several cameras at once; each camera slot has its own key.
ALTER TABLE public.brewcam_sessions
  ADD COLUMN IF NOT EXISTS camera_key uuid;

-- BrewCam sessions are short-lived signaling rows, so rows from before this change can be discarded.
DELETE FROM public.brewcam_sessions WHERE camera_key IS NULL;

ALTER TABLE public.brewcam_sessions
  ALTER COLUMN camera_key SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS brewcam_sessions_connect_camera_idx
  ON public.brewcam_sessions (connect_session_id, camera_key);