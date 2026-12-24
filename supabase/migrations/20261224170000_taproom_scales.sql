-- Batchlogg Connect sends the weight of every keg scale it sees, and the user chooses in the Taproom
-- which keg or gas cylinder stands on each scale.
CREATE TABLE IF NOT EXISTS public.taproom_scales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  external_id text NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 120),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  container_id uuid REFERENCES public.taproom_containers (id) ON DELETE SET NULL,
  -- When the container was last chosen or removed. Null until the first choice.
  container_set_at timestamptz,
  weight_kg numeric(6, 3) NOT NULL,
  battery_v numeric(4, 2),
  last_seen_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, external_id)
);

-- A container can only stand on one scale.
CREATE UNIQUE INDEX IF NOT EXISTS taproom_scales_container_key
  ON public.taproom_scales (container_id) WHERE container_id IS NOT NULL;

ALTER TABLE public.taproom_scales ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taproom_scales FROM anon, authenticated;
GRANT ALL ON public.taproom_scales TO service_role;

-- Puts a container on a scale, or takes it off when p_scale_id is null. With p_initial, the choice made
-- in an older Connect version is copied only when nothing has been chosen in Batchlogg. Returns false
-- when the container or the scale was not found.
CREATE OR REPLACE FUNCTION public.set_taproom_scale(
  p_user_id uuid,
  p_container_id uuid,
  p_scale_id uuid,
  p_initial boolean DEFAULT false
)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  chosen_at timestamptz;
BEGIN
  PERFORM 1 FROM public.taproom_containers
  WHERE id = p_container_id AND user_id = p_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF p_scale_id IS NOT NULL THEN
    SELECT container_set_at INTO chosen_at FROM public.taproom_scales
    WHERE id = p_scale_id AND user_id = p_user_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RETURN false;
    END IF;
    IF p_initial AND (
      chosen_at IS NOT NULL
      OR EXISTS (SELECT 1 FROM public.taproom_scales WHERE container_id = p_container_id)
    ) THEN
      RETURN true;
    END IF;
  END IF;

  UPDATE public.taproom_scales
  SET container_id = NULL, container_set_at = now()
  WHERE container_id = p_container_id AND id IS DISTINCT FROM p_scale_id;

  UPDATE public.taproom_scales
  SET container_id = p_container_id, container_set_at = now()
  WHERE id = p_scale_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.set_taproom_scale(uuid, uuid, uuid, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_taproom_scale(uuid, uuid, uuid, boolean) TO service_role;
