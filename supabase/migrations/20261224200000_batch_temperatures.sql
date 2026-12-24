-- Temperatures from devices that do not measure gravity, such as RAPT temperature controllers. Kept apart
-- from sg_readings, where every row has a gravity. At most one row an hour is saved for each device.
-- Only reached through the API with the service role.
CREATE TABLE IF NOT EXISTS public.batch_temperatures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.batches (id) ON DELETE CASCADE,
  -- Copied from the device, so the history stays readable after the device is removed.
  device_name text NOT NULL CHECK (char_length(device_name) BETWEEN 1 AND 140),
  temperature_c numeric(5, 2) NOT NULL CHECK (temperature_c BETWEEN -20 AND 110),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS batch_temperatures_batch_created_idx
  ON public.batch_temperatures (batch_id, created_at DESC);

ALTER TABLE public.batch_temperatures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.batch_temperatures FROM anon, authenticated;
GRANT ALL ON public.batch_temperatures TO service_role;
