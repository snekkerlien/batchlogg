-- Optional volumes after racking, and dry hops that stay in stock, reserved, until they are checked off.
-- Needs 20261225130000_split_batch_keep_stage.sql. Can be run more than once.
ALTER TABLE public.batches
  ADD COLUMN IF NOT EXISTS secondary_volume_l numeric CHECK (secondary_volume_l > 0),
  ADD COLUMN IF NOT EXISTS conditioning_volume_l numeric CHECK (conditioning_volume_l > 0),
  -- See lib/inventory/dryHopStock.ts. Null for batches started without inventory.
  ADD COLUMN IF NOT EXISTS dry_hop_stock jsonb;

-- Checks a dry hop off or unchecks it, and takes it from the stock of the batch owner or puts it back.
-- p_amount is in the unit of the item. Never takes more than there is.
CREATE OR REPLACE FUNCTION public.set_dry_hop_added(
  p_batch_id uuid, p_hop_key text, p_added boolean, p_amount numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  owner_id uuid;
  added jsonb;
  stock jsonb;
  entry jsonb;
  item_unit text;
  item_amount numeric;
  taken numeric;
BEGIN
  SELECT user_id, COALESCE(dry_hops_added, '{}'::jsonb), dry_hop_stock
    INTO owner_id, added, stock
    FROM public.batches
   WHERE id = p_batch_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BATCH_NOT_FOUND';
  END IF;
  entry := stock->p_hop_key;

  IF p_added AND NOT added ? p_hop_key THEN
    added := added || jsonb_build_object(p_hop_key, now());
    IF entry IS NOT NULL AND NOT entry ? 'used' AND p_amount > 0 THEN
      SELECT unit, GREATEST(COALESCE(amount, 0), 0)
        INTO item_unit, item_amount
        FROM public.inventory_items
       WHERE id = (entry->>'itemId')::uuid AND user_id = owner_id
       FOR UPDATE;
      IF FOUND THEN
        taken := LEAST(p_amount, item_amount);
        IF taken > 0 THEN
          UPDATE public.inventory_items
             SET amount = item_amount - taken
           WHERE id = (entry->>'itemId')::uuid AND user_id = owner_id;
        END IF;
        stock := stock || jsonb_build_object(
          p_hop_key, entry || jsonb_build_object('used', taken, 'unit', item_unit)
        );
      END IF;
    END IF;
  ELSIF NOT p_added AND added ? p_hop_key THEN
    added := added - p_hop_key;
    IF entry ? 'used' THEN
      IF (entry->>'used')::numeric > 0 THEN
        UPDATE public.inventory_items
           SET amount = COALESCE(amount, 0) + (entry->>'used')::numeric
         WHERE id = (entry->>'itemId')::uuid AND user_id = owner_id;
      END IF;
      stock := stock || jsonb_build_object(p_hop_key, entry - 'used' - 'unit');
    END IF;
  END IF;

  UPDATE public.batches
     SET dry_hops_added = added, dry_hop_stock = stock
   WHERE id = p_batch_id;
  RETURN jsonb_build_object('dry_hops_added', added, 'dry_hop_stock', stock);
END;
$function$;

-- Only the server may call it: it checks who can change the batch.
REVOKE ALL ON FUNCTION public.set_dry_hop_added(uuid, text, boolean, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_dry_hop_added(uuid, text, boolean, numeric) TO service_role;

-- Splitting uses the volume after racking. Hops that were already added are not put back in stock by
-- unchecking them on a portion, since every portion has a copy of the checklist.
CREATE OR REPLACE FUNCTION public.split_batch(p_batch_id uuid, p_user_id uuid, p_allocations jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  source_batch public.batches%ROWTYPE;
  allocation jsonb;
  vessel_id uuid;
  volume_l numeric;
  allocation_count integer := 0;
  total_volume_l numeric := 0;
  source_volume_l numeric;
  next_batch_number bigint;
  child_id uuid;
  child_batch_number text;
  child_results jsonb := '[]'::jsonb;
BEGIN
  IF p_allocations IS NULL
    OR jsonb_typeof(p_allocations) IS DISTINCT FROM 'array'
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_ALLOCATIONS';
  END IF;
  IF jsonb_array_length(p_allocations) < 2 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_ALLOCATIONS';
  END IF;

  SELECT *
    INTO source_batch
    FROM public.batches
   WHERE id = p_batch_id
     AND user_id = p_user_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BATCH_NOT_FOUND';
  END IF;

  IF source_batch.status IS NULL
    OR source_batch.status NOT IN ('Aktiv', 'Sekundær', 'secondary')
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BATCH_NOT_ACTIVE';
  END IF;

  source_volume_l := COALESCE(
    source_batch.conditioning_volume_l, source_batch.secondary_volume_l, source_batch.volume_l
  );
  IF source_volume_l IS NULL OR source_volume_l <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'VOLUME_MISMATCH';
  END IF;

  FOR allocation IN SELECT value FROM jsonb_array_elements(p_allocations)
  LOOP
    IF jsonb_typeof(allocation->'vesselId') IS DISTINCT FROM 'string'
      OR (allocation->>'vesselId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      OR jsonb_typeof(allocation->'volumeL') IS DISTINCT FROM 'number'
    THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_ALLOCATIONS';
    END IF;

    vessel_id := (allocation->>'vesselId')::uuid;
    volume_l := (allocation->>'volumeL')::numeric;
    IF volume_l <= 0 OR scale(volume_l) > 4 THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_VOLUME';
    END IF;

    PERFORM 1
      FROM public.kar
     WHERE id = vessel_id
       AND user_id = p_user_id
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'VESSEL_UNAVAILABLE';
    END IF;

    IF EXISTS (
      SELECT 1
        FROM public.batches
       WHERE aktivt_kar = vessel_id
         AND id <> source_batch.id
         AND status IN ('Aktiv', 'Sekundær', 'secondary', 'Conditioning')
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'VESSEL_IN_USE';
    END IF;

    allocation_count := allocation_count + 1;
    total_volume_l := total_volume_l + volume_l;
  END LOOP;

  IF allocation_count <> jsonb_array_length(p_allocations) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_ALLOCATIONS';
  END IF;

  IF (
    SELECT count(DISTINCT value->>'vesselId')
      FROM jsonb_array_elements(p_allocations)
  ) <> allocation_count THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_ALLOCATIONS';
  END IF;

  IF round(total_volume_l, 4) > round(source_volume_l, 4) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'VOLUME_EXCEEDED';
  END IF;

  PERFORM 1
    FROM public.profiles
   WHERE id = p_user_id
   FOR UPDATE;

  SELECT COALESCE(MAX(batchnummer_int), 0) + 1
    INTO next_batch_number
    FROM public.batches
   WHERE user_id = p_user_id;

  UPDATE public.batches
     SET status = 'Split',
         split_at = now(),
         split_original_volume_l = source_batch.volume_l,
         split_transfer_loss_l = round(source_volume_l, 4) - round(total_volume_l, 4)
   WHERE id = source_batch.id;

  FOR allocation IN SELECT value FROM jsonb_array_elements(p_allocations)
  LOOP
    vessel_id := (allocation->>'vesselId')::uuid;
    volume_l := (allocation->>'volumeL')::numeric;
    child_batch_number :=
      repeat('0', greatest(0, 4 - length(next_batch_number::text)))
      || next_batch_number::text;

    INSERT INTO public.batches
    SELECT (
      jsonb_populate_record(
        NULL::public.batches,
        to_jsonb(source_batch) || jsonb_build_object(
          'id', gen_random_uuid(),
          'batchnummer_int', next_batch_number,
          'batchnummer', child_batch_number,
          'aktivt_kar', vessel_id,
          'volume_l', volume_l,
          'status', source_batch.status,
          'created_at', now(),
          'updated_at', now(),
          'split_parent_batch_id', source_batch.id,
          'split_at', now(),
          'split_original_volume_l', NULL,
          'split_transfer_loss_l', NULL,
          'secondary_volume_l', NULL,
          'conditioning_volume_l', NULL,
          'dry_hop_stock', CASE WHEN jsonb_typeof(source_batch.dry_hop_stock) = 'object' THEN (
            SELECT COALESCE(jsonb_object_agg(hop.key, hop.value), '{}'::jsonb)
              FROM jsonb_each(source_batch.dry_hop_stock) AS hop
             WHERE NOT hop.value ? 'used'
          ) END
        )
      )
    ).*
    RETURNING id INTO child_id;

    INSERT INTO public.sg_readings (batch_id, sg, temperature_c, source, created_at)
    SELECT child_id, sg, temperature_c, source, created_at
      FROM public.sg_readings
     WHERE batch_id = source_batch.id;

    child_results := child_results || jsonb_build_array(
      jsonb_build_object('id', child_id, 'batchnummer', child_batch_number)
    );
    next_batch_number := next_batch_number + 1;
  END LOOP;

  UPDATE public.kar
     SET status = CASE WHEN source_batch.status = 'Aktiv' THEN 'Aktiv' ELSE 'Sekundær' END
   WHERE id IN (
     SELECT (value->>'vesselId')::uuid
       FROM jsonb_array_elements(p_allocations)
   );

  IF NOT EXISTS (
    SELECT 1
      FROM jsonb_array_elements(p_allocations)
     WHERE value->>'vesselId' = source_batch.aktivt_kar::text
  ) THEN
    UPDATE public.kar
       SET status = 'Ledig'
     WHERE id = source_batch.aktivt_kar
       AND NOT EXISTS (
         SELECT 1
           FROM public.batches
          WHERE aktivt_kar = source_batch.aktivt_kar
            AND status IN ('Aktiv', 'Sekundær', 'secondary', 'Conditioning')
       );
  END IF;

  RETURN jsonb_build_object(
    'sourceBatchId', source_batch.id,
    'children', child_results
  );
END;
$function$;

-- Only the server may call it: it trusts the user ID it is given.
REVOKE ALL ON FUNCTION public.split_batch(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.split_batch(uuid, uuid, jsonb) TO service_role;
