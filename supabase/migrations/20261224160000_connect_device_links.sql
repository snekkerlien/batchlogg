-- Batchlogg Connect sends readings from every device it sees, and the user chooses in Batchlogg which
-- batch each device logs to.
ALTER TABLE public.connect_devices
  ADD COLUMN IF NOT EXISTS latest_reading_id uuid,
  ADD COLUMN IF NOT EXISTS latest_sg numeric(6, 4),
  ADD COLUMN IF NOT EXISTS latest_temperature_c numeric(5, 2),
  ADD COLUMN IF NOT EXISTS battery_v numeric(4, 2),
  ADD COLUMN IF NOT EXISTS rssi integer,
  -- Hidden from the list of devices to connect, for example a neighbour's Tilt.
  ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false,
  -- True while the device reports through Connect 0.1.4 or older, where the batch is chosen on the PC.
  ADD COLUMN IF NOT EXISTS managed_by_computer boolean NOT NULL DEFAULT false;

-- When each device logged to which batch. Readings that arrive late, after the PC has been offline,
-- go to the batch the device was connected to when they were recorded.
CREATE TABLE IF NOT EXISTS public.connect_device_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id uuid NOT NULL REFERENCES public.connect_devices (id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.batches (id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS connect_device_links_open_key
  ON public.connect_device_links (device_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS connect_device_links_device_idx
  ON public.connect_device_links (device_id, started_at DESC);
CREATE INDEX IF NOT EXISTS connect_device_links_batch_idx
  ON public.connect_device_links (batch_id);

ALTER TABLE public.connect_device_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.connect_device_links FROM anon, authenticated;
GRANT ALL ON public.connect_device_links TO service_role;

-- Connects a device to a batch, or disconnects it when p_batch_id is null. The API checks that the user
-- may use the batch. Returns false when the device or an active batch was not found.
CREATE OR REPLACE FUNCTION public.set_connect_device_batch(
  p_user_id uuid,
  p_device_id uuid,
  p_batch_id uuid,
  p_started_at timestamptz DEFAULT now()
)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.connect_devices
  WHERE id = p_device_id AND user_id = p_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF p_batch_id IS NOT NULL THEN
    -- Locked so the batch cannot be finished at the same time and keep the device.
    PERFORM 1 FROM public.batches
    WHERE id = p_batch_id
      AND status IN ('Aktiv', 'Sekundær', 'secondary', 'Conditioning')
    FOR SHARE;
    IF NOT FOUND THEN
      RETURN false;
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.connect_device_links
      WHERE device_id = p_device_id AND batch_id = p_batch_id AND ended_at IS NULL
    ) THEN
      RETURN true;
    END IF;
  END IF;

  UPDATE public.connect_device_links
  SET ended_at = greatest(now(), started_at)
  WHERE device_id = p_device_id AND ended_at IS NULL;

  IF p_batch_id IS NOT NULL THEN
    INSERT INTO public.connect_device_links (device_id, batch_id, started_at)
    VALUES (p_device_id, p_batch_id, least(p_started_at, now()));
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.set_connect_device_batch(uuid, uuid, uuid, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_connect_device_batch(uuid, uuid, uuid, timestamptz)
  TO service_role;

-- Devices are free for the next batch as soon as a batch is finished.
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
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.disconnect_devices_after_batch() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS batches_disconnect_devices_on_finish ON public.batches;
CREATE TRIGGER batches_disconnect_devices_on_finish
  AFTER UPDATE OF status ON public.batches
  FOR EACH ROW
  WHEN (NEW.status IS DISTINCT FROM OLD.status
    AND NEW.status NOT IN ('Aktiv', 'Sekundær', 'secondary', 'Conditioning'))
  EXECUTE FUNCTION public.disconnect_devices_after_batch();
