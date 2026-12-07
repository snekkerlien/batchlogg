ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS menu_preferences jsonb;
