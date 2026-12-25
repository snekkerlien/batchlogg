-- Only the owner of a vessel can start a batch in it, cancel the active batch there or move batches in
-- and out. Contributors can still work with the active batch and finish it. The website checks this too,
-- and this makes sure that it can't be bypassed. The service role has no auth.uid() and is not affected.
CREATE OR REPLACE FUNCTION public.protect_vessel_batches()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  active_statuses constant text[] := ARRAY['Aktiv', 'Sekundær', 'secondary', 'Conditioning'];
  was_active boolean := false;
  is_active boolean := false;
BEGIN
  IF actor IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP <> 'INSERT' THEN
    was_active := OLD.aktivt_kar IS NOT NULL AND coalesce(OLD.status = ANY (active_statuses), false);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    is_active := NEW.aktivt_kar IS NOT NULL AND coalesce(NEW.status = ANY (active_statuses), false);
  END IF;

  -- Cancelled, or taken out of the vessel. A vessel that is being deleted no longer exists here.
  IF was_active AND (TG_OP = 'DELETE' OR NEW.aktivt_kar IS DISTINCT FROM OLD.aktivt_kar) AND EXISTS (
    SELECT 1 FROM public.kar WHERE id = OLD.aktivt_kar AND user_id IS DISTINCT FROM actor
  ) THEN
    RAISE EXCEPTION 'Only the vessel owner can cancel or move this batch' USING ERRCODE = '42501';
  END IF;

  -- Started in the vessel, or put into it.
  IF is_active AND (NOT was_active OR NEW.aktivt_kar IS DISTINCT FROM OLD.aktivt_kar) AND EXISTS (
    SELECT 1 FROM public.kar WHERE id = NEW.aktivt_kar AND user_id IS DISTINCT FROM actor
  ) THEN
    RAISE EXCEPTION 'Only the vessel owner can start a batch in this vessel' USING ERRCODE = '42501';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_vessel_batches() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS batches_protect_vessel ON public.batches;
CREATE TRIGGER batches_protect_vessel
  BEFORE INSERT OR DELETE OR UPDATE OF status, aktivt_kar ON public.batches
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_vessel_batches();
