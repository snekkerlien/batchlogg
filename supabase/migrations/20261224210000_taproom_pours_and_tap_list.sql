-- One-tap pours, a history of emptied kegs, and a tap list that can be shared by link.

-- fill_id changes every time a keg is filled again, so pours and history belong to one fill.
-- fill_start is the highest level of the current fill, in litres.
ALTER TABLE public.taproom_containers
  ADD COLUMN IF NOT EXISTS fill_id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS fill_start numeric(6, 2);

CREATE TABLE IF NOT EXISTS public.taproom_pours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  container_id uuid NOT NULL REFERENCES public.taproom_containers (id) ON DELETE CASCADE,
  fill_id uuid NOT NULL,
  amount_l numeric(4, 2) NOT NULL CHECK (amount_l > 0 AND amount_l <= 2),
  -- What was taken off the level. Zero while a scale measures the keg.
  deducted_l numeric(4, 2) NOT NULL CHECK (deducted_l >= 0),
  by_guest boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS taproom_pours_user_idx
  ON public.taproom_pours (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS taproom_pours_fill_idx
  ON public.taproom_pours (container_id, fill_id);

CREATE TABLE IF NOT EXISTS public.taproom_keg_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  batch_id uuid REFERENCES public.batches (id) ON DELETE SET NULL,
  keg_name text NOT NULL,
  beer_name text NOT NULL,
  abv numeric(4, 1),
  volume_l numeric(6, 2) NOT NULL,
  pours integer NOT NULL DEFAULT 0,
  filled_at date,
  tapped_at date,
  emptied_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS taproom_keg_history_user_idx
  ON public.taproom_keg_history (user_id, emptied_at DESC);
CREATE INDEX IF NOT EXISTS taproom_keg_history_batch_idx
  ON public.taproom_keg_history (batch_id) WHERE batch_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.taproom_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  glass_size_l numeric(4, 2) NOT NULL DEFAULT 0.4 CHECK (glass_size_l BETWEEN 0.05 AND 2),
  tap_list_name text CHECK (tap_list_name IS NULL OR char_length(tap_list_name) <= 60),
  tap_list_enabled boolean NOT NULL DEFAULT false,
  tap_list_token text UNIQUE,
  guests_can_pour boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT tap_list_enabled OR tap_list_token IS NOT NULL)
);

-- Everything here is read and written through the server.
ALTER TABLE public.taproom_pours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taproom_keg_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taproom_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taproom_pours, public.taproom_keg_history, public.taproom_settings
  FROM anon, authenticated;
GRANT ALL ON public.taproom_pours, public.taproom_keg_history, public.taproom_settings
  TO service_role;

-- Follows each fill of a keg, and saves a keg that was on tap to the history when it is emptied or
-- filled with another batch.
CREATE OR REPLACE FUNCTION public.track_keg_fill()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  refilled boolean;
BEGIN
  IF NEW.kind <> 'keg' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'empty' THEN
      NEW.fill_start := COALESCE(NEW.fill_start, NEW.remaining);
    END IF;
    RETURN NEW;
  END IF;

  -- The filled date must change too, so correcting a wrong batch is not seen as a new fill.
  refilled := OLD.status <> 'empty' AND NEW.status <> 'empty'
    AND OLD.batch_id IS NOT NULL AND NEW.batch_id IS NOT NULL
    AND NEW.batch_id <> OLD.batch_id
    AND NEW.filled_at IS DISTINCT FROM OLD.filled_at;

  IF OLD.status = 'on_tap' AND (NEW.status = 'empty' OR refilled) THEN
    INSERT INTO public.taproom_keg_history (
      user_id, batch_id, keg_name, beer_name, abv, volume_l, pours, filled_at, tapped_at
    )
    VALUES (
      OLD.user_id,
      OLD.batch_id,
      OLD.name,
      COALESCE(
        NULLIF(btrim(OLD.beer_name), ''),
        (SELECT NULLIF(btrim(b.name), '') FROM public.batches b WHERE b.id = OLD.batch_id),
        OLD.name
      ),
      OLD.abv,
      COALESCE(OLD.fill_start, OLD.capacity),
      (SELECT count(*) FROM public.taproom_pours p
        WHERE p.container_id = OLD.id AND p.fill_id = OLD.fill_id),
      OLD.filled_at,
      OLD.tapped_at
    );
  END IF;

  IF refilled OR (OLD.status = 'empty' AND NEW.status <> 'empty') THEN
    NEW.fill_id := gen_random_uuid();
    NEW.fill_start := NEW.remaining;
  ELSIF NEW.status <> 'empty' THEN
    NEW.fill_start := GREATEST(COALESCE(NEW.fill_start, NEW.capacity), NEW.remaining);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS taproom_containers_track_fill ON public.taproom_containers;
CREATE TRIGGER taproom_containers_track_fill
  BEFORE INSERT OR UPDATE ON public.taproom_containers
  FOR EACH ROW EXECUTE FUNCTION public.track_keg_fill();

-- Takes one glass from a keg on tap. A keg measured by a scale in the last 15 minutes keeps its level,
-- since the scale will see the glass by itself.
CREATE OR REPLACE FUNCTION public.pour_from_keg(
  p_user_id uuid,
  p_container_id uuid,
  p_amount numeric,
  p_guest boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  keg public.taproom_containers%ROWTYPE;
  measured boolean;
  taken numeric;
  pour_id uuid;
BEGIN
  IF p_guest THEN
    -- One at a time per taproom, so glasses poured at the same moment are all counted.
    PERFORM pg_advisory_xact_lock(hashtextextended('taproom-guest:' || p_user_id::text, 0));
    IF (
      SELECT count(*) FROM public.taproom_pours
      WHERE user_id = p_user_id AND by_guest AND created_at > now() - interval '10 minutes'
    ) >= 30 OR (
      SELECT count(*) FROM public.taproom_pours
      WHERE user_id = p_user_id AND by_guest AND created_at > now() - interval '1 day'
    ) >= 300 THEN
      RETURN jsonb_build_object('status', 'limit');
    END IF;
  END IF;

  SELECT * INTO keg FROM public.taproom_containers
  WHERE id = p_container_id AND user_id = p_user_id AND kind = 'keg' AND status = 'on_tap'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  measured := keg.level_source = 'scale' AND keg.level_updated_at > now() - interval '15 minutes';
  taken := CASE WHEN measured THEN 0 ELSE LEAST(round(p_amount, 2), keg.remaining) END;
  IF NOT measured AND taken <= 0 THEN
    RETURN jsonb_build_object('status', 'empty');
  END IF;

  IF NOT measured THEN
    UPDATE public.taproom_containers
    SET remaining = remaining - taken, level_source = 'manual', level_updated_at = now(), updated_at = now()
    WHERE id = keg.id;
  END IF;
  INSERT INTO public.taproom_pours (user_id, container_id, fill_id, amount_l, deducted_l, by_guest)
  VALUES (
    p_user_id, keg.id, keg.fill_id,
    CASE WHEN measured THEN round(p_amount, 2) ELSE taken END, taken, p_guest
  )
  RETURNING id INTO pour_id;
  RETURN jsonb_build_object('status', 'ok', 'pour_id', pour_id, 'remaining', keg.remaining - taken);
END;
$$;

-- Removes a pour and puts the beer back, unless the keg has been refilled or weighed since. Guests can
-- only undo a guest's glass for ten minutes; the owner can undo any glass for a day.
CREATE OR REPLACE FUNCTION public.undo_keg_pour(
  p_user_id uuid,
  p_pour_id uuid,
  p_guest boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  keg public.taproom_containers%ROWTYPE;
  pour public.taproom_pours%ROWTYPE;
BEGIN
  -- The keg is locked before the pour, in the same order as when pouring.
  SELECT c.* INTO keg FROM public.taproom_containers c
  JOIN public.taproom_pours p ON p.container_id = c.id
  WHERE p.id = p_pour_id AND p.user_id = p_user_id
  FOR UPDATE OF c;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  DELETE FROM public.taproom_pours
  WHERE id = p_pour_id AND user_id = p_user_id
    AND created_at > now() - CASE WHEN p_guest THEN interval '10 minutes' ELSE interval '1 day' END
    AND (by_guest OR NOT p_guest)
  RETURNING * INTO pour;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF pour.deducted_l > 0 AND keg.fill_id = pour.fill_id AND keg.status = 'on_tap'
    AND keg.level_source = 'manual' THEN
    UPDATE public.taproom_containers
    SET remaining = LEAST(capacity, remaining + pour.deducted_l), level_updated_at = now(), updated_at = now()
    WHERE id = keg.id
    RETURNING * INTO keg;
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'container_id', keg.id, 'remaining', keg.remaining);
END;
$$;

REVOKE ALL ON FUNCTION public.pour_from_keg(uuid, uuid, numeric, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.undo_keg_pour(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pour_from_keg(uuid, uuid, numeric, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.undo_keg_pour(uuid, uuid, boolean) TO service_role;
