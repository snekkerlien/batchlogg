CREATE OR REPLACE FUNCTION public.enforce_premium_menu_preferences()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.menu_preferences IS DISTINCT FROM OLD.menu_preferences
    AND OLD.account_tier IS DISTINCT FROM 'premium'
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

DROP TRIGGER IF EXISTS profiles_premium_menu_preferences ON public.profiles;

CREATE TRIGGER profiles_premium_menu_preferences
BEFORE UPDATE OF menu_preferences ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.enforce_premium_menu_preferences();
