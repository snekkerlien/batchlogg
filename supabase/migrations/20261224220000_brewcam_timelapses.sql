-- Timelapses of a batch, made of small pictures that Batchlogg Connect takes while a camera is shared.
-- They belong to the batch, because the camera is released when the batch is finished.
CREATE TABLE IF NOT EXISTS public.brewcam_timelapses (
  batch_id uuid PRIMARY KEY REFERENCES public.batches (id) ON DELETE CASCADE,
  -- Doubled every time pictures are thinned out, so the pictures stay evenly spread.
  interval_minutes integer NOT NULL DEFAULT 60 CHECK (interval_minutes >= 60),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.brewcam_pictures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.brewcam_timelapses (batch_id) ON DELETE CASCADE,
  camera_id uuid NOT NULL REFERENCES public.brewcam_cameras (id) ON DELETE CASCADE,
  object_path text NOT NULL UNIQUE,
  taken_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS brewcam_pictures_batch_idx
  ON public.brewcam_pictures (batch_id, camera_id, taken_at);
CREATE INDEX IF NOT EXISTS brewcam_pictures_camera_idx
  ON public.brewcam_pictures (camera_id);

ALTER TABLE public.brewcam_timelapses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brewcam_pictures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brewcam_timelapses, public.brewcam_pictures FROM anon, authenticated;
GRANT ALL ON public.brewcam_timelapses, public.brewcam_pictures TO service_role;

-- Private: the API gives signed links to people who can see the batch.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('brewcam-pictures', 'brewcam-pictures', false, 409600, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE
  SET public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Saves a picture unless the batch is finished, the camera has been moved or it is too early for the next
-- one. A batch keeps at most 300 pictures: beyond that, every second one is removed and the time between
-- pictures is doubled. The files at the returned paths are no longer used.
CREATE OR REPLACE FUNCTION public.add_brewcam_picture(
  p_batch_id uuid,
  p_camera_id uuid,
  p_object_path text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  minutes integer;
  removed text[] := '{}';
BEGIN
  -- Locked so the batch cannot be finished or deleted at the same time.
  PERFORM 1 FROM public.batches
  WHERE id = p_batch_id
    AND status IN ('Aktiv', 'Sekundær', 'secondary', 'Conditioning')
  FOR SHARE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('saved', false);
  END IF;
  PERFORM 1 FROM public.brewcam_cameras
  WHERE id = p_camera_id AND batch_id = p_batch_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('saved', false);
  END IF;

  INSERT INTO public.brewcam_timelapses (batch_id) VALUES (p_batch_id)
  ON CONFLICT (batch_id) DO NOTHING;
  SELECT interval_minutes INTO minutes
  FROM public.brewcam_timelapses WHERE batch_id = p_batch_id FOR UPDATE;

  -- A minute of slack, so a picture that is taken on time is never refused.
  IF EXISTS (
    SELECT 1 FROM public.brewcam_pictures
    WHERE batch_id = p_batch_id AND camera_id = p_camera_id
      AND taken_at > now() - make_interval(mins => minutes - 1)
  ) THEN
    RETURN jsonb_build_object('saved', false);
  END IF;

  INSERT INTO public.brewcam_pictures (batch_id, camera_id, object_path)
  VALUES (p_batch_id, p_camera_id, p_object_path);

  IF (SELECT count(*) FROM public.brewcam_pictures WHERE batch_id = p_batch_id) > 300 THEN
    minutes := minutes * 2;
    UPDATE public.brewcam_timelapses SET interval_minutes = minutes WHERE batch_id = p_batch_id;
    WITH numbered AS (
      SELECT id, row_number() OVER (PARTITION BY camera_id ORDER BY taken_at, id) AS number
      FROM public.brewcam_pictures WHERE batch_id = p_batch_id
    ), thinned AS (
      DELETE FROM public.brewcam_pictures AS picture
      USING numbered
      WHERE picture.id = numbered.id AND numbered.number % 2 = 0
      RETURNING picture.object_path
    )
    SELECT coalesce(array_agg(object_path), '{}') INTO removed FROM thinned;
  END IF;

  RETURN jsonb_build_object('saved', true, 'interval_minutes', minutes, 'removed', to_jsonb(removed));
END;
$$;

REVOKE ALL ON FUNCTION public.add_brewcam_picture(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_brewcam_picture(uuid, uuid, text) TO service_role;
