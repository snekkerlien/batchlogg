-- Batchlogg Connect can read temperature controllers, which have a target temperature and often no gravity.
ALTER TABLE public.connect_devices
  DROP CONSTRAINT IF EXISTS connect_devices_kind_check;
ALTER TABLE public.connect_devices
  ADD CONSTRAINT connect_devices_kind_check
  CHECK (kind IN ('tilt', 'ispindel', 'gravitymon', 'brewfather', 'brewpiless', 'brewblox', 'inkbird', 'other')),
  ADD COLUMN IF NOT EXISTS target_temperature_c numeric(5, 2);

-- A keg flow meter, such as a Kegtron, reports the litres that are left instead of a weight.
ALTER TABLE public.taproom_scales
  ALTER COLUMN weight_kg DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS remaining_l numeric(6, 3) CHECK (remaining_l >= 0);
ALTER TABLE public.taproom_scales
  DROP CONSTRAINT IF EXISTS taproom_scales_level_check;
ALTER TABLE public.taproom_scales
  ADD CONSTRAINT taproom_scales_level_check CHECK (num_nonnulls(weight_kg, remaining_l) = 1);
