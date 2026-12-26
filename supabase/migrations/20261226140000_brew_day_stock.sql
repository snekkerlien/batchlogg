-- A shared Brew Day takes its ingredients out of the host's inventory when it starts, and registering the
-- batch afterwards doesn't take them again. Can be run more than once.

-- One row per Brew Day whose stock is dealt with. See lib/inventory/brewDayStock.ts.
CREATE TABLE IF NOT EXISTS public.brew_day_stock (
  event_id uuid PRIMARY KEY REFERENCES public.brew_day_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipe_id uuid REFERENCES public.recipes(id) ON DELETE SET NULL,
  -- The planned brew this is, which then only keeps its dry hops reserved.
  plan_id uuid REFERENCES public.planned_brews(id) ON DELETE SET NULL,
  starts_at timestamptz NOT NULL,
  -- taken: waits for the batch. settled: nothing more is taken or put back for this Brew Day.
  status text NOT NULL CHECK (status IN ('taken', 'settled')),
  -- What was taken: [{inventory_item_id, name, amount, unit}]
  usage jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- What there wasn't enough of: [{name, amount, unit}]
  missing jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Names of ingredients that need to be checked by hand.
  unclear jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- The stock was put back, because the batch takes it or the Brew Day was deleted.
  returned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS brew_day_stock_user_status_idx ON public.brew_day_stock (user_id, status);

-- Members read their own. Changes only go through the functions below.
ALTER TABLE public.brew_day_stock ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brew_day_stock FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.brew_day_stock TO authenticated;
GRANT ALL ON public.brew_day_stock TO service_role;

DROP POLICY IF EXISTS "Members read their own Brew Day stock" ON public.brew_day_stock;
CREATE POLICY "Members read their own Brew Day stock" ON public.brew_day_stock
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- Brew Days that started before this existed, or already have a batch, never take anything.
INSERT INTO public.brew_day_stock (event_id, user_id, recipe_id, starts_at, status)
SELECT event.id, event.host_id, event.recipe_id, event.starts_at, 'settled'
  FROM public.brew_day_events AS event
 WHERE (event.starts_at <= now() OR event.batch_id IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'take_brew_day_stock')
ON CONFLICT (event_id) DO NOTHING;

-- Takes the ingredients of a Brew Day in progress, once. Never takes more than there is.
CREATE OR REPLACE FUNCTION public.take_brew_day_stock(
  p_event_id uuid, p_plan_id uuid, p_usage jsonb, p_missing jsonb, p_unclear jsonb
)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  event public.brew_day_events%ROWTYPE;
  entry jsonb;
  item_amount numeric;
  taken numeric;
  taken_usage jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO event FROM public.brew_day_events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND OR event.batch_id IS NOT NULL OR event.starts_at > now() OR event.ends_at <= now()
    OR EXISTS (SELECT 1 FROM public.brew_day_stock WHERE event_id = p_event_id)
  THEN
    RETURN;
  END IF;

  FOR entry IN
    SELECT value FROM jsonb_array_elements(p_usage) ORDER BY value->>'inventory_item_id'
  LOOP
    SELECT GREATEST(COALESCE(amount, 0), 0) INTO item_amount
      FROM public.inventory_items
     WHERE id = (entry->>'inventory_item_id')::uuid
       AND user_id = event.host_id
       AND unit IS NOT DISTINCT FROM entry->>'unit'
     FOR UPDATE;
    CONTINUE WHEN NOT FOUND;
    taken := LEAST((entry->>'amount')::numeric, item_amount);
    CONTINUE WHEN taken IS NULL OR taken <= 0;
    UPDATE public.inventory_items
       SET amount = item_amount - taken
     WHERE id = (entry->>'inventory_item_id')::uuid AND user_id = event.host_id;
    taken_usage := taken_usage || jsonb_build_array(entry || jsonb_build_object('amount', taken));
  END LOOP;

  INSERT INTO public.brew_day_stock
    (event_id, user_id, recipe_id, plan_id, starts_at, status, usage, missing, unclear)
  VALUES (
    event.id, event.host_id, event.recipe_id,
    (SELECT id FROM public.planned_brews
      WHERE id = p_plan_id AND user_id = event.host_id
        AND NOT EXISTS (
          SELECT 1 FROM public.brew_day_stock AS other WHERE other.plan_id = p_plan_id AND other.status = 'taken'
        )),
    event.starts_at, 'taken', taken_usage, COALESCE(p_missing, '[]'::jsonb), COALESCE(p_unclear, '[]'::jsonb)
  );
END;
$function$;

-- Only the server may call it: it works out what to take.
REVOKE ALL ON FUNCTION public.take_brew_day_stock(uuid, uuid, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.take_brew_day_stock(uuid, uuid, jsonb, jsonb, jsonb) TO service_role;

-- Closes the stock of a Brew Day. With p_return, what it took is put back first. Doing it twice changes nothing.
CREATE OR REPLACE FUNCTION public.settle_brew_day_stock(p_event_id uuid, p_return boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  event public.brew_day_events%ROWTYPE;
  stock public.brew_day_stock%ROWTYPE;
  entry jsonb;
BEGIN
  SELECT * INTO event FROM public.brew_day_events WHERE id = p_event_id FOR UPDATE;
  -- Only the server has no user ID here, since anonymous visitors can't call this.
  IF NOT FOUND OR (auth.uid() IS NOT NULL AND auth.uid() <> event.host_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BREW_DAY_NOT_FOUND';
  END IF;

  SELECT * INTO stock FROM public.brew_day_stock WHERE event_id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.brew_day_stock (event_id, user_id, recipe_id, starts_at, status)
    VALUES (event.id, event.host_id, event.recipe_id, event.starts_at, 'settled');
    RETURN;
  END IF;
  IF stock.status <> 'taken' THEN
    RETURN;
  END IF;

  IF p_return THEN
    FOR entry IN
      SELECT value FROM jsonb_array_elements(stock.usage) ORDER BY value->>'inventory_item_id'
    LOOP
      UPDATE public.inventory_items
         SET amount = GREATEST(COALESCE(amount, 0), 0) + (entry->>'amount')::numeric
       WHERE id = (entry->>'inventory_item_id')::uuid
         AND user_id = event.host_id
         AND unit IS NOT DISTINCT FROM entry->>'unit';
    END LOOP;
  END IF;
  UPDATE public.brew_day_stock SET status = 'settled', returned = p_return WHERE event_id = p_event_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.settle_brew_day_stock(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_brew_day_stock(uuid, boolean) TO authenticated, service_role;

-- Registers the batch of a Brew Day that already took its ingredients. They are put back and the batch takes
-- what it really uses, in one transaction, so only the difference changes the stock.
CREATE OR REPLACE FUNCTION public.create_brew_day_batch_with_inventory(
  p_event_id uuid, p_batch jsonb, p_inventory_usage jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.settle_brew_day_stock(p_event_id, true);
  RETURN to_jsonb(public.create_batch_with_inventory(p_batch, p_inventory_usage));
END;
$function$;

REVOKE ALL ON FUNCTION public.create_brew_day_batch_with_inventory(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_brew_day_batch_with_inventory(uuid, jsonb, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
