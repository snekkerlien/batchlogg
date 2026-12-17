-- Kegs and gas cylinders shown on the Taproom dashboard. Kegs hold litres of
-- beer; gas cylinders hold kilograms of gas. The tare weight lets a keg scale
-- turn a gross weight into the remaining amount.
CREATE TABLE IF NOT EXISTS public.taproom_containers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('keg', 'gas')),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  status text NOT NULL,
  capacity numeric(6, 2) NOT NULL CHECK (capacity > 0 AND capacity <= 100),
  remaining numeric(6, 2) NOT NULL DEFAULT 0 CHECK (remaining >= 0),
  tare_weight_kg numeric(6, 2) CHECK (tare_weight_kg IS NULL OR tare_weight_kg BETWEEN 0 AND 100),
  gas_type text CHECK (gas_type IS NULL OR gas_type IN ('co2', 'nitrogen', 'beer_gas')),
  batch_id uuid REFERENCES public.batches (id) ON DELETE SET NULL,
  beer_name text CHECK (beer_name IS NULL OR char_length(beer_name) <= 120),
  abv numeric(4, 1) CHECK (abv IS NULL OR abv BETWEEN 0 AND 100),
  tap_number smallint CHECK (tap_number IS NULL OR tap_number BETWEEN 1 AND 99),
  filled_at date,
  tapped_at date,
  level_source text NOT NULL DEFAULT 'manual' CHECK (level_source IN ('manual', 'scale')),
  level_updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (remaining <= capacity),
  CHECK (
    (kind = 'keg' AND status IN ('empty', 'filled', 'on_tap') AND gas_type IS NULL)
    OR (
      kind = 'gas'
      AND status IN ('in_use', 'spare', 'empty')
      AND gas_type IS NOT NULL
      AND batch_id IS NULL
      AND beer_name IS NULL
      AND abv IS NULL
      AND tap_number IS NULL
      AND tapped_at IS NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS taproom_containers_user_idx
  ON public.taproom_containers (user_id, created_at);

CREATE INDEX IF NOT EXISTS taproom_containers_batch_idx
  ON public.taproom_containers (batch_id)
  WHERE batch_id IS NOT NULL;

ALTER TABLE public.taproom_containers ENABLE ROW LEVEL SECURITY;

-- All writes go through the API with the service role; users may read their own rows.
DROP POLICY IF EXISTS taproom_containers_select_own ON public.taproom_containers;
CREATE POLICY taproom_containers_select_own ON public.taproom_containers
  FOR SELECT TO authenticated USING (user_id = auth.uid());

INSERT INTO public.feature_toggles (
  key,
  name,
  description,
  enabled,
  requires_developer_only
)
VALUES (
  'taproom',
  'Taproom',
  'Enable the Taproom dashboard for kegs and gas cylinders for non-developer users.',
  false,
  true
)
ON CONFLICT (key) DO NOTHING;
