-- Cameras shared from Batchlogg Connect. The user chooses in Batchlogg which batch shows a camera, and
-- the camera returns to that batch the next time it is shared.
CREATE TABLE IF NOT EXISTS public.brewcam_cameras (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  -- Made by Connect and the same every time this camera is shared from that PC.
  camera_key uuid NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  computer_name text,
  batch_id uuid REFERENCES public.batches (id) ON DELETE SET NULL,
  last_shared_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, camera_key)
);

CREATE INDEX IF NOT EXISTS brewcam_cameras_batch_idx
  ON public.brewcam_cameras (batch_id) WHERE batch_id IS NOT NULL;

ALTER TABLE public.brewcam_cameras ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brewcam_cameras FROM anon, authenticated;
GRANT ALL ON public.brewcam_cameras TO service_role;

-- Sessions without a camera come from Connect 0.1.4 and older, where the batch is chosen on the PC.
ALTER TABLE public.brewcam_sessions
  ADD COLUMN IF NOT EXISTS camera_id uuid REFERENCES public.brewcam_cameras (id) ON DELETE CASCADE,
  ALTER COLUMN batch_id DROP NOT NULL;
ALTER TABLE public.brewcam_sessions DROP CONSTRAINT IF EXISTS brewcam_sessions_batch_or_camera;
ALTER TABLE public.brewcam_sessions ADD CONSTRAINT brewcam_sessions_batch_or_camera
  CHECK (batch_id IS NOT NULL OR camera_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS brewcam_sessions_camera_idx
  ON public.brewcam_sessions (camera_id) WHERE camera_id IS NOT NULL;

-- Starts sharing a camera with the batch it was last on, if any. The API first checks that the user may
-- still use that batch.
CREATE OR REPLACE FUNCTION public.start_brewcam_camera(
  p_user_id uuid,
  p_connect_session_id uuid,
  p_camera_key uuid,
  p_name text,
  p_computer_name text,
  p_expires_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  camera public.brewcam_cameras;
  session_id uuid;
BEGIN
  INSERT INTO public.brewcam_cameras AS saved (user_id, camera_key, name, computer_name)
  VALUES (p_user_id, p_camera_key, p_name, p_computer_name)
  ON CONFLICT (user_id, camera_key) DO UPDATE
    SET name = excluded.name, computer_name = excluded.computer_name, last_shared_at = now()
  RETURNING saved.* INTO camera;

  DELETE FROM public.brewcam_sessions WHERE camera_id = camera.id;
  INSERT INTO public.brewcam_sessions
    (user_id, batch_id, connect_session_id, camera_id, camera_key, camera_name, expires_at)
  VALUES
    (p_user_id, camera.batch_id, p_connect_session_id, camera.id, p_camera_key, p_name, p_expires_at)
  RETURNING id INTO session_id;
  RETURN session_id;
END;
$$;

REVOKE ALL ON FUNCTION public.start_brewcam_camera(uuid, uuid, uuid, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_brewcam_camera(uuid, uuid, uuid, text, text, timestamptz)
  TO service_role;

-- Shows a camera on a batch, or on none when p_batch_id is null. Anyone watching is disconnected, since
-- the new batch can have other members. Returns false when the camera or an active batch was not found.
CREATE OR REPLACE FUNCTION public.set_brewcam_camera_batch(
  p_user_id uuid,
  p_camera_id uuid,
  p_batch_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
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

  UPDATE public.brewcam_sessions
  SET batch_id = p_batch_id, viewer_id = NULL, offer = NULL, answer = NULL
  WHERE camera_id = p_camera_id AND batch_id IS DISTINCT FROM p_batch_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.set_brewcam_camera_batch(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_brewcam_camera_batch(uuid, uuid, uuid) TO service_role;

-- Devices and cameras are free for the next batch as soon as a batch is finished.
CREATE OR REPLACE FUNCTION public.disconnect_devices_after_batch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.connect_device_links
  SET ended_at = greatest(now(), started_at)
  WHERE batch_id = NEW.id AND ended_at IS NULL;
  UPDATE public.rapt_devices SET batch_id = NULL WHERE batch_id = NEW.id;
  UPDATE public.brewcam_cameras SET batch_id = NULL WHERE batch_id = NEW.id;
  UPDATE public.brewcam_sessions
  SET batch_id = NULL, viewer_id = NULL, offer = NULL, answer = NULL
  WHERE batch_id = NEW.id AND camera_id IS NOT NULL;
  RETURN NEW;
END;
$$;
