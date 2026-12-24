-- RAPT Brew Data Streams post telemetry straight to Batchlogg. Both tables are only reached through
-- the API with the service role.
-- The token can only be used to send readings in, and is shown again because RAPT needs the same
-- address for every device, so it is stored readable rather than hashed.
CREATE TABLE IF NOT EXISTS public.rapt_streams (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE CHECK (char_length(token) = 43),
  last_received_at timestamptz,
  -- Field names and types of the last message Batchlogg could not use. Never holds the values.
  last_problem text CHECK (last_problem IS NULL OR char_length(last_problem) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rapt_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  external_id text NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 120),
  name text CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 80),
  batch_id uuid REFERENCES public.batches (id) ON DELETE SET NULL,
  -- Only hydrometers report gravity, so a device without one is a temperature controller.
  gravity numeric(6, 4),
  temperature_c numeric(5, 2),
  target_temperature_c numeric(5, 2),
  battery numeric(5, 2),
  last_received_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, external_id)
);

CREATE INDEX IF NOT EXISTS rapt_devices_batch_idx ON public.rapt_devices (batch_id);

ALTER TABLE public.rapt_streams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rapt_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rapt_streams, public.rapt_devices FROM anon, authenticated;
GRANT ALL ON public.rapt_streams, public.rapt_devices TO service_role;
