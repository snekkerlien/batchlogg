-- Up to two people can watch a camera at the same time, each through their own connection to the PC.
-- Sessions from Connect 0.1.4 and older have no camera_id and keep their single viewer on the session.
CREATE TABLE IF NOT EXISTS public.brewcam_viewers (
  session_id uuid NOT NULL REFERENCES public.brewcam_sessions (id) ON DELETE CASCADE,
  viewer_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  offer jsonb CHECK (offer IS NULL OR (jsonb_typeof(offer) = 'object' AND offer->>'type' = 'offer')),
  answer jsonb CHECK (answer IS NULL OR (jsonb_typeof(answer) = 'object' AND answer->>'type' = 'answer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, viewer_id)
);

ALTER TABLE public.brewcam_viewers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brewcam_viewers FROM anon, authenticated;
GRANT ALL ON public.brewcam_viewers TO service_role;

-- Gives a viewer one of the camera's two places. The API checks that the user may see p_batch_id; the
-- camera must still be on that batch. Returns 'ok', 'full' or 'gone'.
CREATE OR REPLACE FUNCTION public.join_brewcam(
  p_session_id uuid,
  p_batch_id uuid,
  p_viewer_id uuid,
  p_user_id uuid,
  p_offer jsonb
)
RETURNS text
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Locked so two people cannot take the last place, and the camera cannot be moved meanwhile.
  PERFORM 1 FROM public.brewcam_sessions
  WHERE id = p_session_id
    AND batch_id = p_batch_id
    AND camera_id IS NOT NULL
    AND ended_at IS NULL
    AND expires_at > now()
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'gone';
  END IF;

  IF (
    SELECT count(*) FROM public.brewcam_viewers
    WHERE session_id = p_session_id AND viewer_id <> p_viewer_id
  ) >= 2 THEN
    RETURN 'full';
  END IF;

  INSERT INTO public.brewcam_viewers (session_id, viewer_id, user_id, offer)
  VALUES (p_session_id, p_viewer_id, p_user_id, p_offer)
  ON CONFLICT (session_id, viewer_id) DO UPDATE SET offer = excluded.offer, answer = NULL;
  RETURN 'ok';
END;
$$;

REVOKE ALL ON FUNCTION public.join_brewcam(uuid, uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_brewcam(uuid, uuid, uuid, uuid, jsonb) TO service_role;

-- As before, but everyone watching is disconnected.
CREATE OR REPLACE FUNCTION public.set_brewcam_camera_batch(
  p_user_id uuid,
  p_camera_id uuid,
  p_batch_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  moved uuid[];
BEGIN
  IF p_batch_id IS NOT NULL THEN
    -- Locked so the batch cannot be finished at the same time and keep the camera.
    PERFORM 1 FROM public.batches
    WHERE id = p_batch_id
      AND status IN ('Aktiv', 'Sekundær', 'secondary', 'Conditioning')
    FOR SHARE;
    IF NOT FOUND THEN
      RETURN false;
    END IF;
  END IF;

  UPDATE public.brewcam_cameras
  SET batch_id = p_batch_id
  WHERE id = p_camera_id AND user_id = p_user_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- The sessions are locked first, so a viewer who is joining is also removed.
  moved := ARRAY(
    SELECT id FROM public.brewcam_sessions
    WHERE camera_id = p_camera_id AND batch_id IS DISTINCT FROM p_batch_id
    FOR UPDATE
  );
  UPDATE public.brewcam_sessions SET batch_id = p_batch_id WHERE id = ANY (moved);
  DELETE FROM public.brewcam_viewers WHERE session_id = ANY (moved);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.disconnect_devices_after_batch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  freed uuid[];
BEGIN
  UPDATE public.connect_device_links
  SET ended_at = greatest(now(), started_at)
  WHERE batch_id = NEW.id AND ended_at IS NULL;
  UPDATE public.rapt_devices SET batch_id = NULL WHERE batch_id = NEW.id;
  UPDATE public.brewcam_cameras SET batch_id = NULL WHERE batch_id = NEW.id;
  freed := ARRAY(
    SELECT id FROM public.brewcam_sessions
    WHERE batch_id = NEW.id AND camera_id IS NOT NULL
    FOR UPDATE
  );
  UPDATE public.brewcam_sessions SET batch_id = NULL WHERE id = ANY (freed);
  DELETE FROM public.brewcam_viewers WHERE session_id = ANY (freed);
  RETURN NEW;
END;
$$;
