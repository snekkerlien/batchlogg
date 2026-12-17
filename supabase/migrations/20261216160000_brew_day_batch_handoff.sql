-- Brew Day items copied into the linked batch are marked so each item is imported once.
ALTER TABLE public.brew_day_activity
  ADD COLUMN IF NOT EXISTS imported_at timestamptz;

-- Set on the first import, when the Brew Day summary note is added to the batch.
ALTER TABLE public.brew_day_events
  ADD COLUMN IF NOT EXISTS imported_at timestamptz;

CREATE INDEX IF NOT EXISTS brew_day_activity_pending_import_idx
  ON public.brew_day_activity (event_id, created_at)
  WHERE imported_at IS NULL;

-- Shared vessel access lasts for the active batch only. When that batch is
-- finished or cancelled (deleted), every contributor is removed from the vessel.
CREATE OR REPLACE FUNCTION public.remove_vessel_contributors_after_batch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  vessel_id uuid := OLD.aktivt_kar;
  old_finished boolean := lower(coalesce(OLD.status, '')) IN ('finished', 'avsluttet', 'ferdig');
  actor uuid := coalesce(auth.uid(), OLD.user_id);
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF old_finished OR lower(coalesce(NEW.status, '')) NOT IN ('finished', 'avsluttet', 'ferdig') THEN
      RETURN NEW;
    END IF;
  END IF;

  IF vessel_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.kar WHERE id = vessel_id) THEN
    RETURN coalesce(NEW, OLD);
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.batches
    WHERE aktivt_kar = vessel_id
      AND id <> OLD.id
      AND status IN ('Aktiv', 'Sekundær', 'secondary', 'Conditioning')
  ) THEN
    RETURN coalesce(NEW, OLD);
  END IF;

  BEGIN
    INSERT INTO public.kar_activity (kar_id, actor_id, activity_type, content)
    SELECT
      contributor.kar_id,
      actor,
      'contributor_removed',
      'Removed ' || coalesce(profile.username, 'a contributor') || ' from the vessel because the batch ended'
    FROM public.kar_contributors contributor
    LEFT JOIN public.profiles profile ON profile.id = contributor.user_id
    WHERE contributor.kar_id = vessel_id;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'Could not record vessel contributor removal: %', SQLERRM;
  END;

  DELETE FROM public.kar_contributors WHERE kar_id = vessel_id;
  RETURN coalesce(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.remove_vessel_contributors_after_batch() FROM PUBLIC;

DROP TRIGGER IF EXISTS batches_remove_vessel_contributors_on_finish ON public.batches;
CREATE TRIGGER batches_remove_vessel_contributors_on_finish
  AFTER UPDATE OF status ON public.batches
  FOR EACH ROW
  EXECUTE FUNCTION public.remove_vessel_contributors_after_batch();

DROP TRIGGER IF EXISTS batches_remove_vessel_contributors_on_cancel ON public.batches;
CREATE TRIGGER batches_remove_vessel_contributors_on_cancel
  AFTER DELETE ON public.batches
  FOR EACH ROW
  EXECUTE FUNCTION public.remove_vessel_contributors_after_batch();
