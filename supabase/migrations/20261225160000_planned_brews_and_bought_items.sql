-- Planned brews, and shopping-list items that are added to the inventory when they are checked off.
-- Can be run more than once.

-- Planned brews ------------------------------------------------------------------------------------
-- What a planned brew reserves is worked out from the recipe: see lib/brewing/plannedBrews.ts.
CREATE TABLE IF NOT EXISTS public.planned_brews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipe_id uuid NOT NULL REFERENCES public.recipes(id) ON DELETE CASCADE,
  planned_date date NOT NULL,
  volume_l numeric NOT NULL CHECK (volume_l > 0 AND volume_l <= 100000),
  kar_id uuid REFERENCES public.kar(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS planned_brews_user_date_idx
  ON public.planned_brews (user_id, planned_date);

-- Members read their own. Changes go through /api/planned-brews, which checks the plan limit.
ALTER TABLE public.planned_brews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planned_brews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.planned_brews TO authenticated;
GRANT ALL ON public.planned_brews TO service_role;

DROP POLICY IF EXISTS "Members read their own planned brews" ON public.planned_brews;
CREATE POLICY "Members read their own planned brews" ON public.planned_brews
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- Bought items -------------------------------------------------------------------------------------
ALTER TABLE public.shopping_list_items
  ADD COLUMN IF NOT EXISTS inventory_item_id uuid REFERENCES public.inventory_items(id) ON DELETE SET NULL,
  -- What was added, in the unit of the item.
  ADD COLUMN IF NOT EXISTS inventory_amount numeric CHECK (inventory_amount > 0),
  ADD COLUMN IF NOT EXISTS inventory_unit text,
  -- The item was made by checking this off, and is removed again by unchecking it.
  ADD COLUMN IF NOT EXISTS inventory_created boolean NOT NULL DEFAULT false;

-- Checks a shopping-list item off or unchecks it. When it is checked off, p_amount is added to an item
-- the user has, or to a new one described by p_new_item. Unchecking takes the same amount out again,
-- and checking off with another amount or item corrects what was added before.
CREATE OR REPLACE FUNCTION public.set_shopping_item_checked(
  p_item_id uuid, p_user_id uuid, p_checked boolean,
  p_amount numeric DEFAULT NULL, p_inventory_item_id uuid DEFAULT NULL, p_new_item jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  bought public.shopping_list_items%ROWTYPE;
  target_id uuid := p_inventory_item_id;
  target_unit text;
  target_created boolean := false;
  stock_amount numeric;
BEGIN
  SELECT * INTO bought
    FROM public.shopping_list_items
   WHERE id = p_item_id AND user_id = p_user_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ITEM_NOT_FOUND';
  END IF;

  IF NOT p_checked OR (p_inventory_item_id IS NULL AND p_new_item IS NULL) THEN
    target_id := NULL;
  ELSIF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_AMOUNT';
  ELSIF p_inventory_item_id IS NULL AND bought.inventory_created THEN
    -- Sent twice: the new item is there already.
    target_id := bought.inventory_item_id;
  END IF;

  IF target_id IS NOT NULL THEN
    SELECT unit, GREATEST(COALESCE(amount, 0), 0) INTO target_unit, stock_amount
      FROM public.inventory_items
     WHERE id = target_id AND user_id = p_user_id
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVENTORY_ITEM_NOT_FOUND';
    END IF;
  END IF;

  IF target_id IS NOT NULL AND target_id = bought.inventory_item_id THEN
    target_created := bought.inventory_created;
    IF p_amount <> COALESCE(bought.inventory_amount, 0) THEN
      UPDATE public.inventory_items
         SET amount = GREATEST(stock_amount - COALESCE(bought.inventory_amount, 0) + p_amount, 0)
       WHERE id = target_id;
    END IF;
  ELSE
    IF bought.inventory_item_id IS NOT NULL AND bought.inventory_amount > 0 THEN
      SELECT GREATEST(COALESCE(amount, 0), 0) INTO stock_amount
        FROM public.inventory_items
       WHERE id = bought.inventory_item_id AND user_id = p_user_id
       FOR UPDATE;
      IF FOUND AND bought.inventory_created AND stock_amount = bought.inventory_amount THEN
        DELETE FROM public.inventory_items WHERE id = bought.inventory_item_id;
      ELSIF FOUND THEN
        UPDATE public.inventory_items
           SET amount = GREATEST(stock_amount - bought.inventory_amount, 0)
         WHERE id = bought.inventory_item_id;
      END IF;
    END IF;
    IF target_id IS NOT NULL THEN
      UPDATE public.inventory_items
         SET amount = GREATEST(COALESCE(amount, 0), 0) + p_amount
       WHERE id = target_id;
    ELSIF p_checked AND p_new_item IS NOT NULL THEN
      INSERT INTO public.inventory_items
        (user_id, name, category, subcategory, amount, unit, minimum_amount, alpha_acid, ebc, hop_year, bottle_type)
      VALUES (
        p_user_id, p_new_item->>'name', p_new_item->>'category', p_new_item->>'subcategory', p_amount,
        p_new_item->>'unit', 0, (p_new_item->>'alpha_acid')::numeric, (p_new_item->>'ebc')::numeric,
        (p_new_item->>'hop_year')::integer, p_new_item->>'bottle_type'
      )
      RETURNING id, unit INTO target_id, target_unit;
      target_created := true;
    END IF;
  END IF;

  UPDATE public.shopping_list_items
     SET is_checked = p_checked,
         inventory_item_id = target_id,
         inventory_amount = CASE WHEN target_id IS NOT NULL THEN p_amount END,
         inventory_unit = target_unit,
         inventory_created = target_created,
         updated_at = now()
   WHERE id = p_item_id;
  RETURN (
    SELECT jsonb_build_object(
      'id', id, 'is_checked', is_checked, 'inventory_item_id', inventory_item_id,
      'inventory_amount', inventory_amount, 'inventory_unit', inventory_unit
    ) FROM public.shopping_list_items WHERE id = p_item_id
  );
END;
$function$;

-- Only the server may call it: it trusts the user ID it is given.
REVOKE ALL ON FUNCTION public.set_shopping_item_checked(uuid, uuid, boolean, numeric, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_shopping_item_checked(uuid, uuid, boolean, numeric, uuid, jsonb) TO service_role;
