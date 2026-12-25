-- Closes direct access to the database that the website doesn't need.
-- Run this after the matching website version is live: older versions still read some of this directly.

-- Profiles -----------------------------------------------------------------------------------------
-- Signed-in members and visitors could read every column, including emails and Stripe IDs. The website
-- reads those through the server. A new column is hidden until it is added to these lists.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.profiles TO service_role;

GRANT SELECT (
  id, username, created_at, is_public, avatar_url, membership_status, account_tier, can_manage_kegs,
  award_winning_brewer, profile_banner, profile_accent_color, featured_recipe_id
) ON public.profiles TO anon;

GRANT SELECT (
  id, username, created_at, is_public, avatar_url, membership_status, account_tier, can_manage_kegs,
  award_winning_brewer, profile_banner, profile_accent_color, featured_recipe_id,
  max_vessels, snus_is_true, theme_accent_color, allow_friend_requests,
  last_viewed_changelog_version, last_viewed_announcement_id, preferred_unit_system,
  preferred_language, use_inventory_for_batches, batch_reminders_enabled, onboarding_completed,
  games_enabled, guides_enabled, menu_preferences
) ON public.profiles TO authenticated;

-- Members can change their own preferences, but never their role, plan or limits.
GRANT UPDATE (
  is_public, theme_accent_color, last_viewed_changelog_version, last_viewed_announcement_id,
  preferred_unit_system, preferred_language, use_inventory_for_batches, batch_reminders_enabled,
  onboarding_completed, games_enabled, guides_enabled, menu_preferences
) ON public.profiles TO authenticated;

DROP POLICY IF EXISTS "Members read public profiles and their own" ON public.profiles;
CREATE POLICY "Members read public profiles and their own" ON public.profiles
  FOR SELECT TO authenticated USING (is_public OR id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Members update their own profile" ON public.profiles;
CREATE POLICY "Members update their own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid())) WITH CHECK (id = (SELECT auth.uid()));

-- Restrictive: also holds if another policy allows more.
DROP POLICY IF EXISTS "Members only update their own profile" ON public.profiles;
CREATE POLICY "Members only update their own profile" ON public.profiles
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid())) WITH CHECK (id = (SELECT auth.uid()));

-- Kegs ---------------------------------------------------------------------------------------------
-- Read and changed through /api/kegs, which checks who may change them.
ALTER TABLE public.kegs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.kegs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.kegs TO service_role;

-- Pictures -----------------------------------------------------------------------------------------
-- Pictures in public buckets still open by their address, but the files can no longer be listed.
UPDATE storage.buckets
SET file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id = 'avatars';

UPDATE storage.buckets
SET file_size_limit = 10485760,
    allowed_mime_types = ARRAY[
      'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic', 'image/heif'
    ]
WHERE id = 'batch-images';

-- Batch pictures only go through the server. Members handle only their own profile picture.
DROP POLICY IF EXISTS "Limit picture reading" ON storage.objects;
CREATE POLICY "Limit picture reading" ON storage.objects
  AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (
    bucket_id NOT IN ('avatars', 'batch-images')
    OR (bucket_id = 'avatars' AND starts_with(name, (SELECT auth.uid())::text || '-'))
  );

DROP POLICY IF EXISTS "Limit picture uploads" ON storage.objects;
CREATE POLICY "Limit picture uploads" ON storage.objects
  AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK (
    bucket_id NOT IN ('avatars', 'batch-images')
    OR (bucket_id = 'avatars' AND starts_with(name, (SELECT auth.uid())::text || '-'))
  );

DROP POLICY IF EXISTS "Limit picture changes" ON storage.objects;
CREATE POLICY "Limit picture changes" ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated
  USING (bucket_id NOT IN ('avatars', 'batch-images'))
  WITH CHECK (bucket_id NOT IN ('avatars', 'batch-images'));

DROP POLICY IF EXISTS "Limit picture deletion" ON storage.objects;
CREATE POLICY "Limit picture deletion" ON storage.objects
  AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING (bucket_id NOT IN ('avatars', 'batch-images'));

-- BrewCompanion ------------------------------------------------------------------------------------
-- Every answer costs money, so each member gets 20 questions per 10 minutes and 100 per day.
CREATE TABLE IF NOT EXISTS public.brewcompanion_questions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  asked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS brewcompanion_questions_user_idx
  ON public.brewcompanion_questions (user_id, asked_at DESC);
ALTER TABLE public.brewcompanion_questions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brewcompanion_questions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.brewcompanion_questions TO service_role;

CREATE OR REPLACE FUNCTION public.use_brewcompanion(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- One at a time per member, so questions sent at the same moment are all counted.
  PERFORM pg_advisory_xact_lock(hashtextextended('brewcompanion:' || p_user_id::text, 0));

  DELETE FROM public.brewcompanion_questions
  WHERE user_id = p_user_id AND asked_at < now() - interval '1 day';

  IF (SELECT count(*) FROM public.brewcompanion_questions WHERE user_id = p_user_id) >= 100
    OR (
      SELECT count(*) FROM public.brewcompanion_questions
      WHERE user_id = p_user_id AND asked_at > now() - interval '10 minutes'
    ) >= 20
  THEN
    RETURN false;
  END IF;

  INSERT INTO public.brewcompanion_questions (user_id) VALUES (p_user_id);
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.use_brewcompanion(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.use_brewcompanion(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
