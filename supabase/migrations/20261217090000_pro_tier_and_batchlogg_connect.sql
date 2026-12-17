-- Pro is a manually granted tier above Premium. It includes every Premium
-- feature and unlocks Batchlogg Connect.
DO $$
DECLARE
  tier_constraint record;
BEGIN
  FOR tier_constraint IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'public.profiles'::regclass
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%account_tier%'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', tier_constraint.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_account_tier_check
  CHECK (account_tier IS NULL OR account_tier IN ('free', 'premium', 'pro')) NOT VALID;

CREATE OR REPLACE FUNCTION public.enforce_premium_menu_preferences()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.menu_preferences IS DISTINCT FROM OLD.menu_preferences
    AND COALESCE(OLD.account_tier, 'free') NOT IN ('premium', 'pro')
    AND COALESCE(OLD.membership_status, '') NOT IN (
      'admin',
      'moderator',
      'developer',
      'owner',
      'sponsor',
      'partner',
      'founder'
    )
  THEN
    RAISE EXCEPTION 'Menu customization requires Premium'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_free_recipe_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  user_tier text;
  saved_recipe_count bigint;
BEGIN
  IF NEW.user_id IS NULL OR auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(NEW.user_id::text, 0)
  );

  SELECT COALESCE(account_tier, 'free')
  INTO user_tier
  FROM public.profiles
  WHERE id = NEW.user_id;

  IF user_tier IN ('premium', 'pro') THEN
    RETURN NEW;
  END IF;

  SELECT count(*)
  INTO saved_recipe_count
  FROM public.recipes
  WHERE user_id = NEW.user_id;

  IF saved_recipe_count >= 20 THEN
    RAISE EXCEPTION
      'Free accounts can save up to 20 recipes. Delete a recipe or upgrade to Premium to save more.'
      USING ERRCODE = '23514',
            CONSTRAINT = 'free_recipe_limit';
  END IF;

  RETURN NEW;
END;
$$;

UPDATE public.profiles
SET max_vessels = 20
WHERE account_tier = 'pro'
  AND max_vessels IS DISTINCT FROM 20;

-- One row per signed-in Connect installation. Only a SHA-256 hash of the
-- bearer token is stored; the token itself lives in Windows Credential Manager.
CREATE TABLE IF NOT EXISTS public.connect_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  computer_name text NOT NULL CHECK (char_length(computer_name) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS connect_sessions_user_idx
  ON public.connect_sessions (user_id, created_at DESC);

-- Hydrometers that have sent readings through Connect.
CREATE TABLE IF NOT EXISTS public.connect_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  external_id text NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('tilt', 'ispindel', 'gravitymon', 'other')),
  transport text NOT NULL CHECK (transport IN ('bluetooth', 'wifi')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  last_session_id uuid REFERENCES public.connect_sessions (id) ON DELETE SET NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, external_id)
);

ALTER TABLE public.connect_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.connect_devices ENABLE ROW LEVEL SECURITY;

-- All writes go through the API with the service role; users may read their own rows.
DROP POLICY IF EXISTS connect_sessions_select_own ON public.connect_sessions;
CREATE POLICY connect_sessions_select_own ON public.connect_sessions
  FOR SELECT TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS connect_devices_select_own ON public.connect_devices;
CREATE POLICY connect_devices_select_own ON public.connect_devices
  FOR SELECT TO authenticated USING (user_id = auth.uid());

ALTER TABLE public.sg_readings
  ADD COLUMN IF NOT EXISTS temperature_c numeric(5, 2)
    CHECK (temperature_c IS NULL OR temperature_c BETWEEN -20 AND 110),
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'connect')),
  ADD COLUMN IF NOT EXISTS connect_device_id uuid
    REFERENCES public.connect_devices (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS client_reading_id uuid;

-- Connect retries uploads, so each reading carries an ID chosen on the computer.
CREATE UNIQUE INDEX IF NOT EXISTS sg_readings_client_reading_id_key
  ON public.sg_readings (client_reading_id);
