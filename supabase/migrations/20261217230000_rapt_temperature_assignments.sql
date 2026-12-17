CREATE TABLE IF NOT EXISTS public.rapt_temperature_assignments (
  controller_id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.batches (id) ON DELETE CASCADE,
  controller_name text NOT NULL CHECK (char_length(btrim(controller_name)) BETWEEN 1 AND 120),
  serial_number text CHECK (serial_number IS NULL OR char_length(serial_number) <= 80),
  connection_state text CHECK (connection_state IS NULL OR char_length(connection_state) <= 80),
  temperature numeric,
  target_temperature numeric,
  temperature_unit text CHECK (temperature_unit IS NULL OR char_length(temperature_unit) <= 20),
  last_activity_at timestamptz,
  last_received_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rapt_temperature_assignments_batch_idx
  ON public.rapt_temperature_assignments (batch_id);

CREATE INDEX IF NOT EXISTS rapt_temperature_assignments_user_idx
  ON public.rapt_temperature_assignments (user_id);

ALTER TABLE public.rapt_temperature_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rapt_temperature_assignments_select_own
  ON public.rapt_temperature_assignments;
CREATE POLICY rapt_temperature_assignments_select_own
  ON public.rapt_temperature_assignments
  FOR SELECT TO authenticated USING (user_id = auth.uid());
